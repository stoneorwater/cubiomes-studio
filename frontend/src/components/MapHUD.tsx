import { useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  Crosshair,
  Ruler,
  Pentagon,
  Mountain,
  Camera,
  Copy,
  MapPin,
  Sparkles,
  Trash2,
  Navigation,
  FileDown,
  Undo2,
  X,
} from 'lucide-react';
import type { Dim, Lang, SpawnResponse, StructureRecord } from '../types/api';
import { getBiomeColor, getBiomeLabel } from '../data/biomes';
import { getStructureLabel } from '../data/structures';
import { floorDiv } from '../lib/seed';
import {
  computePolygonMetrics,
  computePolylineDistance,
  type MeasureMode,
} from '../renderer/OverlayRenderer';

export interface CursorSampleInfo {
  x: number;
  y: number;
  z: number;
  biomeId: string | null;
  biomeIndex: number | null;
  biomeColor: string | null;
  height: number | null;
  temperature: number | null;
}

export interface ContextMenuState {
  screenX: number;
  screenY: number;
  worldX: number;
  worldZ: number;
  biomeIndex: number | null;
  biomeId: string | null;
  structure: StructureRecord | null;
}

interface MapHUDProps {
  lang: Lang;
  dockCollapsed: boolean;
  dimension: Dim;
  cursor: CursorSampleInfo | null;
  spawn: SpawnResponse | null;
  blocksPerPixel: number;
  fps: number;
  isRelief: boolean;
  measureMode: MeasureMode;
  measurePoints: { x: number; z: number }[];
  hasWaypoints: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFlyToSpawn: () => void;
  onFlyToCoords: (x: number, z: number) => void;
  onToggleRelief: () => void;
  onSetMeasureMode: (mode: MeasureMode) => void;
  onUndoMeasurePoint: () => void;
  onClearMeasure: () => void;
  onExportMeasuredArea: () => void;
  onOpenRegionExport: () => void;
  onScreenshot: () => void;
  contextMenu: ContextMenuState | null;
  onCloseContext: () => void;
  onCopyTp: (x: number, y: number | null, z: number) => void;
  onOpenWaypointModal: (x: number, z: number, label: string) => void;
  onClearWaypoints: () => void;
  onHighlightBiome: (idx: number) => void;
  onStartMeasureAt: (mode: 'path' | 'area', x: number, z: number) => void;
}

