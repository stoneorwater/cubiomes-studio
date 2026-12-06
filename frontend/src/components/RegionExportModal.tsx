import { useEffect, useMemo, useState } from 'react';
import {
  X,
  FileSpreadsheet,
  FileJson,
  Copy,
  RefreshCw,
  MapPin,
  Layers,
  Sparkles,
  Image as ImageIcon,
  FileCode2,
} from 'lucide-react';
import type {
  BiomeEntry,
  DimensionSpec,
  Lang,
  RegionExportResponse,
  SpawnResponse,
  Stage,
  WorldHandle,
} from '../types/api';
import { getBiomeColor, getBiomeLabel } from '../data/biomes';
import { getStructureLabel } from '../data/structures';
import { getStructureIconDataUrl } from '../renderer/IconAtlas';
import type { Waypoint } from '../renderer/OverlayRenderer';
import { api } from '../lib/api';
import {
  exportHdRegionPng,
  exportHdRegionSvg,
  type ExportLod,
  type ExportMapLayer,
} from '../lib/mapExporter';

export interface InitialExportBounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

interface RegionExportModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  world: WorldHandle | null;
  dimSpec: DimensionSpec | null;
  biomes: BiomeEntry[];
  spawn: SpawnResponse | null;
  waypoints: Waypoint[];
  yLevel: number;
  enabledStructures: Set<string>;
  structureStage: Stage;
  initialBounds: InitialExportBounds;
  getViewportBounds: () => InitialExportBounds;
  onFlyTo: (x: number, z: number) => void;
  onCopyTp: (x: number, y: number | null, z: number) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function RegionExportModal({
  open,
  onClose,
  lang,
  world,
  dimSpec,
  biomes,
  spawn,
  waypoints,
  yLevel,
  enabledStructures,
  structureStage,
  initialBounds,
  getViewportBounds,
  onFlyTo,
  onCopyTp,
  onToast,
}: RegionExportModalProps) {
  const zh = lang === 'zh';
  const [tab, setTab] = useState<'data' | 'image'>('data');
  const [minX, setMinX] = useState(initialBounds.minX);
  const [maxX, setMaxX] = useState(initialBounds.maxX);
  const [minZ, setMinZ] = useState(initialBounds.minZ);
  const [maxZ, setMaxZ] = useState(initialBounds.maxZ);
  const [step, setStep] = useState<4 | 8 | 16 | 32 | 64>(16);
  const [includeGrid, setIncludeGrid] = useState(false);

  // Image export options (uncompressed proportional HD!)
  const [imgLayer, setImgLayer] = useState<ExportMapLayer>('biome.relief');
  const [imgLod, setImgLod] = useState<ExportLod>(1); // 0=1:1, 1=1:2, 2=1:4, 3=1:8
  const [imgStructures, setImgStructures] = useState(true);
  const [imgMarkers, setImgMarkers] = useState(true);
  const [imgLegend, setImgLegend] = useState(true);
  const [imgContours, setImgContours] = useState(true);
  const [imgProgress, setImgProgress] = useState<string>('');

  const [loading, setLoading] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportingImg, setExportingImg] = useState<'png' | 'svg' | null>(null);
  const [report, setReport] = useState<RegionExportResponse | null>(null);

  useEffect(() => {
    if (open) {
      setMinX(initialBounds.minX);
      setMaxX(initialBounds.maxX);
      setMinZ(initialBounds.minZ);
      setMaxZ(initialBounds.maxZ);
      setReport(null);
    }
  }, [open, initialBounds.minX, initialBounds.maxX, initialBounds.minZ, initialBounds.maxZ]);

  const hasHeight = useMemo(
    () => Boolean(dimSpec?.layers.some((l) => l.id === 'height.estimate')),
    [dimSpec]
  );

  const structureTypes = useMemo(() => {
    const avail = new Set((dimSpec?.structures ?? []).map((s) => s.id));
    const chosen = [...enabledStructures].filter((id) => avail.has(id));
    return chosen.length > 0 ? chosen : [...avail];
  }, [dimSpec, enabledStructures]);

  const buildPayload = (forceGrids = false) => {
    const loX = Math.min(minX, maxX);
    const hiX = Math.max(minX, maxX);
    const loZ = Math.min(minZ, maxZ);
    const hiZ = Math.max(minZ, maxZ);

    // Ensure step fits within 512x512 grid budget when exporting images
    let effectiveStep = step;
    if (forceGrids) {
      const allowedSteps: (4 | 8 | 16 | 32 | 64)[] = [4, 8, 16, 32, 64];
      for (const s of allowedSteps) {
        if (s < effectiveStep) continue;
        const gw = Math.ceil((hiX - loX) / s);
        const gh = Math.ceil((hiZ - loZ) / s);
        if (gw * gh <= 262144) {
          effectiveStep = s;
          break;
        }
        effectiveStep = 64;
      }
    }

    return {
      minX: loX,
      maxX: hiX,
      minZ: loZ,
      maxZ: hiZ,
      y: yLevel,
      step: effectiveStep,
      includeBiomes: true,
      includeBiomeGrid: forceGrids || includeGrid,
      includeHeightGrid: forceGrids && hasHeight && imgLayer !== 'biome.block',
      structureTypes,
      structureStage,
    };
  };

  const runAnalysis = async () => {
    if (!world) return;
    setLoading(true);
    try {
      const res = await api.exportRegionJson(world.worldId, buildPayload(false));
      setReport(res);
    } catch (err) {
      onToast('error', (err as Error).message || 'Region analysis failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && world) {
      void runAnalysis();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, world?.worldId]);

  if (!open) return null;

  const setRadiusAround = (radius: number) => {
    const cx = spawn?.x ?? 0;
    const cz = spawn?.z ?? 0;
    setMinX(cx - radius);
    setMaxX(cx + radius);
    setMinZ(cz - radius);
    setMaxZ(cz + radius);
  };

  const applyViewport = () => {
    const b = getViewportBounds();
    setMinX(b.minX);
    setMaxX(b.maxX);
    setMinZ(b.minZ);
    setMaxZ(b.maxZ);
  };

  const downloadCsv = async () => {
    if (!world) return;
    setExportingCsv(true);
    try {
      const blob = await api.exportRegionCsv(world.worldId, buildPayload(false));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cubiomes-region-${world.seed}_${minX}_${minZ}_${maxX}_${maxZ}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('success', zh ? '已导出区域群系与结构 CSV 报表' : 'Exported region CSV report');
    } catch (err) {
      onToast('error', (err as Error).message || 'CSV export failed');
    } finally {
      setExportingCsv(false);
    }
  };

  const downloadJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cubiomes-region-${report.seed}_${report.bounds.minX}_${report.bounds.minZ}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('success', zh ? '已导出区域 JSON 数据' : 'Exported region JSON');
  };

  const copyMarkdown = () => {
    if (!report) return;
    const lines: string[] = [
      `# Cubiomes Studio 区域报告`,
      `- **种子**: \`${report.seed}\` | **版本**: ${report.profileId} | **维度**: ${report.dimension}`,
      `- **范围**: X [${report.bounds.minX}, ${report.bounds.maxX}], Z [${report.bounds.minZ}, ${report.bounds.maxZ}], Y=${report.bounds.y} (步长 ${report.bounds.step})`,
      ``,
      `## 生物群系占比 (共 ${report.biomeStats.length} 种)`,
      `| 群系 | 占比 | 采样点 | 示例坐标 |`,
      `|---|---:|---:|---|`,
      ...report.biomeStats.slice(0, 25).map(
        (b) =>
          `| ${getBiomeLabel(b.id, lang)} (\`${b.id}\`) | ${b.percent.toFixed(2)}% | ${b.samples} | \`/tp @s ${b.sampleX} ~ ${b.sampleZ}\` |`
      ),
      ``,
      `## 区域结构清单 (共 ${report.structures.length} 处)`,
      `| 结构 | 坐标 | 距中心 | 传送指令 |`,
      `|---|---|---:|---|`,
      ...report.structures.slice(0, 100).map(
        (s) =>
          `| ${getStructureLabel(s.type, lang, s.variant)} | (${s.x}, ${s.z}) | ${Math.round(s.distanceFromCenter)}m | \`/tp @s ${s.x} ${s.y ?? '~'} ${s.z}\` |`
      ),
    ];
    void navigator.clipboard.writeText(lines.join('\n'));
    onToast('success', zh ? '已复制 Markdown 区域报告到剪贴板' : 'Copied Markdown report');
  };

  const handleExportMapImage = async (kind: 'png' | 'svg') => {
    if (!world) return;
    setExportingImg(kind);
    setImgProgress(zh ? '准备高清无损瓦片...' : 'Preparing lossless tiles...');
    try {
      const exportOpts = {
        world,
        bounds: {
          minX: Math.min(minX, maxX),
          maxX: Math.max(minX, maxX),
          minZ: Math.min(minZ, maxZ),
          maxZ: Math.max(minZ, maxZ),
        },
        y: yLevel,
        lod: imgLod,
        layer: !hasHeight && imgLayer !== 'biome.block' ? 'biome.block' : imgLayer,
        hasHeightLayer: hasHeight,
        includeStructures: imgStructures,
        structureTypes,
        structureStage,
        includeSpawnAndWaypoints: imgMarkers,
        includeGridAndLegend: imgLegend,
        includeContours: imgContours,
        lang,
        biomes,
        spawn,
        waypoints,
        onProgress: (_done: number, _total: number, phase: string) => setImgProgress(phase),
      };

      const res =
        kind === 'png'
          ? await exportHdRegionPng(exportOpts)
          : await exportHdRegionSvg(exportOpts);

      const url = URL.createObjectURL(res.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cubiomes-hd-${world.seed}_${exportOpts.bounds.minX}_${exportOpts.bounds.minZ}_${res.width}x${res.height}.${kind}`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(
        'success',
        kind === 'png'
          ? zh
            ? `已导出无损高清 PNG (${res.width}×${res.height} px)`
            : `Exported lossless HD PNG (${res.width}×${res.height} px)`
          : zh
          ? `已导出无损矢量 SVG (${res.width}×${res.height})`
          : `Exported vector SVG (${res.width}×${res.height})`
      );
    } catch (err) {
      onToast('error', (err as Error).message || `Failed to export ${kind.toUpperCase()}`);
    } finally {
      setExportingImg(null);
      setImgProgress('');
    }
  };

  const spanX = Math.abs(maxX - minX);
  const spanZ = Math.abs(maxZ - minZ);
  const outPxW = Math.max(1, Math.ceil(spanX / (1 << imgLod)));
  const outPxH = Math.max(1, Math.ceil(spanZ / (1 << imgLod)));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card glass-strong"
        style={{ width: 'min(780px, calc(100vw - 32px))', maxHeight: '88vh', overflow: 'hidden' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Layers size={18} color="var(--accent)" />
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 700 }}>
                {zh ? '指定范围地图图片与数据导出工作室' : 'Region Map Image & Data Export Studio'}
              </h3>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {spanX} × {spanZ} {zh ? '方块' : 'blocks'} · Y={yLevel}
              </div>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="dock-tabs" style={{ borderRadius: 12, border: '1px solid var(--border-subtle)' }}>
          <button
            type="button"
            className={`dock-tab ${tab === 'data' ? 'active' : ''}`}
            onClick={() => setTab('data')}
          >
            <FileSpreadsheet size={13} />
            <span>{zh ? '群系与结构数据统计 (CSV / JSON)' : 'Data & Stats (CSV / JSON)'}</span>
          </button>
          <button
            type="button"
            className={`dock-tab ${tab === 'image' ? 'active' : ''}`}
            onClick={() => setTab('image')}
          >
            <ImageIcon size={13} />
            <span>{zh ? '地图图片导出 (高清 PNG / 矢量 SVG)' : 'Map Image Export (PNG / Vector SVG)'}</span>
          </button>
        </div>

        {/* Shared Bounds Selector */}
        <div className="section-card">
          <div className="chip-row">
            <button type="button" className="chip" onClick={applyViewport}>
              <Sparkles size={11} />
              {zh ? '当前屏幕范围' : 'Current Viewport'}
            </button>
            {[512, 1024, 2048, 4096].map((r) => (
              <button key={r} type="button" className="chip" onClick={() => setRadiusAround(r)}>
                ±{r}
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 7 }}>
            <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Min X
              <input
                type="number"
                className="field-input mono"
                style={{ marginTop: 3 }}
                value={minX}
                onChange={(e) => setMinX(Number(e.target.value) || 0)}
              />
            </label>
            <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Max X
              <input
                type="number"
                className="field-input mono"
                style={{ marginTop: 3 }}
                value={maxX}
                onChange={(e) => setMaxX(Number(e.target.value) || 0)}
              />
            </label>
            <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Min Z
              <input
                type="number"
                className="field-input mono"
                style={{ marginTop: 3 }}
                value={minZ}
                onChange={(e) => setMinZ(Number(e.target.value) || 0)}
              />
            </label>
            <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              Max Z
              <input
                type="number"
                className="field-input mono"
                style={{ marginTop: 3 }}
                value={maxZ}
                onChange={(e) => setMaxZ(Number(e.target.value) || 0)}
              />
            </label>
            <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              {zh ? '采样步长' : 'Step'}
              <select
                className="field-input mono"
                style={{ marginTop: 3 }}
                value={step}
                onChange={(e) => setStep(Number(e.target.value) as 4 | 8 | 16 | 32 | 64)}
              >
                <option value={4} style={{ background: '#0f172a' }}>4 m ({zh ? '超精' : 'Ultra'})</option>
                <option value={8} style={{ background: '#0f172a' }}>8 m ({zh ? '精细' : 'Fine'})</option>
                <option value={16} style={{ background: '#0f172a' }}>16 m ({zh ? '区块' : 'Chunk'})</option>
                <option value={32} style={{ background: '#0f172a' }}>32 m ({zh ? '快速' : 'Fast'})</option>
                <option value={64} style={{ background: '#0f172a' }}>64 m ({zh ? '大范围' : 'Wide'})</option>
              </select>
            </label>
          </div>
        </div>

        {/* Tab 1: Data & Stats */}
        {tab === 'data' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={includeGrid}
                  onChange={(e) => setIncludeGrid(e.target.checked)}
                />
                <span>{zh ? 'JSON 包含二维群系索引矩阵 (≤512×512)' : 'Include 2D biome grid in JSON'}</span>
              </label>
              <button
                type="button"
                className="btn-primary"
                style={{ height: 32, padding: '0 14px' }}
                disabled={loading}
                onClick={runAnalysis}
              >
                <RefreshCw size={13} className={loading ? 'spin-once' : ''} />
                <span>{loading ? (zh ? '高速计算中...' : 'Analyzing...') : zh ? '重新扫描分析' : 'Analyze Area'}</span>
              </button>
            </div>

            {report && (
              <div
                className="custom-scroll"
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  paddingRight: 4,
                }}
              >
                {report.biomeStats.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      <span>
                        {zh
                          ? `群系分布（共 ${report.biomeStats.length} 种，采样 ${report.totalSamples.toLocaleString()} 点）`
                          : `Biomes (${report.biomeStats.length} types, ${report.totalSamples.toLocaleString()} samples)`}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {zh ? '点击群系直接飞向坐标' : 'Click any biome to jump'}
                      </span>
                    </div>
                    <div
                      style={{
                        height: 12,
                        borderRadius: 99,
                        overflow: 'hidden',
                        display: 'flex',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      {report.biomeStats.map((b) => (
                        <div
                          key={b.id}
                          title={`${getBiomeLabel(b.id, lang)} ${b.percent.toFixed(1)}%`}
                          style={{
                            width: `${Math.max(0.4, b.percent)}%`,
                            background: getBiomeColor(b.id, b.colorRgb),
                          }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="section-card" style={{ maxHeight: 230, overflow: 'hidden' }}>
                    <div className="section-head">
                      <span>{zh ? '群系占比明细' : 'Biome Breakdown'}</span>
                      <span className="mono">{report.biomeStats.length}</span>
                    </div>
                    <div className="custom-scroll" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {report.biomeStats.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          className="context-item"
                          style={{ padding: '5px 7px', justifyContent: 'space-between' }}
                          onClick={() => {
                            onFlyTo(b.sampleX, b.sampleZ);
                            onClose();
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                            <span className="swatch" style={{ background: getBiomeColor(b.id, b.colorRgb) }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {getBiomeLabel(b.id, lang)}
                            </span>
                          </span>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--accent)', flexShrink: 0 }}>
                            {b.percent.toFixed(1)}%
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="section-card" style={{ maxHeight: 230, overflow: 'hidden' }}>
                    <div className="section-head">
                      <span>{zh ? '范围内建筑结构' : 'Structures in Region'}</span>
                      <span className="mono">{report.structures.length}</span>
                    </div>
                    <div className="custom-scroll" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {report.structures.length === 0 ? (
                        <div style={{ padding: 14, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                          {zh ? '当前范围内无匹配结构' : 'No structures found in range'}
                        </div>
                      ) : (
                        report.structures.slice(0, 120).map((s) => (
                          <div
                            key={s.key}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '5px 7px',
                              borderRadius: 7,
                              background: 'rgba(9, 14, 21, 0.55)',
                              gap: 6,
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onFlyTo(s.x, s.z);
                                onClose();
                              }}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--text-primary)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 7,
                                cursor: 'pointer',
                                minWidth: 0,
                                flex: 1,
                                textAlign: 'left',
                              }}
                            >
                              <img src={getStructureIconDataUrl(s.type, s.variant)} alt="" width={16} height={16} />
                              <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {getStructureLabel(s.type, lang, s.variant)}
                              </span>
                              <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                                ({s.x}, {s.z})
                              </span>
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 24, height: 24 }}
                              title="/tp"
                              onClick={() => onCopyTp(s.x, s.y, s.z)}
                            >
                              <MapPin size={12} color="var(--accent)" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
              <button type="button" className="btn-ghost" disabled={!report} onClick={copyMarkdown}>
                <Copy size={13} />
                <span>{zh ? '复制 Markdown' : 'Copy Markdown'}</span>
              </button>
              <button type="button" className="btn-ghost" disabled={!report} onClick={downloadJson}>
                <FileJson size={13} />
                <span>{zh ? '导出 JSON' : 'Export JSON'}</span>
              </button>
              <button type="button" className="btn-primary" style={{ height: 32 }} disabled={exportingCsv || !world} onClick={downloadCsv}>
                <FileSpreadsheet size={14} />
                <span>{exportingCsv ? '...' : zh ? '导出 CSV 表格' : 'Export CSV'}</span>
              </button>
            </div>
          </>
        )}

        {/* Tab 2: Uncompressed Proportional HD PNG & Vector SVG Export */}
        {tab === 'image' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="section-card">
              <div className="section-head">
                <span>{zh ? '输出比例与无损清晰度 (按框选范围严格等比输出)' : 'Proportional Uncompressed Scale'}</span>
                <span className="mono" style={{ color: outPxW > 8192 || outPxH > 8192 ? 'var(--rose)' : 'var(--accent)' }}>
                  {outPxW} × {outPxH} px
                </span>
              </div>
              <div className="chip-row">
                {([
                  { lod: 0 as ExportLod, zh: '1:1 超清原画 (1px = 1方块)', en: '1:1 Native (1px=1blk)' },
                  { lod: 1 as ExportLod, zh: '1:2 高清 (1px = 2方块)', en: '1:2 HD (1px=2blk)' },
                  { lod: 2 as ExportLod, zh: '1:4 标准 (1px = 4方块)', en: '1:4 Standard (1px=4blk)' },
                  { lod: 3 as ExportLod, zh: '1:8 大视野 (1px = 8方块)', en: '1:8 Wide (1px=8blk)' },
                ]).map((item) => (
                  <button
                    key={item.lod}
                    type="button"
                    className={`chip ${imgLod === item.lod ? 'active' : ''}`}
                    onClick={() => setImgLod(item.lod)}
                  >
                    {zh ? item.zh : item.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="section-card">
              <div className="section-head">
                <span>{zh ? '选择导出底图图层' : 'Export Base Layer'}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {hasHeight && (
                  <button
                    type="button"
                    className={`mode-card ${imgLayer === 'biome.relief' ? 'active' : ''}`}
                    onClick={() => setImgLayer('biome.relief')}
                  >
                    <div className="mode-card-title">{zh ? '立体浮雕群系' : 'Shaded Relief'}</div>
                    <div className="mode-card-sub">{zh ? '无缝全分辨率地形阴影' : 'Seamless HD Hillshade'}</div>
                  </button>
                )}
                <button
                  type="button"
                  className={`mode-card ${imgLayer === 'biome.block' ? 'active' : ''}`}
                  onClick={() => setImgLayer('biome.block')}
                >
                  <div className="mode-card-title">{zh ? '纯净平涂群系' : 'Flat Exact Biomes'}</div>
                  <div className="mode-card-sub">{zh ? '逐方块无压缩色块' : 'Lossless crisp palette'}</div>
                </button>
                {hasHeight && (
                  <button
                    type="button"
                    className={`mode-card ${imgLayer === 'height.estimate' ? 'active' : ''}`}
                    onClick={() => setImgLayer('height.estimate')}
                  >
                    <div className="mode-card-title">{zh ? '地形高程图' : 'Elevation Map'}</div>
                    <div className="mode-card-sub">{zh ? '海拔梯度与等高线' : 'Hypsometric relief'}</div>
                  </button>
                )}
              </div>

              <div className="chip-row" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className={`chip ${imgStructures ? 'active' : ''}`}
                  onClick={() => setImgStructures((v) => !v)}
                >
                  <span>{zh ? '✓ 包含建筑结构与变体图标' : 'Include Structures & Icons'}</span>
                </button>
                <button
                  type="button"
                  className={`chip ${imgMarkers ? 'active' : ''}`}
                  onClick={() => setImgMarkers((v) => !v)}
                >
                  <span>{zh ? '✓ 包含出生点与自定义标点' : 'Include Spawn & Waypoints'}</span>
                </button>
                <button
                  type="button"
                  className={`chip ${imgLegend ? 'active' : ''}`}
                  onClick={() => setImgLegend((v) => !v)}
                >
                  <span>{zh ? '✓ 包含坐标网格与制图底栏' : 'Include Grid & Legend'}</span>
                </button>
                {hasHeight && imgLayer !== 'biome.block' && (
                  <button
                    type="button"
                    className={`chip ${imgContours ? 'active' : ''}`}
                    onClick={() => setImgContours((v) => !v)}
                  >
                    <span>{zh ? '✓ 叠加等高线' : 'Include Contours'}</span>
                  </button>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div className="mono" style={{ fontSize: 11.5, color: imgProgress ? 'var(--accent)' : 'var(--text-muted)' }}>
                {imgProgress ||
                  (zh
                    ? `直接拼接原分辨率 CBT1 瓦片，无损输出 ${outPxW}×${outPxH} px（最高支持 8192×8192）`
                    : `Stitches exact native CBT1 tiles losslessly at ${outPxW}×${outPxH} px (up to 8192×8192)`)}
              </div>
              <div style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ height: 36, padding: '0 16px' }}
                  disabled={exportingImg !== null || !world}
                  onClick={() => handleExportMapImage('svg')}
                >
                  <FileCode2 size={15} color="var(--sky)" />
                  <span>{exportingImg === 'svg' ? (zh ? '生成中...' : 'Exporting...') : zh ? '导出无损矢量 (.SVG)' : 'Vector (.SVG)'}</span>
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ height: 36, padding: '0 18px' }}
                  disabled={exportingImg !== null || !world}
                  onClick={() => handleExportMapImage('png')}
                >
                  <ImageIcon size={15} />
                  <span>{exportingImg === 'png' ? (zh ? '无损拼接中...' : 'Stitching...') : zh ? '导出无损高清 (.PNG)' : 'Lossless HD (.PNG)'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
