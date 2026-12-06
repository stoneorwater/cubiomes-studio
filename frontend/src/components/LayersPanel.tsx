import { useMemo, useState } from 'react';
import {
  Mountain,
  Map as MapIcon,
  Thermometer,
  Droplets,
  Waves,
  Sparkles,
  Search,
  Grid,
  Compass,
  Sliders,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import type { BiomeEntry, Dim, DimensionSpec, Lang, Stage } from '../types/api';
import { getBiomeColor, getBiomeLabel, isBiomeVariant } from '../data/biomes';
import { getStructureLabel, getStructureMeta } from '../data/structures';
import { getStructureIconDataUrl } from '../renderer/IconAtlas';
import type { MapMode } from '../renderer/MapEngine';

interface LayersPanelProps {
  lang: Lang;
  dimension: Dim;
  dimSpec: DimensionSpec | null;
  biomes: BiomeEntry[];
  mode: MapMode;
  onModeChange: (mode: MapMode) => void;
  y: number;
  onYChange: (y: number) => void;
  contours: boolean;
  onContoursChange: (v: boolean) => void;
  hillshadeStrength: number;
  onHillshadeChange: (v: number) => void;
  showGrid: boolean;
  onShowGridChange: (v: boolean) => void;
  showSlime: boolean;
  onShowSlimeChange: (v: boolean) => void;
  showSpawn: boolean;
  onShowSpawnChange: (v: boolean) => void;
  enabledStructures: Set<string>;
  onToggleStructure: (id: string) => void;
  onSetAllStructures: (ids: string[]) => void;
  structureStage: Stage;
  onStructureStageChange: (stage: Stage) => void;
  highlightedBiomes: Set<number>;
  onToggleHighlightBiome: (idx: number) => void;
  onClearHighlights: () => void;
  hideVariantBiomes: boolean;
  onToggleHideVariantBiomes: () => void;
}

export function LayersPanel({
  lang,
  dimension,
  dimSpec,
  biomes,
  mode,
  onModeChange,
  y,
  onYChange,
  contours,
  onContoursChange,
  hillshadeStrength,
  onHillshadeChange,
  showGrid,
  onShowGridChange,
  showSlime,
  onShowSlimeChange,
  showSpawn,
  onShowSpawnChange,
  enabledStructures,
  onToggleStructure,
  onSetAllStructures,
  structureStage,
  onStructureStageChange,
  highlightedBiomes,
  onToggleHighlightBiome,
  onClearHighlights,
  hideVariantBiomes,
  onToggleHideVariantBiomes,
}: LayersPanelProps) {
  const zh = lang === 'zh';
  const [biomeQuery, setBiomeQuery] = useState('');

  const layerIds = useMemo(
    () => new Set((dimSpec?.layers ?? []).map((l) => l.id)),
    [dimSpec]
  );

  const hasHeight = layerIds.has('height.estimate');
  const minY = dimSpec?.minY ?? -64;
  const maxY = (dimSpec?.maxYExclusive ?? 320) - 1;

  const yPresets = useMemo(() => {
    if (dimension === 'minecraft:the_nether') {
      return [
        { label: zh ? '熔岩海 32' : 'Lava 32', y: 32 },
        { label: zh ? '中层 64' : 'Mid 64', y: 64 },
        { label: zh ? '顶层 112' : 'Roof 112', y: 112 },
      ];
    }
    if (dimension === 'minecraft:the_end') {
      return [
        { label: zh ? '主岛 64' : 'Island 64', y: 64 },
        { label: zh ? '底层 16' : 'Low 16', y: 16 },
      ];
    }
    if (minY >= 0) {
      // Legacy pre-1.18 Overworld [0, 256)
      return [
        { label: zh ? '底层 16' : 'Low 16', y: 16 },
        { label: zh ? '地表 64' : 'Surface 64', y: 64 },
        { label: zh ? '高山 128' : 'High 128', y: 128 },
      ];
    }
    return [
      { label: zh ? '深暗 -48' : 'Deep -48', y: -48 },
      { label: zh ? '洞穴 0' : 'Cave 0', y: 0 },
      { label: zh ? '地表 64' : 'Surface 64', y: 64 },
      { label: zh ? '山巅 140' : 'Peaks 140', y: 140 },
    ];
  }, [dimension, zh, minY]);

  const filteredBiomes = useMemo(() => {
    const q = biomeQuery.trim().toLowerCase();
    const list = biomes.filter((b) => {
      if (hideVariantBiomes && isBiomeVariant(b.id) && !highlightedBiomes.has(b.index)) {
        return false;
      }
      if (!q) return true;
      const lbl = getBiomeLabel(b.id, lang).toLowerCase();
      return lbl.includes(q) || b.id.toLowerCase().includes(q);
    });
    if (!q) {
      const priority = new Set([
        'minecraft:pale_garden',
        'minecraft:cherry_grove',
        'minecraft:mushroom_fields',
        'minecraft:deep_dark',
        'minecraft:lush_caves',
        'minecraft:jagged_peaks',
        'minecraft:mangrove_swamp',
        'minecraft:badlands',
        'minecraft:ice_spikes',
        'minecraft:plains',
        'minecraft:dark_forest',
        'minecraft:jungle',
      ]);
      return [...list].sort((a, b) => {
        const ah = highlightedBiomes.has(a.index) ? 3 : priority.has(a.id) ? 2 : isBiomeVariant(a.id) ? 0 : 1;
        const bh = highlightedBiomes.has(b.index) ? 3 : priority.has(b.id) ? 2 : isBiomeVariant(b.id) ? 0 : 1;
        if (ah !== bh) return bh - ah;
        return a.index - b.index;
      });
    }
    return list;
  }, [biomes, biomeQuery, lang, highlightedBiomes, hideVariantBiomes]);

  const climateLayers: { id: MapMode; zh: string; en: string }[] = [
    { id: 'climate.temperature', zh: '温度', en: 'Temp' },
    { id: 'climate.humidity', zh: '湿度', en: 'Humid' },
    { id: 'climate.continentalness', zh: '大陆性', en: 'Cont' },
    { id: 'climate.erosion', zh: '侵蚀度', en: 'Erosion' },
    { id: 'climate.weirdness', zh: '奇异度', en: 'Weird' },
    { id: 'climate.depth', zh: '深度', en: 'Depth' },
  ];

  const availableStructures = dimSpec?.structures ?? [];

  return (
    <>
      {/* Map Visualization Mode */}
      <div className="section-card">
        <div className="section-head">
          <span>{zh ? '地图渲染图层' : 'Map Visualization'}</span>
          <span style={{ color: 'var(--accent)', fontSize: 10 }}>GPU SHADER</span>
        </div>

        <div className="mode-grid">
          {hasHeight && (
            <button
              type="button"
              className={`mode-card ${mode === 'biome.relief' ? 'active' : ''}`}
              onClick={() => onModeChange('biome.relief')}
            >
              <div className="mode-card-title">
                <Mountain size={13} color="var(--accent)" />
                <span>{zh ? '立体浮雕群系' : 'Shaded Relief'}</span>
              </div>
              <div className="mode-card-sub">{zh ? '群系 + 实时光照地形' : 'Biomes + Hillshade'}</div>
            </button>
          )}

          <button
            type="button"
            className={`mode-card ${mode === 'biome.block' ? 'active' : ''}`}
            onClick={() => onModeChange('biome.block')}
          >
            <div className="mode-card-title">
              <MapIcon size={13} color="#60a5fa" />
              <span>{zh ? '精准方块群系' : 'Exact Biomes'}</span>
            </div>
            <div className="mode-card-sub">{zh ? '1:1 精确方块采样' : 'Block-level exact'}</div>
          </button>

          {layerIds.has('biome.quart') && (
            <button
              type="button"
              className={`mode-card ${mode === 'biome.quart' ? 'active' : ''}`}
              onClick={() => onModeChange('biome.quart')}
            >
              <div className="mode-card-title">
                <Sparkles size={13} color="#a78bfa" />
                <span>{zh ? '极速 Quart' : 'Fast Quart'}</span>
              </div>
              <div className="mode-card-sub">{zh ? '原生 1:4 气候采样' : 'Native 1:4 sampling'}</div>
            </button>
          )}

          {hasHeight && (
            <button
              type="button"
              className={`mode-card ${mode === 'height.estimate' ? 'active' : ''}`}
              onClick={() => onModeChange('height.estimate')}
            >
              <div className="mode-card-title">
                <Waves size={13} color="#38bdf8" />
                <span>{zh ? '地形高程图' : 'Elevation Map'}</span>
              </div>
              <div className="mode-card-sub">{zh ? '地表高度与等高线' : 'Height & contours'}</div>
            </button>
          )}
        </div>

        {/* Climate Heatmaps */}
        {climateLayers.some((c) => layerIds.has(c.id)) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 2 }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <Thermometer size={11} />
              <span>{zh ? '六维气候噪声热力图' : '6D Multi-Noise Climate Maps'}</span>
            </div>
            <div className="chip-row">
              {climateLayers
                .filter((c) => layerIds.has(c.id))
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`chip ${mode === c.id ? 'active' : ''}`}
                    onClick={() => onModeChange(c.id)}
                  >
                    {zh ? c.zh : c.en}
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Relief & Contour Controls */}
        {(mode === 'biome.relief' || mode === 'height.estimate') && hasHeight && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
              paddingTop: 6,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
              <span style={{ color: 'var(--text-secondary)' }}>
                {zh ? '地形浮雕光照强度' : 'Hillshade Relief'}
              </span>
              <span className="mono" style={{ color: 'var(--accent)' }}>
                {Math.round(hillshadeStrength * 100)}%
              </span>
            </div>
            <input
              type="range"
              className="studio-slider"
              min={0}
              max={1}
              step={0.05}
              value={hillshadeStrength}
              onChange={(e) => onHillshadeChange(parseFloat(e.target.value))}
            />
            <div className="chip-row">
              <button
                type="button"
                className={`chip ${contours ? 'active' : ''}`}
                onClick={() => onContoursChange(!contours)}
              >
                <Droplets size={11} />
                <span>{zh ? '叠加等高线' : 'Contour Lines'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 3D Y-Level Slice Control */}
      <div className="section-card">
        <div className="section-head">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Sliders size={12} />
            {zh ? '3D 高度切片 (Y 轴)' : '3D Elevation Slice (Y)'}
          </span>
          <span
            className="mono"
            style={{
              color: 'var(--accent)',
              background: 'var(--accent-soft)',
              padding: '1px 7px',
              borderRadius: 6,
              fontSize: 12,
            }}
          >
            Y = {y}
          </span>
        </div>
        <input
          type="range"
          className="studio-slider"
          min={minY}
          max={maxY}
          step={4}
          value={y}
          onChange={(e) => onYChange(parseInt(e.target.value, 10))}
        />
        <div className="chip-row">
          {yPresets.map((p) => (
            <button
              key={p.y}
              type="button"
              className={`chip ${y === p.y ? 'active' : ''}`}
              onClick={() => onYChange(p.y)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Biome Highlighter */}
      <div className="section-card">
        <div className="section-head">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Eye size={12} />
            {zh ? `群系聚焦 (${filteredBiomes.length})` : `Biomes (${filteredBiomes.length})`}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className={`chip ${hideVariantBiomes ? 'active' : ''}`}
              style={{ height: 21, padding: '0 7px', fontSize: 10 }}
              onClick={onToggleHideVariantBiomes}
              title={zh ? '切换是否隐藏原版群系变种（向日葵平原、竹林、风蚀恶地等）' : 'Toggle hiding variant sub-biomes'}
            >
              <EyeOff size={10} />
              <span>{hideVariantBiomes ? (zh ? '已藏变种' : 'Variants Off') : zh ? '含变种' : 'Variants On'}</span>
            </button>
            {highlightedBiomes.size > 0 && (
              <button
                type="button"
                onClick={onClearHighlights}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--rose)',
                  fontSize: 11,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                <X size={11} />
                {highlightedBiomes.size}
              </button>
            )}
          </div>
        </div>
        <div style={{ position: 'relative' }}>
          <Search
            size={13}
            style={{
              position: 'absolute',
              left: 9,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            className="field-input"
            style={{ paddingLeft: 28 }}
            value={biomeQuery}
            onChange={(e) => setBiomeQuery(e.target.value)}
            placeholder={zh ? '搜索群系 (如 苍白花园、向日葵、竹林)...' : 'Filter biomes (e.g. pale garden, bamboo)...'}
          />
        </div>
        <div className="chip-row custom-scroll" style={{ maxHeight: 158, overflowY: 'auto', paddingRight: 2 }}>
          {filteredBiomes.map((b) => {
            const active = highlightedBiomes.has(b.index);
            const variant = isBiomeVariant(b.id);
            return (
              <button
                key={b.index}
                type="button"
                className={`chip ${active ? 'active' : ''}`}
                onClick={() => onToggleHighlightBiome(b.index)}
                title={`${b.id}${variant ? (zh ? ' (变种群系)' : ' (variant)') : ''}`}
              >
                <span className="swatch" style={{ background: getBiomeColor(b.id, b.colorRgb) }} />
                <span>{getBiomeLabel(b.id, lang)}</span>
                {variant && (
                  <span style={{ fontSize: 9, opacity: 0.55 }}>
                    {zh ? '变' : 'V'}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Structures Overlay */}
      <div className="section-card">
        <div className="section-head">
          <span>{zh ? '建筑结构叠加' : 'Structures Overlay'}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => onSetAllStructures(availableStructures.map((s) => s.id))}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--accent)',
                fontSize: 11,
                cursor: 'pointer',
              }}
            >
              {zh ? '全选' : 'All'}
            </button>
            <button
              type="button"
              onClick={() => onSetAllStructures([])}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--text-muted)',
                fontSize: 11,
                cursor: 'pointer',
              }}
            >
              {zh ? '清空' : 'None'}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {zh ? '校验级别' : 'Verify Stage'}
          </span>
          <select
            className="select-pill"
            style={{ height: 26, fontSize: 11 }}
            value={structureStage}
            onChange={(e) => onStructureStageChange(e.target.value as Stage)}
          >
            <option value="biomeViable" style={{ background: '#0f172a' }}>
              {zh ? '群系可行 (biomeViable)' : 'Biome Viable'}
            </option>
            <option value="candidate" style={{ background: '#0f172a' }}>
              {zh ? '候选放置 (candidate)' : 'Placement Candidate'}
            </option>
          </select>
        </div>

        <div className="chip-row">
          {availableStructures.map((s) => {
            const meta = getStructureMeta(s.id);
            const active = enabledStructures.has(s.id);
            return (
              <button
                key={s.id}
                type="button"
                className={`chip ${active ? 'active' : ''}`}
                onClick={() => onToggleStructure(s.id)}
                style={
                  active
                    ? {
                        borderColor: meta.color,
                        color: meta.color,
                        background: `${meta.color}1e`,
                      }
                    : undefined
                }
              >
                <img
                  src={getStructureIconDataUrl(s.id)}
                  alt=""
                  width={13}
                  height={13}
                  style={{ flexShrink: 0, opacity: active ? 1 : 0.72 }}
                />
                <span>{getStructureLabel(s.id, lang)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Cartographic Helpers */}
      <div className="section-card">
        <div className="section-head">
          <span>{zh ? '制图辅助线' : 'Map Overlays'}</span>
        </div>
        <div className="chip-row">
          <button
            type="button"
            className={`chip ${showGrid ? 'active' : ''}`}
            onClick={() => onShowGridChange(!showGrid)}
          >
            <Grid size={12} />
            <span>{zh ? '区块/区域网格' : 'Chunk Grid'}</span>
          </button>
          {dimension === 'minecraft:overworld' && (
            <button
              type="button"
              className={`chip ${showSlime ? 'active' : ''}`}
              onClick={() => onShowSlimeChange(!showSlime)}
            >
              <span className="swatch" style={{ background: '#34d399' }} />
              <span>{zh ? '史莱姆区块' : 'Slime Chunks'}</span>
            </button>
          )}
          {dimension === 'minecraft:overworld' && (
            <button
              type="button"
              className={`chip ${showSpawn ? 'active' : ''}`}
              onClick={() => onShowSpawnChange(!showSpawn)}
            >
              <Compass size={12} />
              <span>{zh ? '出生点标记' : 'Spawn Marker'}</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}
