import type { BiomeEntry, DecodedTile } from '../types/api';
import { getBiomeColor } from '../data/biomes';
import { isTilePixelValid } from '../lib/api';
import { makeTileKey, TileCacheManager, type TileKeyParts } from '../lib/tileCache';

export type MapMode =
  | 'biome.block'
  | 'biome.quart'
  | 'biome.relief' // Composite: biome.block + height.estimate hillshade & contours
  | 'height.estimate'
  | 'climate.temperature'
  | 'climate.humidity'
  | 'climate.continentalness'
  | 'climate.erosion'
  | 'climate.weirdness'
  | 'climate.depth';

export interface CameraState {
  centerX: number; // world block X
  centerZ: number; // world block Z
  blocksPerPixel: number; // 0.125 (super close) .. 256 (world overview)
}

export interface MapRenderOptions {
  worldId: string | null;
  mode: MapMode;
  y: number;
  contours: boolean;
  hillshadeStrength: number; // 0..1
  highlightedBiomes: Set<number>;
  hasHeightLayer: boolean;
}

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform vec4 uRect;       // x, y, w, h in CSS pixels
uniform vec2 uViewport;
uniform vec4 uUvRect;     // primary texture UV rect (u0, v0, du, dv)
uniform vec4 uHeightUvRect; // height texture UV rect (u0, v0, du, dv)
out vec2 vUv;
out vec2 vHeightUv;

