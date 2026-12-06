import type { Dim, Lang, SpawnResponse, StructureRecord, Witness } from '../types/api';
import { getStructureLabel, getStructureMeta } from '../data/structures';
import { isSlimeChunk } from '../lib/seed';
import type { MapEngine } from './MapEngine';
import { getStructureIconImage, getWaypointIconImage } from './IconAtlas';

export type MeasureMode = 'off' | 'path' | 'area';

export interface Waypoint {
  id: string;
  label: string;
  x: number;
  z: number;
  icon: string;
  color: string;
}

export interface OverlayRenderState {
  seed: string;
  dimension: Dim;
  lang: Lang;
  showGrid: boolean;
  showSlime: boolean;
  showSpawn: boolean;
  spawn: SpawnResponse | null;
  structures: StructureRecord[];
  hoveredStructure: StructureRecord | null;
  witnesses: Witness[];
  waypoints: Waypoint[];
  measureMode: MeasureMode;
  measurePoints: { x: number; z: number }[];
  cursorWorld: { x: number; z: number } | null;
}

export interface StructureHitTarget {
  structure: StructureRecord;
  sx: number;
  sy: number;
  radius: number;
}

export function computePolylineDistance(points: { x: number; z: number }[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  return total;
}

export function computePolygonMetrics(points: { x: number; z: number }[]): {
  area: number;
  perimeter: number;
  centroid: { x: number; z: number };
} {
  if (points.length < 3) {
    return {
      area: 0,
      perimeter: computePolylineDistance(points),
      centroid: points[0] ?? { x: 0, z: 0 },
    };
  }
  let area2 = 0;
  let perimeter = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const cross = a.x * b.z - b.x * a.z;
    area2 += cross;
    perimeter += Math.hypot(b.x - a.x, b.z - a.z);
    cx += (a.x + b.x) * cross;
    cz += (a.z + b.z) * cross;
  }
  const area = Math.abs(area2) * 0.5;
  const centroid =
    Math.abs(area2) > 1e-6
      ? { x: cx / (3 * area2), z: cz / (3 * area2) }
      : {
          x: points.reduce((s, p) => s + p.x, 0) / points.length,
          z: points.reduce((s, p) => s + p.z, 0) / points.length,
        };
  return { area, perimeter, centroid };
}

