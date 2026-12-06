import type {
  BiomeEntry,
  DecodedTile,
  Dim,
  Lang,
  SpawnResponse,
  Stage,
  StructureRecord,
  WorldHandle,
} from '../types/api';
import { getBiomeColor, getBiomeLabel } from '../data/biomes';
import { getStructureIconSvg, getWaypointIcon } from '../data/customIcons';
import { getStructureLabel, getStructureMeta } from '../data/structures';
import type { Waypoint } from '../renderer/OverlayRenderer';
import { api } from './api';

export type ExportMapLayer = 'biome.relief' | 'biome.block' | 'height.estimate';
export type ExportLod = 0 | 1 | 2 | 3; // 0 = 1px:1block, 1 = 1px:2blocks, 2 = 1px:4blocks, 3 = 1px:8blocks

export interface HdMapExportOptions {
  world: WorldHandle;
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
  y: number;
  lod: ExportLod;
  layer: ExportMapLayer;
  hasHeightLayer: boolean;
  includeStructures: boolean;
  structureTypes: string[];
  structureStage: Stage;
  includeSpawnAndWaypoints: boolean;
  includeGridAndLegend: boolean;
  includeContours: boolean;
  lang: Lang;
  biomes: BiomeEntry[];
  spawn: SpawnResponse | null;
  waypoints: Waypoint[];
  onProgress?: (done: number, total: number, phase: string) => void;
}

function hexToRgb(hex: string): [number, number, number] {
  const c = hex.replace('#', '');
  return [
    parseInt(c.slice(0, 2), 16) || 100,
    parseInt(c.slice(2, 4), 16) || 116,
    parseInt(c.slice(4, 6), 16) || 139,
  ];
}