export function MapHUD({
  lang,
  dockCollapsed,
  dimension,
  cursor,
  spawn,
  blocksPerPixel,
  fps,
  isRelief,
  measureMode,
  measurePoints,
  hasWaypoints,
  onZoomIn,
  onZoomOut,
  onFlyToSpawn,
  onFlyToCoords,
  onToggleRelief,
  onSetMeasureMode,
  onUndoMeasurePoint,
  onClearMeasure,
  onExportMeasuredArea,
  onOpenRegionExport,
  onScreenshot,
  contextMenu,
  onCloseContext,
  onCopyTp,
  onOpenWaypointModal,
  onClearWaypoints,
  onHighlightBiome,
  onStartMeasureAt,
}: MapHUDProps) {
  const zh = lang === 'zh';
  const [gotoOpen, setGotoOpen] = useState(false);
  const [gotoX, setGotoX] = useState('0');
  const [gotoZ, setGotoZ] = useState('0');

  const rawMeters = blocksPerPixel * 82;
  const niceSteps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  const scaleMeters = niceSteps.find((s) => s >= rawMeters) ?? 20000;
  const scalePx = Math.max(36, Math.min(130, scaleMeters / blocksPerPixel));

  const distSpawn =
    cursor && spawn && dimension === 'minecraft:overworld'
      ? Math.round(Math.hypot(cursor.x - spawn.x, cursor.z - spawn.z))
      : null;

  const pathDist = measureMode === 'path' ? computePolylineDistance(measurePoints) : 0;
  const polyMetrics = measureMode === 'area' ? computePolygonMetrics(measurePoints) : null;

  return (
    <>
      {/* Active Measurement Telemetry Banner */}
      {measureMode !== 'off' && (
        <div
          className="glass-strong"
          style={{
            position: 'absolute',
            top: 78,
            right: 14,
            zIndex: 28,
            borderRadius: 14,
            padding: '9px 13px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            borderColor: measureMode === 'area' ? 'rgba(52, 211, 153, 0.5)' : 'rgba(56, 189, 248, 0.5)',
            animation: 'slideDownFade 0.25s var(--ease-spring) both',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            {measureMode === 'area' ? (
              <Pentagon size={15} color="#34d399" />
            ) : (
              <Ruler size={15} color="#38bdf8" />
            )}
            <div>
              <div style={{ fontSize: 12, fontWeight: 700 }}>
                {measureMode === 'area'
                  ? zh
                    ? '多边形面积测量'
                    : 'Polygon Area Measure'
                  : zh
                  ? '多路径点测距'
                  : 'Multi-Point Route Measure'}
              </div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {measurePoints.length === 0 ? (
                  zh ? '在地图上依次点击添加路径顶点' : 'Click map to place vertices'
                ) : measureMode === 'path' ? (
                  <>
                    {measurePoints.length} {zh ? '点' : 'pts'} ·{' '}
                    <span style={{ color: '#38bdf8', fontWeight: 700 }}>
                      {Math.round(pathDist).toLocaleString()} m
                    </span>
                    {dimension === 'minecraft:overworld' && (
                      <>
                        {' · '}
                        {zh ? '下界' : 'Nether'} {Math.round(pathDist / 8)} m
                      </>
                    )}
                    {' · '}
                    {zh ? '鞘翅约' : 'Elytra'} {Math.max(1, Math.round(pathDist / 30))}s
                  </>
                ) : (
                  <>
                    {measurePoints.length} {zh ? '顶点' : 'pts'} ·{' '}
                    <span style={{ color: '#34d399', fontWeight: 700 }}>
                      {Math.round(polyMetrics?.area ?? 0).toLocaleString()} {zh ? '格²' : 'm²'}
                    </span>
                    {' · '}
                    {((polyMetrics?.area ?? 0) / 256).toFixed(1)} {zh ? '区块' : 'chunks'} ·{' '}
                    {zh ? '周长' : 'Perim'} {Math.round(polyMetrics?.perimeter ?? 0)} m
                  </>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {measureMode === 'area' && measurePoints.length >= 3 && (
              <button
                type="button"
                className="chip active"
                onClick={onExportMeasuredArea}
                title={zh ? '导出该区域包围盒内的群系与结构' : 'Export biomes & structures in this region'}
              >
                <FileDown size={11} />
                <span>{zh ? '导出区域' : 'Export Area'}</span>
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              style={{ width: 26, height: 26 }}
              onClick={onUndoMeasurePoint}
              disabled={measurePoints.length === 0}
              title={zh ? '撤销上一点 (Backspace)' : 'Undo last point (Backspace)'}
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 26, height: 26 }}
              onClick={onClearMeasure}
              title={zh ? '关闭测量 (Esc)' : 'Close Measure (Esc)'}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Bottom-Left Cursor Inspector Pill */}
      <div className={`hud-bottom-left ${dockCollapsed ? 'dock-collapsed' : ''}`}>
        <div className="inspector-pill glass">
          {cursor ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  className="swatch"
                  style={{
                    width: 13,
                    height: 13,
                    borderRadius: 4,
                    background: cursor.biomeId
                      ? getBiomeColor(cursor.biomeId, cursor.biomeColor || undefined)
                      : '#334155',
                  }}
                />
                <span style={{ fontWeight: 600, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {cursor.biomeId ? getBiomeLabel(cursor.biomeId, lang) : zh ? '取样中...' : 'Sampling...'}
                </span>
              </div>

              <div className="inspector-sep" />

              <div className="mono" style={{ color: 'var(--text-primary)', fontSize: 11.5 }}>
                X <span style={{ color: 'var(--accent)' }}>{cursor.x}</span>
                {' · '}
                Z <span style={{ color: 'var(--accent)' }}>{cursor.z}</span>
                {' · '}
                Y <span style={{ color: 'var(--text-secondary)' }}>{cursor.y}</span>
              </div>

              <div className="inspector-sep inspector-optional" />

              <div className="mono inspector-optional" style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
                {zh ? '区块' : 'Chunk'} ({floorDiv(cursor.x, 16)}, {floorDiv(cursor.z, 16)})
              </div>

              {cursor.height !== null && (
                <>
                  <div className="inspector-sep" />
                  <div className="mono" style={{ color: 'var(--sky)', fontSize: 11.5 }}>
                    H≈{Math.round(cursor.height)}
                  </div>
                </>
              )}

              {distSpawn !== null && (
                <>
                  <div className="inspector-sep inspector-optional" />
                  <div className="mono inspector-optional" style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
                    {zh ? '距出生' : 'Spawn'} {distSpawn}m
                  </div>
                </>
              )}
            </>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>
              {zh ? '移动光标探索地图 · 右键复制 /tp 与自定义图标标点' : 'Hover map to inspect · Right-click for /tp & icon waypoints'}
            </span>
          )}
        </div>
      </div>

      {/* Bottom-Right Map Tools & Scale Bar */}
      <div className="hud-bottom-right">
        {gotoOpen && (
          <div
            className="glass-strong"
            style={{
              borderRadius: 13,
              padding: 10,
              display: 'flex',
              alignItems: 'flex-end',
              gap: 6,
              animation: 'popIn 0.18s var(--ease-spring) both',
            }}
          >
            <label style={{ fontSize: 10.5, color: 'var(--text-muted)', width: 78 }}>
              X
              <input
                type="number"
                className="field-input mono"
                style={{ marginTop: 3 }}
                value={gotoX}
                onChange={(e) => setGotoX(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onFlyToCoords(Number(gotoX) || 0, Number(gotoZ) || 0);
                    setGotoOpen(false);
                  }
                }}
              />
            </label>
            <label style={{ fontSize: 10.5, color: 'var(--text-muted)', width: 78 }}>
              Z
              <input
                type="number"
                className="field-input mono"
                style={{ marginTop: 3 }}
                value={gotoZ}
                onChange={(e) => setGotoZ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onFlyToCoords(Number(gotoX) || 0, Number(gotoZ) || 0);
                    setGotoOpen(false);
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="btn-primary"
              style={{ height: 30, padding: '0 11px', fontSize: 12 }}
              onClick={() => {
                onFlyToCoords(Number(gotoX) || 0, Number(gotoZ) || 0);
                setGotoOpen(false);
              }}
            >
              {zh ? '定位' : 'Go'}
            </button>
          </div>
        )}

        <div
          className="glass mono"
          style={{
            padding: '5px 11px',
            borderRadius: 9,
            fontSize: 11,
            color: 'var(--text-secondary)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div
              style={{
                width: scalePx,
                height: 6,
                borderLeft: '1.5px solid var(--accent)',
                borderRight: '1.5px solid var(--accent)',
                borderBottom: '1.5px solid var(--accent)',
              }}
            />
            <span style={{ color: 'var(--text-primary)' }}>
              {scaleMeters >= 1000 ? `${scaleMeters / 1000} km` : `${scaleMeters} m`}
            </span>
          </div>
          <span style={{ color: 'var(--border-strong)' }}>|</span>
          <span>{Math.round(fps)} FPS</span>
        </div>

        <div className="map-tool-cluster glass">
          <button type="button" className="icon-btn" onClick={onZoomIn} title={zh ? '放大' : 'Zoom In'}>
            <ZoomIn size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={onZoomOut} title={zh ? '缩小' : 'Zoom Out'}>
            <ZoomOut size={16} />
          </button>
          <div className="inspector-sep" style={{ height: 18, margin: '0 2px' }} />
          <button
            type="button"
            className={`icon-btn ${gotoOpen ? 'active' : ''}`}
            onClick={() => setGotoOpen((v) => !v)}
            title={zh ? '定位到指定坐标 (X, Z)' : 'Jump to Coordinates'}
          >
            <Navigation size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onFlyToSpawn}
            title={zh ? '回到出生点 / 原点 (Space)' : 'Fly to Spawn (Space)'}
          >
            <Crosshair size={16} />
          </button>
          <button
            type="button"
            className={`icon-btn ${isRelief ? 'active' : ''}`}
            onClick={onToggleRelief}
            title={zh ? '立体浮雕地形阴影 (H)' : 'Toggle Hillshade Relief (H)'}
          >
            <Mountain size={16} />
          </button>
          <div className="inspector-sep" style={{ height: 18, margin: '0 2px' }} />
          <button
            type="button"
            className={`icon-btn ${measureMode === 'path' ? 'active' : ''}`}
            onClick={() => onSetMeasureMode(measureMode === 'path' ? 'off' : 'path')}
            title={zh ? '多路径点折线测距 (M)' : 'Multi-Point Distance Measure (M)'}
          >
            <Ruler size={16} />
          </button>
          <button
            type="button"
            className={`icon-btn ${measureMode === 'area' ? 'active' : ''}`}
            onClick={() => onSetMeasureMode(measureMode === 'area' ? 'off' : 'area')}
            title={zh ? '多边形面积测量 (A)' : 'Polygon Area Measure (A)'}
          >
            <Pentagon size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenRegionExport}
            title={zh ? '一定范围群系与结构分析导出 (E)' : 'Export Biomes & Structures in Range (E)'}
          >
            <FileDown size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onScreenshot}
            title={zh ? '保存高清地图截图 (PNG)' : 'Export Map PNG'}
          >
            <Camera size={16} />
          </button>
        </div>
      </div>

      {/* Right-Click Context Popover */}
      {contextMenu && (
        <div
          className="context-popover glass-strong"
          style={{
            left: Math.min(window.innerWidth - 245, Math.max(12, contextMenu.screenX)),
            top: Math.min(window.innerHeight - 270, Math.max(72, contextMenu.screenY)),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div
            className="mono"
            style={{
              padding: '5px 10px',
              fontSize: 11,
              color: 'var(--text-muted)',
              borderBottom: '1px solid var(--border-subtle)',
              marginBottom: 2,
            }}
          >
            {contextMenu.structure
              ? `${getStructureLabel(contextMenu.structure.type, lang)} (${contextMenu.structure.x}, ${contextMenu.structure.z})`
              : `X ${contextMenu.worldX}, Z ${contextMenu.worldZ}`}
          </div>

          <button
            type="button"
            className="context-item"
            onClick={() => {
              const tx = contextMenu.structure?.x ?? contextMenu.worldX;
              const ty = contextMenu.structure?.y ?? null;
              const tz = contextMenu.structure?.z ?? contextMenu.worldZ;
              onCopyTp(tx, ty, tz);
              onCloseContext();
            }}
          >
            <Copy size={14} color="var(--accent)" />
            <span>{zh ? '复制 /tp 传送指令' : 'Copy /tp Command'}</span>
          </button>

          <button
            type="button"
            className="context-item"
            onClick={() => {
              const x = contextMenu.structure?.x ?? contextMenu.worldX;
              const z = contextMenu.structure?.z ?? contextMenu.worldZ;
              const lbl = contextMenu.structure
                ? getStructureLabel(contextMenu.structure.type, lang)
                : contextMenu.biomeId
                ? getBiomeLabel(contextMenu.biomeId, lang)
                : `(${x}, ${z})`;
              onOpenWaypointModal(x, z, lbl);
              onCloseContext();
            }}
          >
            <MapPin size={14} color="var(--amber)" />
            <span>{zh ? '添加自定义图标标点...' : 'Add Custom Icon Waypoint...'}</span>
          </button>

          <button
            type="button"
            className="context-item"
            onClick={() => {
              onStartMeasureAt('path', contextMenu.worldX, contextMenu.worldZ);
              onCloseContext();
            }}
          >
            <Ruler size={14} color="var(--sky)" />
            <span>{zh ? '从此处开始多点测距' : 'Start Multi-Point Route Here'}</span>
          </button>

          <button
            type="button"
            className="context-item"
            onClick={() => {
              onStartMeasureAt('area', contextMenu.worldX, contextMenu.worldZ);
              onCloseContext();
            }}
          >
            <Pentagon size={14} color="#34d399" />
            <span>{zh ? '从此处框选测量面积' : 'Start Polygon Area Here'}</span>
          </button>

          {contextMenu.biomeIndex !== null && contextMenu.biomeId && (
            <button
              type="button"
              className="context-item"
              onClick={() => {
                onHighlightBiome(contextMenu.biomeIndex!);
                onCloseContext();
              }}
            >
              <Sparkles size={14} color="#c084fc" />
              <span>
                {zh
                  ? `高亮「${getBiomeLabel(contextMenu.biomeId, lang)}」`
                  : `Highlight ${getBiomeLabel(contextMenu.biomeId, lang)}`}
              </span>
            </button>
          )}

          {hasWaypoints && (
            <button
              type="button"
              className="context-item"
              style={{ color: 'var(--rose)' }}
              onClick={() => {
                onClearWaypoints();
                onCloseContext();
              }}
            >
              <Trash2 size={14} />
              <span>{zh ? '清除全部标点' : 'Clear All Waypoints'}</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