export function renderOverlay(
  canvas: HTMLCanvasElement,
  engine: MapEngine,
  state: OverlayRenderState,
  now: number
): StructureHitTarget[] {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  const fbW = Math.floor(w * dpr);
  const fbH = Math.floor(h * dpr);

  if (canvas.width !== fbW || canvas.height !== fbH) {
    canvas.width = fbW;
    canvas.height = fbH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const bpp = engine.camera.blocksPerPixel;
  const minX = engine.camera.centerX - (w * 0.5) * bpp;
  const maxX = engine.camera.centerX + (w * 0.5) * bpp;
  const minZ = engine.camera.centerZ - (h * 0.5) * bpp;
  const maxZ = engine.camera.centerZ + (h * 0.5) * bpp;

  // 1. Slime Chunks (Overworld only)
  if (state.showSlime && state.dimension === 'minecraft:overworld' && bpp <= 4.5) {
    const minCx = Math.floor(minX / 16);
    const maxCx = Math.floor(maxX / 16);
    const minCz = Math.floor(minZ / 16);
    const maxCz = Math.floor(maxZ / 16);
    const chunkPx = 16 / bpp;

    if ((maxCx - minCx) * (maxCz - minCz) <= 9000) {
      ctx.fillStyle = 'rgba(52, 211, 153, 0.24)';
      ctx.strokeStyle = 'rgba(110, 231, 183, 0.58)';
      ctx.lineWidth = 1;
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          if (isSlimeChunk(state.seed, cx, cz)) {
            const p = engine.worldToScreen(cx * 16, cz * 16);
            ctx.fillRect(p.x + 0.5, p.y + 0.5, chunkPx - 1, chunkPx - 1);
            if (chunkPx >= 10) {
              ctx.strokeRect(p.x + 0.5, p.y + 0.5, chunkPx - 1, chunkPx - 1);
            }
          }
        }
      }
    }
  }

  // 2. Adaptive Cartographic Grid
  if (state.showGrid) {
    const step =
      bpp <= 1.2 ? 16 : bpp <= 4 ? 64 : bpp <= 16 ? 256 : bpp <= 64 ? 512 : 2048;
    const startX = Math.floor(minX / step) * step;
    const startZ = Math.floor(minZ / step) * step;

    ctx.lineWidth = 1;
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'top';

    for (let x = startX; x <= maxX; x += step) {
      const sx = Math.round(engine.worldToScreen(x, 0).x) + 0.5;
      const isMajor = x === 0 || x % (step * 4) === 0;
      ctx.strokeStyle =
        x === 0
          ? 'rgba(52, 211, 153, 0.38)'
          : isMajor
          ? 'rgba(226, 232, 240, 0.16)'
          : 'rgba(226, 232, 240, 0.07)';
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();

      if (isMajor && sx > 36 && sx < w - 36) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(9, 13, 19, 0.82)';
        ctx.strokeText(String(x), sx + 4, 72);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
        ctx.fillText(String(x), sx + 4, 72);
        ctx.lineWidth = 1;
      }
    }

    for (let z = startZ; z <= maxZ; z += step) {
      const sy = Math.round(engine.worldToScreen(0, z).y) + 0.5;
      const isMajor = z === 0 || z % (step * 4) === 0;
      ctx.strokeStyle =
        z === 0
          ? 'rgba(52, 211, 153, 0.38)'
          : isMajor
          ? 'rgba(226, 232, 240, 0.16)'
          : 'rgba(226, 232, 240, 0.07)';
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();

      if (isMajor && sy > 80 && sy < h - 72) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(9, 13, 19, 0.82)';
        ctx.strokeText(String(z), w - 58, sy + 3);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
        ctx.fillText(String(z), w - 58, sy + 3);
        ctx.lineWidth = 1;
      }
    }
  }

  // 3. Seed Finder Witness Highlights (pulsing golden radar rings)
  const pulse = 0.5 + 0.5 * Math.sin(now * 0.0045);
  for (const wit of state.witnesses) {
    if (wit.dimension !== state.dimension) continue;
    for (const pt of wit.points) {
      const p = engine.worldToScreen(pt.x, pt.z);
      if (p.x < -60 || p.x > w + 60 || p.y < -60 || p.y > h + 60) continue;
      ctx.save();
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.4 + 0.45 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 12 + pulse * 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    for (const st of wit.structures) {
      const p = engine.worldToScreen(st.x, st.z);
      if (p.x < -60 || p.x > w + 60 || p.y < -60 || p.y > h + 60) continue;
      ctx.save();
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.5 + 0.45 * pulse})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 18 + pulse * 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4. Spawn Marker
  if (state.showSpawn && state.spawn && state.dimension === 'minecraft:overworld') {
    const sp = engine.worldToScreen(state.spawn.x, state.spawn.z);
    if (sp.x >= -60 && sp.x <= w + 60 && sp.y >= -60 && sp.y <= h + 60) {
      ctx.save();
      const waveR = 14 + ((now * 0.025) % 24);
      const waveAlpha = Math.max(0, 1 - (waveR - 14) / 24) * 0.55;
      ctx.strokeStyle = `rgba(52, 211, 153, ${waveAlpha})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, waveR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#064e3b';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ecfdf5';
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y - 6.5);
      ctx.lineTo(sp.x + 2, sp.y - 2);
      ctx.lineTo(sp.x + 6.5, sp.y);
      ctx.lineTo(sp.x + 2, sp.y + 2);
      ctx.lineTo(sp.x, sp.y + 6.5);
      ctx.lineTo(sp.x - 2, sp.y + 2);
      ctx.lineTo(sp.x - 6.5, sp.y);
      ctx.lineTo(sp.x - 2, sp.y - 2);
      ctx.closePath();
      ctx.fill();

      const label = state.lang === 'zh' ? '出生点' : 'Spawn';
      ctx.font = '600 11px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(label).width;
      const px = sp.x - (tw + 12) / 2;
      const py = sp.y + 15;
      ctx.fillStyle = 'rgba(6, 20, 18, 0.88)';
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.5)';
      ctx.lineWidth = 1;
      roundRect(ctx, px, py, tw + 12, 18, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6ee7b7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, sp.x, py + 9.5);
      ctx.restore();
    }
  }

  // 5. Structure Pins (with bespoke GPT-crafted SVG icons!)
  const targets: StructureHitTarget[] = [];
  for (const s of state.structures) {
    if (s.dimension !== state.dimension) continue;
    const p = engine.worldToScreen(s.x, s.z);
    if (p.x < -30 || p.x > w + 30 || p.y < -30 || p.y > h + 30) continue;

    const meta = getStructureMeta(s.type);
    const isHovered = state.hoveredStructure?.key === s.key;
    const radius = isHovered ? 15.5 : 12.5;
    targets.push({ structure: s, sx: p.x, sy: p.y, radius: 16 });

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.62)';
    ctx.shadowBlur = isHovered ? 16 : 7;
    ctx.shadowOffsetY = 2;

    // Dark obsidian medallion with glowing accent border (gold highlight for ship/basement/giant variants!)
    const isSpecialVariant = s.variant === 'ship' || s.variant === 'basement' || s.variant === 'giant';
    ctx.fillStyle = isSpecialVariant ? 'rgba(26, 20, 42, 0.95)' : 'rgba(11, 16, 24, 0.92)';
    ctx.strokeStyle = isHovered ? '#ffffff' : isSpecialVariant ? '#fbbf24' : meta.color;
    ctx.lineWidth = isHovered ? 2.5 : isSpecialVariant ? 2.2 : 1.8;
    if (s.stage === 'candidate') {
      ctx.setLineDash([3, 2]);
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.shadowBlur = 0;
    const iconImg = getStructureIconImage(s.type, s.variant);
    if (iconImg) {
      const iconSize = isHovered ? 20 : 16;
      ctx.drawImage(iconImg, p.x - iconSize / 2, p.y - iconSize / 2, iconSize, iconSize);
    } else {
      ctx.fillStyle = meta.color;
      ctx.font = `700 ${isHovered ? 10 : 9}px ui-monospace, SFMono-Regular, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.short, p.x, p.y + 0.5);
    }

    if (isHovered) {
      const coordStr = s.y !== null ? `(${s.x}, Y=${s.y}, ${s.z})` : `(${s.x}, ${s.z})`;
      const title = `${getStructureLabel(s.type, state.lang, s.variant)} ${coordStr}`;
      ctx.font = '600 11.5px system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(title).width;
      const bx = p.x - (tw + 16) / 2;
      const by = p.y - 40;
      ctx.fillStyle = 'rgba(11, 15, 20, 0.95)';
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 1.2;
      roundRect(ctx, bx, by, tw + 16, 22, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, p.x, by + 11.5);
    }
    ctx.restore();
  }

  // 6. Custom User Waypoints (with bespoke SVG icons!)
  for (const wp of state.waypoints) {
    const p = engine.worldToScreen(wp.x, wp.z);
    if (p.x < -40 || p.x > w + 40 || p.y < -40 || p.y > h + 40) continue;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.58)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;

    // Pointer pin base
    ctx.fillStyle = wp.color;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - 5.5, p.y - 9);
    ctx.lineTo(p.x + 5.5, p.y - 9);
    ctx.closePath();
    ctx.fill();

    // Icon badge medallion
    ctx.fillStyle = 'rgba(10, 15, 23, 0.95)';
    ctx.strokeStyle = wp.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 19, 13.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    const wpImg = getWaypointIconImage(wp.icon, wp.color);
    if (wpImg) {
      ctx.drawImage(wpImg, p.x - 9, p.y - 28, 18, 18);
    } else {
      ctx.fillStyle = wp.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 19, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Label pill
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    const tw = ctx.measureText(wp.label).width;
    ctx.fillStyle = 'rgba(11, 15, 20, 0.9)';
    ctx.strokeStyle = `${wp.color}88`;
    ctx.lineWidth = 1;
    roundRect(ctx, p.x - (tw + 12) / 2, p.y + 4, tw + 12, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(wp.label, p.x, p.y + 13.5);
    ctx.restore();
  }

  // 7. Multi-Waypoint Distance & Polygon Area Measurement Tool
  if (state.measureMode !== 'off' && state.measurePoints.length > 0) {
    const fixed = state.measurePoints;
    const previewPts = state.cursorWorld ? [...fixed, state.cursorWorld] : [...fixed];
    const isArea = state.measureMode === 'area';
    const accent = isArea ? '#34d399' : '#38bdf8';

    ctx.save();

    // Polygon area fill
    if (isArea && previewPts.length >= 3) {
      ctx.beginPath();
      previewPts.forEach((pt, idx) => {
        const sp = engine.worldToScreen(pt.x, pt.z);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(52, 211, 153, 0.17)';
      ctx.fill();
    }

    // Fixed polyline segments
    if (fixed.length >= 2) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      fixed.forEach((pt, idx) => {
        const sp = engine.worldToScreen(pt.x, pt.z);
        if (idx === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      });
      if (isArea && fixed.length >= 3 && !state.cursorWorld) {
        ctx.closePath();
      }
      ctx.stroke();

      // Segment length pills
      for (let i = 1; i < fixed.length; i++) {
        const a = engine.worldToScreen(fixed[i - 1].x, fixed[i - 1].z);
        const b = engine.worldToScreen(fixed[i].x, fixed[i].z);
        const segLen = Math.hypot(fixed[i].x - fixed[i - 1].x, fixed[i].z - fixed[i - 1].z);
        if (Math.hypot(b.x - a.x, b.y - a.y) > 48) {
          drawPill(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2, `${Math.round(segLen)} m`, accent);
        }
      }
    }

    // Live rubber-band preview to cursor
    if (state.cursorWorld && fixed.length >= 1) {
      const last = engine.worldToScreen(fixed[fixed.length - 1].x, fixed[fixed.length - 1].z);
      const cur = engine.worldToScreen(state.cursorWorld.x, state.cursorWorld.z);
      ctx.strokeStyle = isArea ? 'rgba(52, 211, 153, 0.72)' : 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(cur.x, cur.y);
      if (isArea && fixed.length >= 2) {
        const first = engine.worldToScreen(fixed[0].x, fixed[0].z);
        ctx.lineTo(first.x, first.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Numbered vertex nodes
    fixed.forEach((pt, idx) => {
      const sp = engine.worldToScreen(pt.x, pt.z);
      ctx.fillStyle = '#090d13';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), sp.x, sp.y + 0.5);
    });

    // Area centroid readout badge
    if (isArea && previewPts.length >= 3) {
      const { area } = computePolygonMetrics(previewPts);
      const c = engine.worldToScreen(
        computePolygonMetrics(previewPts).centroid.x,
        computePolygonMetrics(previewPts).centroid.z
      );
      const chunks = (area / 256).toFixed(1);
      const label =
        state.lang === 'zh'
          ? `${Math.round(area).toLocaleString()} 格² (${chunks} 区块)`
          : `${Math.round(area).toLocaleString()} m² (${chunks} ch)`;
      drawPill(ctx, c.x, c.y, label, '#34d399');
    }

    ctx.restore();
  }

  return targets;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  borderColor: string
): void {
  ctx.save();
  ctx.font = '600 10.5px ui-monospace, SFMono-Regular, monospace';
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(9, 13, 19, 0.9)';
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  roundRect(ctx, cx - (tw + 12) / 2, cy - 10, tw + 12, 20, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