void main() {
  vec2 px = uRect.xy + aPos * uRect.zw;
  vec2 ndc = (px / uViewport) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = uUvRect.xy + aPos * uUvRect.zw;
  vHeightUv = uHeightUvRect.xy + aPos * uHeightUvRect.zw;
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp isampler2D;

in vec2 vUv;
in vec2 vHeightUv;
out vec4 fragColor;

uniform int uRenderKind; // 0=biome, 1=biome+relief, 2=height, 3=climate
uniform int uClimateKind; // 0=temp, 1=humid, 2=cont, 3=erosion, 4=weird, 5=depth
uniform float uTime;
uniform float uHillshade;
uniform int uContours;
uniform int uHasHighlight;
uniform float uLodScale;
uniform float uHeightLodScale;
uniform float uAlpha;

uniform usampler2D uBiomeTex;
uniform sampler2D uHeightTex;
uniform isampler2D uClimateTex;
uniform sampler2D uPaletteTex;
uniform sampler2D uHighlightTex;
uniform int uHasHeightTex;

vec3 paletteLookup(uint idx) {
  float x = (float(idx & 255u) + 0.5) / 256.0;
  float y = (float((idx >> 8u) & 255u) + 0.5) / 256.0;
  return texture(uPaletteTex, vec2(x, y)).rgb;
}

float highlightLookup(uint idx) {
  float x = (float(idx & 255u) + 0.5) / 256.0;
  float y = (float((idx >> 8u) & 255u) + 0.5) / 256.0;
  return texture(uHighlightTex, vec2(x, y)).r;
}

vec3 rampTemperature(float t) {
  float u = clamp(t * 0.5 + 0.5, 0.0, 1.0);
  vec3 c0 = vec3(0.14, 0.34, 0.78);
  vec3 c1 = vec3(0.22, 0.74, 0.88);
  vec3 c2 = vec3(0.45, 0.80, 0.42);
  vec3 c3 = vec3(0.96, 0.74, 0.24);
  vec3 c4 = vec3(0.90, 0.24, 0.18);
  if (u < 0.25) return mix(c0, c1, u / 0.25);
  if (u < 0.50) return mix(c1, c2, (u - 0.25) / 0.25);
  if (u < 0.75) return mix(c2, c3, (u - 0.50) / 0.25);
  return mix(c3, c4, (u - 0.75) / 0.25);
}

vec3 rampHumidity(float t) {
  float u = clamp(t * 0.5 + 0.5, 0.0, 1.0);
  vec3 c0 = vec3(0.84, 0.67, 0.35);
  vec3 c1 = vec3(0.56, 0.76, 0.45);
  vec3 c2 = vec3(0.14, 0.68, 0.64);
  vec3 c3 = vec3(0.10, 0.36, 0.78);
  if (u < 0.33) return mix(c0, c1, u / 0.33);
  if (u < 0.66) return mix(c1, c2, (u - 0.33) / 0.33);
  return mix(c2, c3, (u - 0.66) / 0.34);
}

vec3 rampContinentalness(float t) {
  if (t < -0.45) return mix(vec3(0.03, 0.09, 0.24), vec3(0.06, 0.22, 0.48), clamp((t + 1.0) / 0.55, 0.0, 1.0));
  if (t < -0.19) return mix(vec3(0.06, 0.22, 0.48), vec3(0.15, 0.46, 0.72), (t + 0.45) / 0.26);
  if (t < -0.11) return mix(vec3(0.86, 0.80, 0.56), vec3(0.55, 0.75, 0.44), (t + 0.19) / 0.08);
  if (t < 0.35) return mix(vec3(0.32, 0.65, 0.36), vec3(0.58, 0.70, 0.35), (t + 0.11) / 0.46);
  return mix(vec3(0.58, 0.50, 0.42), vec3(0.95, 0.96, 0.99), clamp((t - 0.35) / 0.65, 0.0, 1.0));
}

vec3 rampDiverging(float t, vec3 neg, vec3 mid, vec3 pos) {
  float u = clamp(t, -1.0, 1.0);
  return u < 0.0 ? mix(mid, neg, -u) : mix(mid, pos, u);
}

vec3 rampHeight(float h) {
  if (h < 62.0) {
    float u = clamp((h + 64.0) / 126.0, 0.0, 1.0);
    return mix(vec3(0.03, 0.10, 0.26), vec3(0.11, 0.38, 0.64), u);
  }
  float u = clamp((h - 62.0) / 170.0, 0.0, 1.0);
  vec3 c0 = vec3(0.24, 0.56, 0.34);
  vec3 c1 = vec3(0.56, 0.68, 0.34);
  vec3 c2 = vec3(0.68, 0.52, 0.35);
  vec3 c3 = vec3(0.60, 0.58, 0.62);
  vec3 c4 = vec3(0.95, 0.97, 1.00);
  if (u < 0.25) return mix(c0, c1, u / 0.25);
  if (u < 0.50) return mix(c1, c2, (u - 0.25) / 0.25);
  if (u < 0.75) return mix(c2, c3, (u - 0.50) / 0.25);
  return mix(c3, c4, (u - 0.75) / 0.25);
}

float computeHillshade(vec2 uv, float lodScale) {
  vec2 texel = vec2(1.0 / 256.0);
  vec2 uvL = clamp(uv - vec2(texel.x, 0.0), texel * 0.5, 1.0 - texel * 0.5);
  vec2 uvR = clamp(uv + vec2(texel.x, 0.0), texel * 0.5, 1.0 - texel * 0.5);
  vec2 uvU = clamp(uv - vec2(0.0, texel.y), texel * 0.5, 1.0 - texel * 0.5);
  vec2 uvD = clamp(uv + vec2(0.0, texel.y), texel * 0.5, 1.0 - texel * 0.5);

  float hL = texture(uHeightTex, uvL).r;
  float hR = texture(uHeightTex, uvR).r;
  float hU = texture(uHeightTex, uvU).r;
  float hD = texture(uHeightTex, uvD).r;

  float scale = max(1.0, lodScale * 0.75);
  float dzdx = (hR - hL) / (2.0 * scale);
  float dzdy = (hD - hU) / (2.0 * scale);
  vec3 n = normalize(vec3(-dzdx * 2.4, -dzdy * 2.4, 1.0));
  vec3 lightDir = normalize(vec3(-0.62, -0.58, 0.53));
  float ndl = clamp(dot(n, lightDir), 0.0, 1.0);
  return mix(0.68, 1.22, ndl);
}

float computeContour(vec2 uv) {
  float h = texture(uHeightTex, uv).r;
  vec2 texel = vec2(1.0 / 256.0);
  float hR = texture(uHeightTex, clamp(uv + vec2(texel.x, 0.0), texel * 0.5, 1.0 - texel * 0.5)).r;
  float hD = texture(uHeightTex, clamp(uv + vec2(0.0, texel.y), texel * 0.5, 1.0 - texel * 0.5)).r;

  float stepMinor = 16.0;
  float stepMajor = 64.0;
  bool minorCross = floor(h / stepMinor) != floor(hR / stepMinor) || floor(h / stepMinor) != floor(hD / stepMinor);
  bool majorCross = floor(h / stepMajor) != floor(hR / stepMajor) || floor(h / stepMajor) != floor(hD / stepMajor);
  if (majorCross) return 0.40;
  if (minorCross) return 0.15;
  return 0.0;
}

void main() {
  ivec2 pxCoord = clamp(ivec2(floor(vUv * 256.0)), ivec2(0), ivec2(255));
  vec3 col = vec3(0.07, 0.09, 0.12);

  if (uRenderKind == 0 || uRenderKind == 1) {
    uint idx = texelFetch(uBiomeTex, pxCoord, 0).r;
    if (idx == 65535u) {
      float stripe = mod(floor(gl_FragCoord.x + gl_FragCoord.y), 12.0) < 2.0 ? 0.04 : 0.0;
      fragColor = vec4(vec3(0.06, 0.08, 0.11) + stripe, uAlpha);
      return;
    }
    col = paletteLookup(idx);

    uint idxR = texelFetch(uBiomeTex, min(pxCoord + ivec2(1, 0), ivec2(255)), 0).r;
    uint idxD = texelFetch(uBiomeTex, min(pxCoord + ivec2(0, 1), ivec2(255)), 0).r;
    if (idx != idxR || idx != idxD) {
      col *= 0.91;
    }

    if (uRenderKind == 1 && uHasHeightTex == 1) {
      float shade = computeHillshade(vHeightUv, uHeightLodScale);
      col *= mix(1.0, shade, uHillshade);
      if (uContours == 1) {
        float c = computeContour(vHeightUv);
        col = mix(col, vec3(0.04, 0.06, 0.09), c);
      }
    }

    if (uHasHighlight == 1) {
      float hl = highlightLookup(idx);
      if (hl > 0.5) {
        float pulse = 0.08 * (0.5 + 0.5 * sin(uTime * 3.5));
        col = clamp(col * 1.18 + vec3(pulse), 0.0, 1.0);
      } else {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(lum), col, 0.25) * 0.34;
      }
    }
  } else if (uRenderKind == 2) {
    float h = texture(uHeightTex, vUv).r;
    col = rampHeight(h);
    float shade = computeHillshade(vUv, uLodScale);
    col *= mix(1.0, shade, max(0.45, uHillshade));
    if (uContours == 1) {
      float c = computeContour(vUv);
      col = mix(col, vec3(0.04, 0.06, 0.09), c * 1.15);
    }
  } else if (uRenderKind == 3) {
    int raw = texelFetch(uClimateTex, pxCoord, 0).r;
    float t = float(raw) / 10000.0;
    if (uClimateKind == 0) col = rampTemperature(t);
    else if (uClimateKind == 1) col = rampHumidity(t);
    else if (uClimateKind == 2) col = rampContinentalness(t);
    else if (uClimateKind == 3) col = rampDiverging(t, vec3(0.24, 0.45, 0.86), vec3(0.16, 0.20, 0.26), vec3(0.95, 0.56, 0.22));
    else if (uClimateKind == 4) col = rampDiverging(t, vec3(0.55, 0.28, 0.88), vec3(0.15, 0.20, 0.25), vec3(0.18, 0.82, 0.62));
    else col = rampDiverging(t, vec3(0.14, 0.72, 0.90), vec3(0.16, 0.19, 0.24), vec3(0.92, 0.32, 0.48));
  }

  fragColor = vec4(col, uAlpha);
}
`;

interface GpuTileEntry {
  texture: WebGLTexture;
  encoding: number;
}

export class MapEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private paletteTex: WebGLTexture | null = null;
  private highlightTex: WebGLTexture | null = null;
  private gpuTiles = new Map<string, GpuTileEntry>();
  private canvas2dTiles = new Map<string, HTMLCanvasElement>();
  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  private paletteRgb = new Uint8Array(256 * 256 * 4);
  private highlightMask = new Uint8Array(256 * 256);

  public readonly tileCache: TileCacheManager;
  public readonly rendererKind: 'webgl2' | 'canvas2d';
  private dirty = true;
  private activeLod = 2;
  public refinementProgress = { loading: false, ready: 0, total: 0 };

  public camera: CameraState = {
    centerX: 0,
    centerZ: 0,
    blocksPerPixel: 4,
  };
  private vx = 0;
  private vz = 0;
  private flyAnim: {
    startX: number;
    startZ: number;
    startBpp: number;
    targetX: number;
    targetZ: number;
    targetBpp: number;
    startTime: number;
    duration: number;
  } | null = null;

  private lastFrameMs = performance.now();
  public fps = 60;

  constructor(canvas: HTMLCanvasElement, onNeedRedraw: () => void) {
    this.canvas = canvas;
    this.tileCache = new TileCacheManager(
      256 * 1024 * 1024,
      (_key, _parts, _tile) => {
        this.dirty = true;
        onNeedRedraw();
      },
      (key) => {
        this.evictTileGpu(key);
      }
    );

    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      preserveDrawingBuffer: true,
    });

    if (gl && this.initWebGL(gl)) {
      this.gl = gl;
      this.rendererKind = 'webgl2';
    } else {
      this.ctx2d = canvas.getContext('2d');
      this.rendererKind = 'canvas2d';
    }
  }

  private initWebGL(gl: WebGL2RenderingContext): boolean {
    const compile = (type: number, src: string): WebGLShader | null => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error('Shader compile error:', gl.getShaderInfoLog(sh));
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return false;

    const prog = gl.createProgram();
    if (!prog) return false;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(prog));
      return false;
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.program = prog;

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.vao = vao;

    const uNames = [
      'uRect',
      'uViewport',
      'uUvRect',
      'uHeightUvRect',
      'uRenderKind',
      'uClimateKind',
      'uTime',
      'uHillshade',
      'uContours',
      'uHasHighlight',
      'uLodScale',
      'uHeightLodScale',
      'uAlpha',
      'uBiomeTex',
      'uHeightTex',
      'uClimateTex',
      'uPaletteTex',
      'uHighlightTex',
      'uHasHeightTex',
    ];
    for (const name of uNames) {
      this.uniforms[name] = gl.getUniformLocation(prog, name);
    }

    this.paletteTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.paletteRgb);

    this.highlightTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.highlightTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, this.highlightMask);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    return true;
  }

  public updatePalette(biomes: BiomeEntry[]): void {
    this.paletteRgb.fill(0);
    for (let i = 0; i < 65536; i++) {
      this.paletteRgb[i * 4 + 0] = 30;
      this.paletteRgb[i * 4 + 1] = 41;
      this.paletteRgb[i * 4 + 2] = 59;
      this.paletteRgb[i * 4 + 3] = 255;
    }
    for (const b of biomes) {
      if (b.index < 0 || b.index >= 65535) continue;
      const hex = getBiomeColor(b.id, b.colorRgb).replace('#', '');
      const r = parseInt(hex.slice(0, 2), 16) || 100;
      const g = parseInt(hex.slice(2, 4), 16) || 116;
      const bl = parseInt(hex.slice(4, 6), 16) || 139;
      const off = b.index * 4;
      this.paletteRgb[off + 0] = r;
      this.paletteRgb[off + 1] = g;
      this.paletteRgb[off + 2] = bl;
      this.paletteRgb[off + 3] = 255;
    }

    if (this.gl && this.paletteTex) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, this.paletteRgb);
    }
    this.canvas2dTiles.clear();
    this.dirty = true;
  }

  public updateHighlights(indices: Set<number>): void {
    this.highlightMask.fill(0);
    for (const idx of indices) {
      if (idx >= 0 && idx < 65535) {
        this.highlightMask[idx] = 255;
      }
    }
    if (this.gl && this.highlightTex) {
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.highlightTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 256, gl.RED, gl.UNSIGNED_BYTE, this.highlightMask);
    }
    this.dirty = true;
  }

  public flyTo(x: number, z: number, targetBpp?: number, duration = 520): void {
    this.vx = 0;
    this.vz = 0;
    this.flyAnim = {
      startX: this.camera.centerX,
      startZ: this.camera.centerZ,
      startBpp: this.camera.blocksPerPixel,
      targetX: x,
      targetZ: z,
      targetBpp: targetBpp ?? this.camera.blocksPerPixel,
      startTime: performance.now(),
      duration,
    };
    this.dirty = true;
  }

  public applyPan(dxPixels: number, dyPixels: number): void {
    this.flyAnim = null;
    this.camera.centerX -= dxPixels * this.camera.blocksPerPixel;
    this.camera.centerZ -= dyPixels * this.camera.blocksPerPixel;
    this.dirty = true;
  }

  public setVelocity(vxBlocksPerFrame: number, vzBlocksPerFrame: number): void {
    this.vx = vxBlocksPerFrame;
    this.vz = vzBlocksPerFrame;
  }

  public zoomAt(screenX: number, screenY: number, factor: number): void {
    this.flyAnim = null;
    const rect = this.canvas.getBoundingClientRect();
    const wxBefore = this.camera.centerX + (screenX - rect.width / 2) * this.camera.blocksPerPixel;
    const wzBefore = this.camera.centerZ + (screenY - rect.height / 2) * this.camera.blocksPerPixel;

    const nextBpp = Math.min(256, Math.max(0.125, this.camera.blocksPerPixel * factor));
    this.camera.blocksPerPixel = nextBpp;
    this.camera.centerX = wxBefore - (screenX - rect.width / 2) * nextBpp;
    this.camera.centerZ = wzBefore - (screenY - rect.height / 2) * nextBpp;
    this.dirty = true;
  }

  public screenToWorld(screenX: number, screenY: number): { x: number; z: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: Math.floor(this.camera.centerX + (screenX - rect.width / 2) * this.camera.blocksPerPixel),
      z: Math.floor(this.camera.centerZ + (screenY - rect.height / 2) * this.camera.blocksPerPixel),
    };
  }

  public worldToScreen(worldX: number, worldZ: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.width / 2 + (worldX - this.camera.centerX) / this.camera.blocksPerPixel,
      y: rect.height / 2 + (worldZ - this.camera.centerZ) / this.camera.blocksPerPixel,
    };
  }

  /**
   * Computes LOD with subtle hysteresis (±0.14 log2 band) so micro wheel jitter
   * never ping-pongs across an integer LOD boundary.
   */
  public computeLod(): number {
    const f = Math.log2(Math.max(1, this.camera.blocksPerPixel));
    const clampedCur = Math.max(0, Math.min(12, this.activeLod));
    if (f > clampedCur + 1.14 || f < clampedCur - 0.14) {
      this.activeLod = Math.max(0, Math.min(12, Math.floor(f)));
    }
    return this.activeLod;
  }

  public getViewportBounds(): { minX: number; minZ: number; maxX: number; maxZ: number } {
    const rect = this.canvas.getBoundingClientRect();
    const halfW = (rect.width * 0.5) * this.camera.blocksPerPixel;
    const halfH = (rect.height * 0.5) * this.camera.blocksPerPixel;
    return {
      minX: Math.floor(this.camera.centerX - halfW),
      maxX: Math.ceil(this.camera.centerX + halfW),
      minZ: Math.floor(this.camera.centerZ - halfH),
      maxZ: Math.ceil(this.camera.centerZ + halfH),
    };
  }

  public stepPhysics(now: number): boolean {
    let animating = false;
    const dt = Math.min(48, Math.max(1, now - this.lastFrameMs));
    this.lastFrameMs = now;
    const instFps = 1000 / dt;
    this.fps = this.fps * 0.9 + instFps * 0.1;

    if (this.flyAnim) {
      const t = Math.min(1, (now - this.flyAnim.startTime) / this.flyAnim.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.centerX = this.flyAnim.startX + (this.flyAnim.targetX - this.flyAnim.startX) * ease;
      this.camera.centerZ = this.flyAnim.startZ + (this.flyAnim.targetZ - this.flyAnim.startZ) * ease;
      const logStart = Math.log(this.flyAnim.startBpp);
      const logTarget = Math.log(this.flyAnim.targetBpp);
      this.camera.blocksPerPixel = Math.exp(logStart + (logTarget - logStart) * ease);
      if (t >= 1) {
        this.flyAnim = null;
      } else {
        animating = true;
      }
      this.dirty = true;
    } else if (Math.abs(this.vx) > 0.05 || Math.abs(this.vz) > 0.05) {
      this.camera.centerX += this.vx;
      this.camera.centerZ += this.vz;
      const decay = Math.pow(0.89, dt / 16.67);
      this.vx *= decay;
      this.vz *= decay;
      animating = true;
      this.dirty = true;
    } else {
      this.vx = 0;
      this.vz = 0;
    }
    return animating;
  }

  private getOrUploadGpuTile(key: string, tile: DecodedTile): GpuTileEntry | null {
    if (!this.gl) return null;
    const existing = this.gpuTiles.get(key);
    if (existing) return existing;

    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    if (tile.encoding === 1 && tile.u16) {
      let upload = tile.u16;
      if (tile.validity) {
        upload = new Uint16Array(tile.u16);
        for (let i = 0; i < upload.length; i++) {
          if (!isTilePixelValid(tile, i)) upload[i] = 65535;
        }
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, tile.width, tile.height, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, upload);
    } else if (tile.encoding === 2 && tile.i32) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32I, tile.width, tile.height, 0, gl.RED_INTEGER, gl.INT, tile.i32);
    } else if (tile.encoding === 3 && tile.f32) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, tile.width, tile.height, 0, gl.RED, gl.FLOAT, tile.f32);
    }

    const entry: GpuTileEntry = { texture: tex, encoding: tile.encoding };
    this.gpuTiles.set(key, entry);
    return entry;
  }

  private evictTileGpu(key: string): void {
    const entry = this.gpuTiles.get(key);
    if (entry && this.gl) {
      this.gl.deleteTexture(entry.texture);
      this.gpuTiles.delete(key);
    }
    this.canvas2dTiles.delete(key);
  }

  public clearGpu(): void {
    if (this.gl) {
      for (const e of this.gpuTiles.values()) {
        this.gl.deleteTexture(e.texture);
      }
    }
    this.gpuTiles.clear();
    this.canvas2dTiles.clear();
    this.tileCache.clearAll();
    this.dirty = true;
  }

  /**
   * Resolves a height.estimate texture + exact UV sub-rect for a given tile cell,
   * seamlessly falling back to coarser parent height tiles so hillshade NEVER pops flat->shaded.
   */
  private bindHeightForCell(
    worldId: string,
    lod: number,
    tx: number,
    tz: number
  ): { hasHeight: number; uv0: number; uv1: number; uvSpan: number; heightLodScale: number } {
    const gl = this.gl!;
    const exactParts: TileKeyParts = {
      worldId,
      layerId: 'height.estimate',
      lod,
      tx,
      tz,
      y: 64,
    };
    const exactTile = this.tileCache.get(exactParts);
    if (exactTile) {
      const gpu = this.getOrUploadGpuTile(makeTileKey(exactParts), exactTile);
      if (gpu) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, gpu.texture);
        return { hasHeight: 1, uv0: 0, uv1: 0, uvSpan: 1, heightLodScale: 1 << lod };
      }
    }

    const fb = this.tileCache.findFallbackParent(exactParts);
    if (fb) {
      const gpu = this.getOrUploadGpuTile(fb.key, fb.tile);
      if (gpu) {
        const div = 1 << fb.lodDelta;
        const uvSpan = 1 / div;
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, gpu.texture);
        return {
          hasHeight: 1,
          uv0: fb.subX * uvSpan,
          uv1: fb.subZ * uvSpan,
          uvSpan,
          heightLodScale: 1 << (lod + fb.lodDelta),
        };
      }
    }

    return { hasHeight: 0, uv0: 0, uv1: 0, uvSpan: 1, heightLodScale: 1 << lod };
  }

  public render(opts: MapRenderOptions, now: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.floor(rect.width));
    const cssH = Math.max(1, Math.floor(rect.height));
    const fbW = Math.floor(cssW * dpr);
    const fbH = Math.floor(cssH * dpr);

    if (this.canvas.width !== fbW || this.canvas.height !== fbH) {
      this.canvas.width = fbW;
      this.canvas.height = fbH;
    }

    const lod = this.computeLod();
    const s = 1 << lod;
    const tileBlocks = 256 * s;

    const halfW = (cssW * 0.5) * this.camera.blocksPerPixel;
    const halfH = (cssH * 0.5) * this.camera.blocksPerPixel;
    const minX = this.camera.centerX - halfW;
    const maxX = this.camera.centerX + halfW;
    const minZ = this.camera.centerZ - halfH;
    const maxZ = this.camera.centerZ + halfH;

    const minTx = Math.floor(minX / tileBlocks);
    const maxTx = Math.floor(maxX / tileBlocks);
    const minTz = Math.floor(minZ / tileBlocks);
    const maxTz = Math.floor(maxZ / tileBlocks);

    const primaryLayer =
      opts.mode === 'biome.relief' ? 'biome.block' : opts.mode;
    const wantsHeight =
      opts.mode === 'height.estimate' ||
      (opts.mode === 'biome.relief' && opts.hasHeightLayer);

    const centerTx = this.camera.centerX / tileBlocks;
    const centerTz = this.camera.centerZ / tileBlocks;
    const visible: { tx: number; tz: number; dist: number }[] = [];
    for (let tz = minTz; tz <= maxTz; tz++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const dx = tx + 0.5 - centerTx;
        const dz = tz + 0.5 - centerTz;
        visible.push({ tx, tz, dist: dx * dx + dz * dz });
      }
    }
    visible.sort((a, b) => a.dist - b.dist);

    const keepKeys = new Set<string>();
    let readyCount = 0;
    const coarseLod = Math.min(lod + 2, 7);
    const coarseLayer =
      primaryLayer === 'biome.block' ? 'biome.quart' : primaryLayer;

    if (opts.worldId) {
      // Stage 1 (Coarse-First): For cold viewports with no exact or fallback tile yet,
      // immediately request coarse preview tiles (typically only 1-4 tiles for the whole screen!)
      // so the user sees the full landmass + structure pins in ~25ms while fine tiles stream in.
      const coarseRequested = new Set<string>();
      for (const cell of visible) {
        const pKey: TileKeyParts = {
          worldId: opts.worldId,
          layerId: primaryLayer,
          lod,
          tx: cell.tx,
          tz: cell.tz,
          y: opts.y,
        };
        keepKeys.add(makeTileKey(pKey));
        const hasExact = Boolean(this.tileCache.get(pKey));
        if (hasExact) {
          readyCount++;
        } else {
          const hasAnyFallback =
            Boolean(this.tileCache.findFallbackParent(pKey)) ||
            this.tileCache.findFallbackChildren(pKey).length > 0;
          if (!hasAnyFallback && coarseLod > lod) {
            const d = coarseLod - lod;
            const div = 1 << d;
            const ctx = Math.floor(cell.tx / div);
            const ctz = Math.floor(cell.tz / div);
            const cKey: TileKeyParts = {
              worldId: opts.worldId,
              layerId: coarseLayer,
              lod: coarseLod,
              tx: ctx,
              tz: ctz,
              y: opts.y,
            };
            const ckStr = makeTileKey(cKey);
            keepKeys.add(ckStr);
            if (!coarseRequested.has(ckStr) && !this.tileCache.get(cKey)) {
              coarseRequested.add(ckStr);
              this.tileCache.request(cKey);
            }
          }
          // Stage 2: Simultaneously stream exact target-LOD fine tiles
          this.tileCache.request(pKey);
        }

        if (wantsHeight && primaryLayer !== 'height.estimate') {
          const hKey: TileKeyParts = {
            worldId: opts.worldId,
            layerId: 'height.estimate',
            lod,
            tx: cell.tx,
            tz: cell.tz,
            y: 64,
          };
          keepKeys.add(makeTileKey(hKey));
          if (!this.tileCache.get(hKey)) {
            this.tileCache.request(hKey);
          }
        }
      }
      this.tileCache.pruneInflight(keepKeys, lod);
    }

    this.refinementProgress = {
      loading: Boolean(opts.worldId) && visible.length > 0 && readyCount < visible.length,
      ready: readyCount,
      total: visible.length,
    };

    if (this.gl && this.program && this.vao) {
      this.renderWebGL(opts, visible, lod, tileBlocks, cssW, cssH, fbW, fbH, primaryLayer, wantsHeight, now);
    } else if (this.ctx2d) {
      this.renderCanvas2D(opts, visible, lod, tileBlocks, cssW, cssH, dpr, primaryLayer);
    }

    this.dirty = false;
  }

  private drawTileQuad(
    renderKind: number,
    gpuTile: GpuTileEntry,
    screenX: number,
    screenY: number,
    pxW: number,
    pxH: number,
    uv0: number,
    uv1: number,
    uvW: number,
    uvH: number,
    heightInfo: { hasHeight: number; uv0: number; uv1: number; uvSpan: number; heightLodScale: number },
    lodScale: number,
    alpha: number
  ): void {
    const gl = this.gl!;
    if (renderKind === 0 || renderKind === 1) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, gpuTile.texture);
    } else if (renderKind === 2) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, gpuTile.texture);
    } else if (renderKind === 3) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, gpuTile.texture);
    }

    gl.uniform1i(this.uniforms.uHasHeightTex, heightInfo.hasHeight);
    gl.uniform4f(
      this.uniforms.uHeightUvRect,
      heightInfo.uv0,
      heightInfo.uv1,
      heightInfo.uvSpan,
      heightInfo.uvSpan
    );
    gl.uniform1f(this.uniforms.uLodScale, lodScale);
    gl.uniform1f(this.uniforms.uHeightLodScale, heightInfo.heightLodScale);
    gl.uniform1f(this.uniforms.uAlpha, alpha);
    // Pad quad by 0.5px to prevent subpixel hairline seams between tiles
    gl.uniform4f(this.uniforms.uRect, screenX, screenY, pxW + 0.5, pxH + 0.5);
    gl.uniform4f(this.uniforms.uUvRect, uv0, uv1, uvW, uvH);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private renderWebGL(
    opts: MapRenderOptions,
    visible: { tx: number; tz: number }[],
    lod: number,
    tileBlocks: number,
    cssW: number,
    cssH: number,
    fbW: number,
    fbH: number,
    primaryLayer: string,
    wantsHeight: boolean,
    now: number
  ): void {
    const gl = this.gl!;
    gl.viewport(0, 0, fbW, fbH);
    gl.clearColor(0.043, 0.059, 0.078, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (!opts.worldId) return;

    gl.useProgram(this.program!);
    gl.bindVertexArray(this.vao!);

    let renderKind = 0;
    let climateKind = 0;
    if (opts.mode === 'biome.relief') renderKind = 1;
    else if (opts.mode === 'height.estimate') renderKind = 2;
    else if (opts.mode.startsWith('climate.')) {
      renderKind = 3;
      const map: Record<string, number> = {
        'climate.temperature': 0,
        'climate.humidity': 1,
        'climate.continentalness': 2,
        'climate.erosion': 3,
        'climate.weirdness': 4,
        'climate.depth': 5,
      };
      climateKind = map[opts.mode] ?? 0;
    }

    gl.uniform2f(this.uniforms.uViewport, cssW, cssH);
    gl.uniform1i(this.uniforms.uRenderKind, renderKind);
    gl.uniform1i(this.uniforms.uClimateKind, climateKind);
    gl.uniform1f(this.uniforms.uTime, now * 0.001);
    gl.uniform1f(this.uniforms.uHillshade, opts.hillshadeStrength);
    gl.uniform1i(this.uniforms.uContours, opts.contours ? 1 : 0);
    gl.uniform1i(this.uniforms.uHasHighlight, opts.highlightedBiomes.size > 0 ? 1 : 0);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.uniform1i(this.uniforms.uPaletteTex, 3);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.highlightTex);
    gl.uniform1i(this.uniforms.uHighlightTex, 4);

    gl.uniform1i(this.uniforms.uBiomeTex, 0);
    gl.uniform1i(this.uniforms.uHeightTex, 1);
    gl.uniform1i(this.uniforms.uClimateTex, 2);

    const pxSize = tileBlocks / this.camera.blocksPerPixel;
    const noHeight = { hasHeight: 0, uv0: 0, uv1: 0, uvSpan: 1, heightLodScale: 1 << lod };

    for (const cell of visible) {
      const worldX = cell.tx * tileBlocks;
      const worldZ = cell.tz * tileBlocks;
      const screenX = cssW * 0.5 + (worldX - this.camera.centerX) / this.camera.blocksPerPixel;
      const screenY = cssH * 0.5 + (worldZ - this.camera.centerZ) / this.camera.blocksPerPixel;

      const pParts: TileKeyParts = {
        worldId: opts.worldId,
        layerId: primaryLayer,
        lod,
        tx: cell.tx,
        tz: cell.tz,
        y: opts.y,
      };

      const exactEntry = this.tileCache.getEntry(pParts);
      const heightInfo =
        renderKind === 1 && wantsHeight
          ? this.bindHeightForCell(opts.worldId, lod, cell.tx, cell.tz)
          : noHeight;

      // Determine smooth reveal alpha for newly arrived exact tiles
      const ageMs = exactEntry ? now - exactEntry.loadedAt : 0;
      const needsUnderlay = !exactEntry || ageMs < 95;

      // 1. Draw bidirectional fallback underlay (including fast biome.quart coarse preview!)
      if (needsUnderlay) {
        let fbParent = this.tileCache.findFallbackParent(pParts);
        if (!fbParent && primaryLayer === 'biome.block') {
          fbParent = this.tileCache.findFallbackParent({
            ...pParts,
            layerId: 'biome.quart',
          });
        }
        if (fbParent) {
          const gpuP = this.getOrUploadGpuTile(fbParent.key, fbParent.tile);
          if (gpuP) {
            const div = 1 << fbParent.lodDelta;
            const uvSpan = 1 / div;
            this.drawTileQuad(
              renderKind,
              gpuP,
              screenX,
              screenY,
              pxSize,
              pxSize,
              fbParent.subX * uvSpan,
              fbParent.subZ * uvSpan,
              uvSpan,
              uvSpan,
              heightInfo,
              1 << (lod + fbParent.lodDelta),
              1.0
            );
          }
        }

        // Also overlay sharper child tiles if zooming OUT (zero blank gaps!)
        const fbChildren = this.tileCache.findFallbackChildren(pParts);
        if (fbChildren.length > 0) {
          for (const ch of fbChildren) {
            const gpuC = this.getOrUploadGpuTile(ch.key, ch.tile);
            if (!gpuC) continue;
            const subW = pxSize / ch.div;
            const subX = screenX + ch.subX * subW;
            const subY = screenY + ch.subZ * subW;
            const childHeight =
              renderKind === 1 && wantsHeight
                ? this.bindHeightForCell(
                    opts.worldId,
                    lod - ch.lodDelta,
                    cell.tx * ch.div + ch.subX,
                    cell.tz * ch.div + ch.subZ
                  )
                : noHeight;
            this.drawTileQuad(
              renderKind,
              gpuC,
              subX,
              subY,
              subW,
              subW,
              0,
              0,
              1,
              1,
              childHeight,
              1 << (lod - ch.lodDelta),
              1.0
            );
          }
        }
      }

      // 2. Draw exact target-LOD tile on top (with smooth 95ms cross-fade over underlay)
      if (exactEntry) {
        const gpuExact = this.getOrUploadGpuTile(makeTileKey(pParts), exactEntry.tile);
        if (gpuExact) {
          // Re-bind cell height in case child loop changed TEXTURE1
          const finalHeight =
            renderKind === 1 && wantsHeight
              ? this.bindHeightForCell(opts.worldId, lod, cell.tx, cell.tz)
              : noHeight;
          const alpha = needsUnderlay ? Math.min(1, Math.max(0.15, ageMs / 95)) : 1.0;
          this.drawTileQuad(
            renderKind,
            gpuExact,
            screenX,
            screenY,
            pxSize,
            pxSize,
            0,
            0,
            1,
            1,
            finalHeight,
            1 << lod,
            alpha
          );
        }
      }
    }
  }

  private renderCanvas2D(
    opts: MapRenderOptions,
    visible: { tx: number; tz: number }[],
    lod: number,
    tileBlocks: number,
    cssW: number,
    cssH: number,
    dpr: number,
    primaryLayer: string
  ): void {
    const ctx = this.ctx2d!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b0f14';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.imageSmoothingEnabled = false;

    if (!opts.worldId) return;
    const pxSize = tileBlocks / this.camera.blocksPerPixel;

    for (const cell of visible) {
      const pParts: TileKeyParts = {
        worldId: opts.worldId,
        layerId: primaryLayer,
        lod,
        tx: cell.tx,
        tz: cell.tz,
        y: opts.y,
      };
      const tile = this.tileCache.get(pParts);
      if (!tile) continue;
      const key = makeTileKey(pParts);
      let off = this.canvas2dTiles.get(key);
      if (!off) {
        off = document.createElement('canvas');
        off.width = tile.width;
        off.height = tile.height;
        const octx = off.getContext('2d')!;
        const img = octx.createImageData(tile.width, tile.height);
        const data = img.data;
        if (tile.u16) {
          for (let i = 0; i < tile.u16.length; i++) {
            const idx = tile.u16[i];
            const p = idx * 4;
            data[i * 4 + 0] = this.paletteRgb[p + 0];
            data[i * 4 + 1] = this.paletteRgb[p + 1];
            data[i * 4 + 2] = this.paletteRgb[p + 2];
            data[i * 4 + 3] = 255;
          }
        } else if (tile.f32) {
          for (let i = 0; i < tile.f32.length; i++) {
            const v = Math.max(0, Math.min(255, Math.floor(((tile.f32[i] + 64) / 320) * 255)));
            data[i * 4 + 0] = v;
            data[i * 4 + 1] = v;
            data[i * 4 + 2] = v;
            data[i * 4 + 3] = 255;
          }
        } else if (tile.i32) {
          for (let i = 0; i < tile.i32.length; i++) {
            const v = Math.max(0, Math.min(255, Math.floor(((tile.i32[i] / 10000 + 1) * 0.5) * 255)));
            data[i * 4 + 0] = v;
            data[i * 4 + 1] = Math.floor(v * 0.8);
            data[i * 4 + 2] = 255 - v;
            data[i * 4 + 3] = 255;
          }
        }
        octx.putImageData(img, 0, 0);
        this.canvas2dTiles.set(key, off);
      }

      const worldX = cell.tx * tileBlocks;
      const worldZ = cell.tz * tileBlocks;
      const screenX = cssW * 0.5 + (worldX - this.camera.centerX) / this.camera.blocksPerPixel;
      const screenY = cssH * 0.5 + (worldZ - this.camera.centerZ) / this.camera.blocksPerPixel;
      ctx.drawImage(off, screenX, screenY, pxSize, pxSize);
    }
  }
}