function rampHeightRgb(h: number): [number, number, number] {
  if (h < 62) {
    const u = Math.max(0, Math.min(1, (h + 64) / 126));
    return [
      Math.round((0.03 + u * 0.08) * 255),
      Math.round((0.1 + u * 0.28) * 255),
      Math.round((0.26 + u * 0.38) * 255),
    ];
  }
  const u = Math.max(0, Math.min(1, (h - 62) / 170));
  const stops: [number, number, number][] = [
    [61, 143, 87],
    [143, 173, 87],
    [173, 133, 89],
    [153, 148, 158],
    [242, 247, 255],
  ];
  const seg = Math.min(3, Math.floor(u * 4));
  const t = u * 4 - seg;
  const a = stops[seg];
  const b = stops[seg + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function computeHillshadeAt(
  vals: Float32Array,
  w: number,
  h: number,
  x: number,
  y: number,
  blocksPerPx: number
): number {
  const hL = vals[y * w + Math.max(0, x - 1)];
  const hR = vals[y * w + Math.min(w - 1, x + 1)];
  const hU = vals[Math.max(0, y - 1) * w + x];
  const hD = vals[Math.min(h - 1, y + 1) * w + x];
  const scale = Math.max(1, blocksPerPx * 0.75);
  const dzdx = (hR - hL) / (2 * scale);
  const dzdy = (hD - hU) / (2 * scale);
  const nx = -dzdx * 2.4;
  const ny = -dzdy * 2.4;
  const nz = 1.0;
  const invLen = 1 / Math.hypot(nx, ny, nz);
  const ndl = Math.max(0, Math.min(1, (nx * -0.62 + ny * -0.58 + nz * 0.53) * invLen));
  return 0.68 + ndl * 0.54;
}

function loadSvgImage(svg: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

function escapeXml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function stripOuterSvg(svg: string): string {
  return svg
    .replace(/^[\s\S]*?<svg[^>]*>/i, '')
    .replace(/<\/svg>\s*$/i, '');
}

/**
 * Fetches exact full-resolution CBT1 tiles covering the exact bounding box at 1px = 2^lod blocks,
 * stitching them seamlessly into exact proportional Uint16 / Float32 arrays (NO downsampling!).
 */
async function stitchExactTiles(opts: HdMapExportOptions): Promise<{
  width: number;
  height: number;
  blocksPerPx: number;
  originX: number;
  originZ: number;
  biomes: Uint16Array | null;
  heights: Float32Array | null;
  structures: StructureRecord[];
}> {
  const s = 1 << opts.lod;
  const minX = Math.min(opts.bounds.minX, opts.bounds.maxX);
  const maxX = Math.max(opts.bounds.minX, opts.bounds.maxX);
  const minZ = Math.min(opts.bounds.minZ, opts.bounds.maxZ);
  const maxZ = Math.max(opts.bounds.minZ, opts.bounds.maxZ);

  const pxMinX = Math.floor(minX / s);
  const pxMaxX = Math.ceil(maxX / s);
  const pxMinZ = Math.floor(minZ / s);
  const pxMaxZ = Math.ceil(maxZ / s);

  const width = Math.max(1, pxMaxX - pxMinX);
  const height = Math.max(1, pxMaxZ - pxMinZ);

  if (width > 8192 || height > 8192 || width * height > 33_554_432) {
    throw new Error(
      opts.lang === 'zh'
        ? `输出尺寸 ${width}×${height} 超过单图上限（最大 8192×8192，总像素 ≤ 33M），请增大像素比例（如 1:2 或 1:4）或缩小框选范围。`
        : `Output size ${width}x${height} exceeds limit (max 8192x8192, <=33M px). Choose a coarser scale or smaller area.`
    );
  }

  const minTx = Math.floor(pxMinX / 256);
  const maxTx = Math.floor((pxMaxX - 1) / 256);
  const minTz = Math.floor(pxMinZ / 256);
  const maxTz = Math.floor((pxMaxZ - 1) / 256);

  const needBiome = opts.layer !== 'height.estimate';
  const needHeight = opts.hasHeightLayer && opts.layer !== 'biome.block';

  const jobs: { kind: 'biome' | 'height'; tx: number; tz: number }[] = [];
  for (let tz = minTz; tz <= maxTz; tz++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (needBiome) jobs.push({ kind: 'biome', tx, tz });
      if (needHeight) jobs.push({ kind: 'height', tx, tz });
    }
  }

  const biomesOut = needBiome ? new Uint16Array(width * height) : null;
  const heightsOut = needHeight ? new Float32Array(width * height) : null;

  let done = 0;
  const totalTasks = jobs.length + (opts.includeStructures ? 1 : 0);
  const concurrency = 8;
  let cursor = 0;

  const copyTileToBuffer = (job: { kind: 'biome' | 'height'; tx: number; tz: number }, tile: DecodedTile) => {
    const tilePxX0 = job.tx * 256;
    const tilePxZ0 = job.tz * 256;
    const copyX0 = Math.max(pxMinX, tilePxX0);
    const copyX1 = Math.min(pxMaxX, tilePxX0 + 256);
    const copyZ0 = Math.max(pxMinZ, tilePxZ0);
    const copyZ1 = Math.min(pxMaxZ, tilePxZ0 + 256);

    for (let pz = copyZ0; pz < copyZ1; pz++) {
      const srcRow = (pz - tilePxZ0) * 256;
      const dstRow = (pz - pxMinZ) * width;
      const srcXStart = copyX0 - tilePxX0;
      const dstXStart = copyX0 - pxMinX;
      const len = copyX1 - copyX0;

      if (job.kind === 'biome' && tile.u16 && biomesOut) {
        biomesOut.set(tile.u16.subarray(srcRow + srcXStart, srcRow + srcXStart + len), dstRow + dstXStart);
      } else if (job.kind === 'height' && tile.f32 && heightsOut) {
        heightsOut.set(tile.f32.subarray(srcRow + srcXStart, srcRow + srcXStart + len), dstRow + dstXStart);
      }
    }
  };

  const worker = async () => {
    while (cursor < jobs.length) {
      const idx = cursor++;
      const job = jobs[idx];
      const layerId = job.kind === 'biome' ? 'biome.block' : 'height.estimate';
      const tile = await api.fetchTile(
        opts.world.worldId,
        layerId,
        opts.lod,
        job.tx,
        job.tz,
        job.kind === 'biome' ? opts.y : 64
      );
      copyTileToBuffer(job, tile);
      done++;
      opts.onProgress?.(
        done,
        totalTasks,
        opts.lang === 'zh' ? `拼接无损瓦片 ${done}/${totalTasks}` : `Stitching tiles ${done}/${totalTasks}`
      );
    }
  };

  const structPromise: Promise<StructureRecord[]> = opts.includeStructures && opts.structureTypes.length > 0
    ? api
        .exportRegionJson(opts.world.worldId, {
          minX,
          maxX,
          minZ,
          maxZ,
          y: opts.y,
          step: 64,
          includeBiomes: false,
          includeBiomeGrid: false,
          structureTypes: opts.structureTypes,
          structureStage: opts.structureStage,
        })
        .then((r) => {
          done++;
          opts.onProgress?.(done, totalTasks, opts.lang === 'zh' ? '结构加载完成' : 'Structures ready');
          return r.structures;
        })
        .catch(() => [])
    : Promise.resolve([]);

  await Promise.all([
    ...Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()),
    structPromise,
  ]);

  const structures = await structPromise;

  return {
    width,
    height,
    blocksPerPx: s,
    originX: pxMinX * s,
    originZ: pxMinZ * s,
    biomes: biomesOut,
    heights: heightsOut,
    structures,
  };
}

/**
 * Exports an EXACT proportional, UNCOMPRESSED lossless PNG stitched directly from full-resolution CBT1 tiles.
 * Zero downsampling, zero tile seams in hillshade/contours, crisp vector icons & legend.
 */
export async function exportHdRegionPng(opts: HdMapExportOptions): Promise<{
  blob: Blob;
  width: number;
  height: number;
}> {
  const data = await stitchExactTiles(opts);
  const { width, height, blocksPerPx, originX, originZ, biomes, heights, structures } = data;

  const footerH = opts.includeGridAndLegend ? Math.max(64, Math.min(96, Math.round(height * 0.06))) : 0;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height + footerH;
  const ctx = out.getContext('2d')!;

  const palette = new Map<number, [number, number, number]>();
  for (const b of opts.biomes) {
    palette.set(b.index, hexToRgb(getBiomeColor(b.id, b.colorRgb)));
  }

  const imgData = ctx.createImageData(width, height);
  const px = imgData.data;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const i = rowOff + x;
      let r = 22;
      let g = 30;
      let b = 42;

      if (opts.layer === 'height.estimate' && heights) {
        [r, g, b] = rampHeightRgb(heights[i]);
        const shade = computeHillshadeAt(heights, width, height, x, y, blocksPerPx);
        r = Math.min(255, Math.round(r * shade));
        g = Math.min(255, Math.round(g * shade));
        b = Math.min(255, Math.round(b * shade));
      } else if (biomes) {
        const idx = biomes[i];
        const rgb = palette.get(idx);
        if (rgb) [r, g, b] = rgb;

        const idxR = biomes[rowOff + Math.min(width - 1, x + 1)];
        const idxD = biomes[Math.min(height - 1, y + 1) * width + x];
        if (idx !== idxR || idx !== idxD) {
          r = Math.round(r * 0.91);
          g = Math.round(g * 0.91);
          b = Math.round(b * 0.91);
        }

        if (opts.layer === 'biome.relief' && heights) {
          const shade = computeHillshadeAt(heights, width, height, x, y, blocksPerPx);
          r = Math.min(255, Math.round(r * (0.28 + 0.72 * shade)));
          g = Math.min(255, Math.round(g * (0.28 + 0.72 * shade)));
          b = Math.min(255, Math.round(b * (0.28 + 0.72 * shade)));
        }
      }

      if (opts.includeContours && heights && (opts.layer === 'biome.relief' || opts.layer === 'height.estimate')) {
        const hv = heights[i];
        const hR = heights[rowOff + Math.min(width - 1, x + 1)];
        const hD = heights[Math.min(height - 1, y + 1) * width + x];
        const major = Math.floor(hv / 64) !== Math.floor(hR / 64) || Math.floor(hv / 64) !== Math.floor(hD / 64);
        const minor = Math.floor(hv / 16) !== Math.floor(hR / 16) || Math.floor(hv / 16) !== Math.floor(hD / 16);
        if (major) {
          r = Math.round(r * 0.62);
          g = Math.round(g * 0.62);
          b = Math.round(b * 0.62);
        } else if (minor) {
          r = Math.round(r * 0.85);
          g = Math.round(g * 0.85);
          b = Math.round(b * 0.85);
        }
      }

      const o = i * 4;
      px[o + 0] = r;
      px[o + 1] = g;
      px[o + 2] = b;
      px[o + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const toX = (wx: number) => (wx - originX) / blocksPerPx;
  const toY = (wz: number) => (wz - originZ) / blocksPerPx;
  const minX = originX;
  const maxX = originX + width * blocksPerPx;
  const minZ = originZ;
  const maxZ = originZ + height * blocksPerPx;
  const spanX = maxX - minX;

  // Crisp proportional coordinate grid
  if (opts.includeGridAndLegend) {
    const gridStep = spanX > 6000 ? 1024 : spanX > 2400 ? 512 : spanX > 1000 ? 256 : 128;
    const fontSize = Math.max(11, Math.min(18, Math.round(width / 110)));
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, monospace`;
    for (let x = Math.ceil(minX / gridStep) * gridStep; x <= maxX; x += gridStep) {
      const sx = Math.round(toX(x)) + 0.5;
      ctx.lineWidth = 1;
      ctx.strokeStyle = x === 0 ? 'rgba(52,211,153,0.48)' : 'rgba(241,245,249,0.16)';
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(9,13,19,0.88)';
      ctx.lineWidth = 3;
      ctx.strokeText(String(x), sx + 5, fontSize + 5);
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(String(x), sx + 5, fontSize + 5);
    }
    for (let z = Math.ceil(minZ / gridStep) * gridStep; z <= maxZ; z += gridStep) {
      const sy = Math.round(toY(z)) + 0.5;
      ctx.lineWidth = 1;
      ctx.strokeStyle = z === 0 ? 'rgba(52,211,153,0.48)' : 'rgba(241,245,249,0.16)';
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(width, sy);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(9,13,19,0.88)';
      ctx.lineWidth = 3;
      ctx.strokeText(String(z), 6, sy - 5);
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(String(z), 6, sy - 5);
    }
  }

  // Structure icons scaled cleanly to output resolution
  const pinR = Math.max(11, Math.min(19, Math.round(Math.min(width, height) / 90)));
  if (opts.includeStructures && structures.length > 0) {
    const iconCache = new Map<string, HTMLImageElement | null>();
    const uniqueKeys = new Set(structures.map((s) => `${s.type}|${s.variant ?? ''}`));
    await Promise.all(
      [...uniqueKeys].map(async (k) => {
        const [type, variant] = k.split('|');
        iconCache.set(k, await loadSvgImage(getStructureIconSvg(type, variant || null)));
      })
    );

    for (const st of structures) {
      const sx = toX(st.x);
      const sy = toY(st.z);
      if (sx < -pinR || sx > width + pinR || sy < -pinR || sy > height + pinR) continue;
      const meta = getStructureMeta(st.type);
      const isSpecial = st.variant === 'ship' || st.variant === 'basement' || st.variant === 'giant';
      ctx.save();
      ctx.fillStyle = isSpecial ? 'rgba(26, 20, 42, 0.95)' : 'rgba(11, 16, 24, 0.92)';
      ctx.strokeStyle = isSpecial ? '#fbbf24' : meta.color;
      ctx.lineWidth = Math.max(1.8, pinR * 0.16);
      ctx.beginPath();
      ctx.arc(sx, sy, pinR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const img = iconCache.get(`${st.type}|${st.variant ?? ''}`);
      if (img) {
        const sz = Math.round(pinR * 1.42);
        ctx.drawImage(img, sx - sz / 2, sy - sz / 2, sz, sz);
      }
      ctx.restore();
    }
  }

  // Spawn & Custom Waypoints
  if (opts.includeSpawnAndWaypoints) {
    if (opts.spawn && opts.world.dimension === 'minecraft:overworld') {
      const sx = toX(opts.spawn.x);
      const sy = toY(opts.spawn.z);
      if (sx >= 0 && sx <= width && sy >= 0 && sy <= height) {
        ctx.save();
        ctx.fillStyle = '#064e3b';
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(sx, sy, pinR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ecfdf5';
        ctx.font = `700 ${Math.max(11, Math.round(pinR * 0.9))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(opts.lang === 'zh' ? '出生点' : 'Spawn', sx, sy + pinR + 13);
        ctx.restore();
      }
    }
    for (const wp of opts.waypoints) {
      const sx = toX(wp.x);
      const sy = toY(wp.z);
      if (sx < 0 || sx > width || sy < 0 || sy > height) continue;
      const def = getWaypointIcon(wp.icon);
      const img = await loadSvgImage(def.svg.replaceAll('currentColor', wp.color));
      ctx.save();
      ctx.fillStyle = 'rgba(10, 15, 23, 0.95)';
      ctx.strokeStyle = wp.color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sx, sy, pinR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (img) {
        const sz = Math.round(pinR * 1.35);
        ctx.drawImage(img, sx - sz / 2, sy - sz / 2, sz, sz);
      }
      ctx.fillStyle = '#f8fafc';
      ctx.font = `600 ${Math.max(11, Math.round(pinR * 0.9))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(wp.label, sx, sy + pinR + 13);
      ctx.restore();
    }
  }

  // Cartographic Legend Footer
  if (opts.includeGridAndLegend && footerH > 0) {
    ctx.fillStyle = '#0b111a';
    ctx.fillRect(0, height, width, footerH);
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.beginPath();
    ctx.moveTo(0, height + 0.5);
    ctx.lineTo(width, height + 0.5);
    ctx.stroke();

    ctx.fillStyle = '#f1f5f9';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText(
      `Cubiomes Studio · ${opts.world.profileId} · Seed ${opts.world.seed}`,
      20,
      height + Math.round(footerH * 0.42)
    );
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 12px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(
      `${opts.world.dimension} | X [${minX}, ${maxX}] Z [${minZ}, ${maxZ}] Y=${opts.y} | 1px = ${blocksPerPx} block(s) | ${width}×${height} px Lossless PNG | ${structures.length} structures`,
      20,
      height + Math.round(footerH * 0.76)
    );
  }

  opts.onProgress?.(1, 1, opts.lang === 'zh' ? '正在编码无损 PNG...' : 'Encoding lossless PNG...');
  const blob = await new Promise<Blob>((resolve, reject) => {
    out.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to encode PNG'));
    }, 'image/png');
  });

  return { blob, width: out.width, height: out.height };
}

/**
 * Exports a genuine scalable Vector SVG stitched from exact CBT1 tiles.
 * Caps vector grid resolution cleanly so the SVG remains fast and editable in Figma/Illustrator/browsers.
 */
export async function exportHdRegionSvg(opts: HdMapExportOptions): Promise<{
  blob: Blob;
  width: number;
  height: number;
}> {
  // Ensure SVG pixel grid stays <= 1024 on longest edge for compact, snappy vector paths
  const span = Math.max(
    Math.abs(opts.bounds.maxX - opts.bounds.minX),
    Math.abs(opts.bounds.maxZ - opts.bounds.minZ)
  );
  let svgLod: ExportLod = opts.lod;
  while (svgLod < 3 && span / (1 << svgLod) > 1024) {
    svgLod = (svgLod + 1) as ExportLod;
  }

  const data = await stitchExactTiles({ ...opts, lod: svgLod });
  const { width, height, blocksPerPx, originX, originZ, biomes, heights, structures } = data;
  const cell = Math.max(1, Math.min(4, Math.floor(1440 / Math.max(width, height))));
  const mapW = width * cell;
  const mapH = height * cell;
  const footerH = opts.includeGridAndLegend ? 72 : 0;
  const totalH = mapH + footerH;

  const colorByIndex = new Map<number, string>();
  for (const b of opts.biomes) {
    colorByIndex.set(b.index, getBiomeColor(b.id, b.colorRgb));
  }

  const pathsByColor = new Map<string, string[]>();
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      let col: string;
      let run = 1;
      if (opts.layer === 'height.estimate' && heights) {
        const qh = Math.round(heights[y * width + x] / 8) * 8;
        const [r, g, b] = rampHeightRgb(qh);
        col = `rgb(${r},${g},${b})`;
        while (x + run < width && Math.round(heights[y * width + x + run] / 8) * 8 === qh) {
          run++;
        }
      } else if (biomes) {
        const idx = biomes[y * width + x];
        col = colorByIndex.get(idx) || '#334155';
        while (x + run < width && biomes[y * width + x + run] === idx) {
          run++;
        }
      } else {
        col = '#334155';
      }
      const list = pathsByColor.get(col) ?? [];
      list.push(`M${x * cell},${y * cell}h${run * cell}v${cell}h${-run * cell}z`);
      pathsByColor.set(col, list);
      x += run;
    }
  }

  const minX = originX;
  const maxX = originX + width * blocksPerPx;
  const minZ = originZ;
  const maxZ = originZ + height * blocksPerPx;
  const toX = (wx: number) => (((wx - originX) / blocksPerPx) * cell).toFixed(1);
  const toY = (wz: number) => (((wz - originZ) / blocksPerPx) * cell).toFixed(1);

  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${mapW} ${totalH}" width="${mapW}" height="${totalH}" shape-rendering="crispEdges">`,
    `<rect width="${mapW}" height="${totalH}" fill="#090d13"/>`,
    `<g id="biomes">`,
  ];

  for (const [col, segs] of pathsByColor.entries()) {
    parts.push(`<path fill="${col}" d="${segs.join('')}"/>`);
  }
  parts.push(`</g>`);

  if (opts.includeContours && heights && (opts.layer === 'biome.relief' || opts.layer === 'height.estimate')) {
    const contourSegs: string[] = [];
    for (let y = 0; y < height - 1; y++) {
      for (let x = 0; x < width - 1; x++) {
        const h0 = Math.floor(heights[y * width + x] / 32);
        const hR = Math.floor(heights[y * width + x + 1] / 32);
        const hD = Math.floor(heights[(y + 1) * width + x] / 32);
        if (h0 !== hR) contourSegs.push(`M${(x + 1) * cell},${y * cell}v${cell}`);
        if (h0 !== hD) contourSegs.push(`M${x * cell},${(y + 1) * cell}h${cell}`);
      }
    }
    if (contourSegs.length > 0) {
      parts.push(
        `<g id="contours" stroke="#090d13" stroke-opacity="0.32" stroke-width="1" fill="none"><path d="${contourSegs.join('')}"/></g>`
      );
    }
  }

  if (opts.includeGridAndLegend) {
    const spanX = maxX - minX;
    const gridStep = spanX > 6000 ? 1024 : spanX > 2400 ? 512 : spanX > 1000 ? 256 : 128;
    parts.push(`<g id="grid" shape-rendering="geometricPrecision" font-family="ui-monospace,monospace" font-size="11">`);
    for (let x = Math.ceil(minX / gridStep) * gridStep; x <= maxX; x += gridStep) {
      const sx = toX(x);
      const stroke = x === 0 ? 'rgba(52,211,153,0.45)' : 'rgba(241,245,249,0.16)';
      parts.push(`<line x1="${sx}" y1="0" x2="${sx}" y2="${mapH}" stroke="${stroke}" stroke-width="1"/>`);
      parts.push(`<text x="${Number(sx) + 4}" y="14" fill="#e2e8f0" stroke="#090d13" stroke-width="2.5" paint-order="stroke">${x}</text>`);
    }
    for (let z = Math.ceil(minZ / gridStep) * gridStep; z <= maxZ; z += gridStep) {
      const sy = toY(z);
      const stroke = z === 0 ? 'rgba(52,211,153,0.45)' : 'rgba(241,245,249,0.16)';
      parts.push(`<line x1="0" y1="${sy}" x2="${mapW}" y2="${sy}" stroke="${stroke}" stroke-width="1"/>`);
      parts.push(`<text x="6" y="${Number(sy) - 4}" fill="#e2e8f0" stroke="#090d13" stroke-width="2.5" paint-order="stroke">${z}</text>`);
    }
    parts.push(`</g>`);
  }

  if (opts.includeStructures && structures.length > 0) {
    parts.push(`<g id="structures" shape-rendering="geometricPrecision">`);
    for (const s of structures) {
      const sx = Number(toX(s.x));
      const sy = Number(toY(s.z));
      if (sx < -20 || sx > mapW + 20 || sy < -20 || sy > mapH + 20) continue;
      const meta = getStructureMeta(s.type);
      const stroke = s.variant === 'ship' || s.variant === 'basement' || s.variant === 'giant' ? '#fbbf24' : meta.color;
      const inner = stripOuterSvg(getStructureIconSvg(s.type, s.variant));
      const title = escapeXml(`${getStructureLabel(s.type, opts.lang, s.variant)} (${s.x}, ${s.z})`);
      parts.push(
        `<g transform="translate(${sx.toFixed(1)},${sy.toFixed(1)})"><title>${title}</title>` +
          `<circle r="13" fill="#0b1018" fill-opacity="0.92" stroke="${stroke}" stroke-width="2"/>` +
          `<g transform="translate(-9,-9) scale(0.75)">${inner}</g></g>`
      );
    }
    parts.push(`</g>`);
  }

  if (opts.includeSpawnAndWaypoints) {
    parts.push(`<g id="markers" shape-rendering="geometricPrecision">`);
    if (opts.spawn && opts.world.dimension === 'minecraft:overworld') {
      const sx = Number(toX(opts.spawn.x));
      const sy = Number(toY(opts.spawn.z));
      if (sx >= 0 && sx <= mapW && sy >= 0 && sy <= mapH) {
        parts.push(
          `<g transform="translate(${sx.toFixed(1)},${sy.toFixed(1)})">` +
            `<circle r="11" fill="#064e3b" stroke="#34d399" stroke-width="2.2"/>` +
            `<polygon points="0,-6 2,-2 6,0 2,2 0,6 -2,2 -6,0 -2,-2" fill="#ecfdf5"/>` +
            `<text y="23" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="700" fill="#6ee7b7" stroke="#090d13" stroke-width="2.5" paint-order="stroke">${opts.lang === 'zh' ? '出生点' : 'Spawn'}</text></g>`
        );
      }
    }
    for (const wp of opts.waypoints) {
      const sx = Number(toX(wp.x));
      const sy = Number(toY(wp.z));
      if (sx < 0 || sx > mapW || sy < 0 || sy > mapH) continue;
      const def = getWaypointIcon(wp.icon);
      const inner = stripOuterSvg(def.svg.replaceAll('currentColor', wp.color));
      parts.push(
        `<g transform="translate(${sx.toFixed(1)},${sy.toFixed(1)})">` +
          `<circle r="13" fill="#0a0f17" stroke="${wp.color}" stroke-width="2.2"/>` +
          `<g transform="translate(-8.5,-8.5) scale(0.71)">${inner}</g>` +
          `<text y="24" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="600" fill="#f8fafc" stroke="#090d13" stroke-width="2.5" paint-order="stroke">${escapeXml(wp.label)}</text></g>`
      );
    }
    parts.push(`</g>`);
  }

  if (opts.includeGridAndLegend) {
    parts.push(
      `<g id="legend" shape-rendering="geometricPrecision">` +
        `<rect x="0" y="${mapH}" width="${mapW}" height="${footerH}" fill="#0b111a"/>` +
        `<line x1="0" y1="${mapH}" x2="${mapW}" y2="${mapH}" stroke="rgba(148,163,184,0.25)"/>` +
        `<text x="18" y="${mapH + 26}" fill="#f1f5f9" font-family="system-ui,sans-serif" font-size="14" font-weight="700">Cubiomes Studio · ${escapeXml(opts.world.profileId)} · Seed ${escapeXml(opts.world.seed)}</text>` +
        `<text x="18" y="${mapH + 49}" fill="#94a3b8" font-family="ui-monospace,monospace" font-size="12">${escapeXml(opts.world.dimension)} | X [${minX}, ${maxX}] Z [${minZ}, ${maxZ}] Y=${opts.y} | 1px=${blocksPerPx}m Vector SVG | ${structures.length} structures</text>` +
        `</g>`
    );
  }

  parts.push(`</svg>`);
  return {
    blob: new Blob([parts.join('\n')], { type: 'image/svg+xml;charset=utf-8' }),
    width: mapW,
    height: totalH,
  };
}
