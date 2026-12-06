import { useRef, useState } from 'react';
import {
  X,
  Settings,
  Palette,
  Gauge,
  HardDrive,
  Upload,
  Download,
  ListPlus,
  Trash2,
  Star,
  MapPin,
  EyeOff,
} from 'lucide-react';
import type { Lang } from '../types/api';
import {
  exportWorkspaceSnapshot,
  importWorkspaceSnapshot,
  parseSeedListText,
  THEME_PRESETS,
  type ImportedSeedItem,
  type StudioSettings,
} from '../lib/settings';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  settings: StudioSettings;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
  cacheStats: { count: number; bytes: number; inflight: number };
  onClearCache: () => void;
  importedSeeds: ImportedSeedItem[];
  onSetImportedSeeds: (items: ImportedSeedItem[]) => void;
  onJumpSeed: (seed: string) => void;
  onAddSeedsToBookmarks: (items: ImportedSeedItem[]) => void;
  onReloadWorkspaceFromStorage: () => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

export function SettingsModal({
  open,
  onClose,
  lang,
  settings,
  onUpdateSettings,
  cacheStats,
  onClearCache,
  importedSeeds,
  onSetImportedSeeds,
  onJumpSeed,
  onAddSeedsToBookmarks,
  onReloadWorkspaceFromStorage,
  onToast,
}: SettingsModalProps) {
  const zh = lang === 'zh';
  const [tab, setTab] = useState<'general' | 'backup' | 'seeds'>('general');
  const [seedDraft, setSeedDraft] = useState('');
  const progressFileRef = useRef<HTMLInputElement>(null);
  const seedsFileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const usedMb = cacheStats.bytes / (1024 * 1024);
  const cachePct = Math.min(100, (usedMb / settings.cacheLimitMb) * 100);

  const handleExportProgress = () => {
    const snap = exportWorkspaceSnapshot(settings);
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cubiomes-studio-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('success', zh ? '已导出全部进度、收藏夹、标点与偏好设置' : 'Exported workspace progress backup');
  };

  const handleImportProgressFile = async (file: File) => {
    try {
      const text = await file.text();
      const res = importWorkspaceSnapshot(text);
      onUpdateSettings(res.settings);
      onReloadWorkspaceFromStorage();
      onToast(
        'success',
        zh
          ? `导入成功：${res.bookmarksCount} 条收藏 · ${res.waypointsCount} 个标点 · ${res.importedSeedsCount} 个种子`
          : `Imported ${res.bookmarksCount} bookmarks, ${res.waypointsCount} waypoints, ${res.importedSeedsCount} seeds`
      );
    } catch (err) {
      onToast('error', zh ? '进度备份文件格式无效' : `Invalid backup file: ${(err as Error).message}`);
    }
  };

  const handleParseSeeds = (text: string) => {
    const parsed = parseSeedListText(text);
    if (parsed.length === 0) {
      onToast('error', zh ? '未解析到有效种子' : 'No valid seeds found');
      return;
    }
    const existing = new Set(importedSeeds.map((s) => s.seed));
    const merged = [...parsed.filter((p) => !existing.has(p.seed)), ...importedSeeds];
    onSetImportedSeeds(merged);
    setSeedDraft('');
    onToast(
      'success',
      zh ? `成功导入 ${parsed.length} 个种子（队列共 ${merged.length} 个）` : `Imported ${parsed.length} seeds`
    );
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card glass-strong"
        style={{ width: 'min(620px, calc(100vw - 32px))', maxHeight: '86vh', overflow: 'hidden' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Settings size={18} color="var(--accent)" />
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>
              {zh ? '偏好设置与数据中心' : 'Studio Settings & Data Center'}
            </h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="dock-tabs" style={{ borderRadius: 12, border: '1px solid var(--border-subtle)' }}>
          <button
            type="button"
            className={`dock-tab ${tab === 'general' ? 'active' : ''}`}
            onClick={() => setTab('general')}
          >
            <Palette size={13} />
            <span>{zh ? '外观与性能' : 'Theme & Perf'}</span>
          </button>
          <button
            type="button"
            className={`dock-tab ${tab === 'seeds' ? 'active' : ''}`}
            onClick={() => setTab('seeds')}
          >
            <ListPlus size={13} />
            <span>{zh ? `种子列表 (${importedSeeds.length})` : `Seed List (${importedSeeds.length})`}</span>
          </button>
          <button
            type="button"
            className={`dock-tab ${tab === 'backup' ? 'active' : ''}`}
            onClick={() => setTab('backup')}
          >
            <Download size={13} />
            <span>{zh ? '进度导入/导出' : 'Backup & Restore'}</span>
          </button>
        </div>

        <div className="custom-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tab === 'general' && (
            <>
              {/* Theme Colors */}
              <div className="section-card">
                <div className="section-head">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Palette size={13} color="var(--accent)" />
                    {zh ? '主题颜色风格' : 'Theme Palette'}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {THEME_PRESETS.map((t) => {
                    const active = settings.theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={`mode-card ${active ? 'active' : ''}`}
                        onClick={() => onUpdateSettings({ theme: t.id })}
                      >
                        <div className="mode-card-title">
                          <span
                            className="swatch"
                            style={{ width: 12, height: 12, borderRadius: 99, background: t.swatch }}
                          />
                          <span>{zh ? t.zh : t.en}</span>
                        </div>
                        <div className="mode-card-sub">{t.isLight ? (zh ? '浅色制图模式' : 'Light Mode') : (zh ? '深色玻璃模式' : 'Dark Glass')}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* FPS Cap */}
              <div className="section-card">
                <div className="section-head">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Gauge size={13} color="var(--sky)" />
                    {zh ? '渲染帧率限制 (FPS)' : 'Render Frame Rate Cap'}
                  </span>
                  <span className="mono" style={{ color: 'var(--accent)' }}>
                    {settings.fpsLimit === 0 ? (zh ? '无限制' : 'Unlimited') : `${settings.fpsLimit} FPS`}
                  </span>
                </div>
                <div className="chip-row">
                  {([30, 60, 120, 0] as const).map((fps) => (
                    <button
                      key={fps}
                      type="button"
                      className={`chip ${settings.fpsLimit === fps ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ fpsLimit: fps })}
                    >
                      {fps === 0 ? (zh ? '无限制 (满帧)' : 'Unlimited') : `${fps} FPS`}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {zh ? '限制为 30 或 60 FPS 可在笔记本或后台寻种时显著降低 GPU 功耗。' : 'Capping to 30 or 60 FPS reduces GPU power usage while browsing.'}
                </div>
              </div>

              {/* Memory Cache Limit */}
              <div className="section-card">
                <div className="section-head">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <HardDrive size={13} color="var(--amber)" />
                    {zh ? '前端瓦片内存缓存上限' : 'Tile Memory Cache Limit'}
                  </span>
                  <span className="mono" style={{ color: 'var(--text-primary)' }}>
                    {usedMb.toFixed(1)} MiB / {settings.cacheLimitMb >= 1024 ? `${settings.cacheLimitMb / 1024} GB` : `${settings.cacheLimitMb} MiB`} ({cacheStats.count} tiles)
                  </span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${cachePct}%` }} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div className="chip-row">
                    {([256, 512, 1024, 2048, 4096] as const).map((mb) => (
                      <button
                        key={mb}
                        type="button"
                        className={`chip ${settings.cacheLimitMb === mb ? 'active' : ''}`}
                        onClick={() => onUpdateSettings({ cacheLimitMb: mb })}
                      >
                        {mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`}
                      </button>
                    ))}
                  </div>
                  <button type="button" className="btn-ghost danger" style={{ height: 27, fontSize: 11 }} onClick={onClearCache}>
                    <Trash2 size={12} />
                    {zh ? '清理缓存' : 'Flush'}
                  </button>
                </div>
              </div>

              {/* Biome Variant Visibility */}
              <div className="section-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <EyeOff size={13} color="var(--accent)" />
                      {zh ? '隐藏原版变种群系' : 'Hide Variant Biomes'}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      {zh
                        ? '开启后在群系高亮与寻种下拉菜单中仅显示基础群系，隐藏向日葵平原、竹林、风蚀恶地等变种。'
                        : 'Hide variant sub-biomes like Sunflower Plains, Bamboo Jungle, and Eroded Badlands in lists.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`chip ${settings.hideVariantBiomes ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ hideVariantBiomes: !settings.hideVariantBiomes })}
                  >
                    {settings.hideVariantBiomes ? (zh ? '已隐藏变种' : 'Hidden') : zh ? '显示全部变种' : 'Showing All'}
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'seeds' && (
            <>
              <div className="section-card">
                <div className="section-head">
                  <span>{zh ? '批量导入种子列表' : 'Batch Import Seed List'}</span>
                  <button
                    type="button"
                    className="chip active"
                    onClick={() => seedsFileRef.current?.click()}
                  >
                    <Upload size={11} />
                    <span>{zh ? '从 .txt / .csv / .ndjson 导入' : 'Import File'}</span>
                  </button>
                  <input
                    ref={seedsFileRef}
                    type="file"
                    accept=".txt,.csv,.ndjson,.json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        void f.text().then(handleParseSeeds);
                      }
                      e.target.value = '';
                    }}
                  />
                </div>
                <textarea
                  className="field-input mono custom-scroll"
                  style={{ height: 86, padding: 8, resize: 'vertical', lineHeight: 1.45 }}
                  value={seedDraft}
                  onChange={(e) => setSeedDraft(e.target.value)}
                  placeholder={
                    zh
                      ? '每行粘贴一个种子（支持 64 位整数、文本种子、CSV 或寻种器导出的 NDJSON）...'
                      : 'Paste one seed per line (64-bit int, text seed, CSV, or NDJSON)...'
                  }
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ height: 30 }}
                    disabled={!seedDraft.trim()}
                    onClick={() => handleParseSeeds(seedDraft)}
                  >
                    <ListPlus size={13} />
                    <span>{zh ? '解析并加入列表' : 'Parse & Add Seeds'}</span>
                  </button>
                </div>
              </div>

              <div className="section-card">
                <div className="section-head">
                  <span>{zh ? `已导入种子队列 (${importedSeeds.length})` : `Imported Queue (${importedSeeds.length})`}</span>
                  {importedSeeds.length > 0 && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="chip"
                        onClick={() => onAddSeedsToBookmarks(importedSeeds)}
                      >
                        <Star size={11} />
                        <span>{zh ? '全部收藏' : 'Bookmark All'}</span>
                      </button>
                      <button
                        type="button"
                        className="chip"
                        style={{ color: 'var(--rose)' }}
                        onClick={() => onSetImportedSeeds([])}
                      >
                        <Trash2 size={11} />
                        <span>{zh ? '清空' : 'Clear'}</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="custom-scroll" style={{ maxHeight: 210, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {importedSeeds.length === 0 ? (
                    <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                      {zh ? '尚未导入种子列表，可在上方粘贴或选择文件导入' : 'No imported seeds yet'}
                    </div>
                  ) : (
                    importedSeeds.slice(0, 150).map((item) => (
                      <div
                        key={item.seed}
                        className="result-row"
                        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                        onClick={() => {
                          onJumpSeed(item.seed);
                          onClose();
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="mono" style={{ fontWeight: 700, fontSize: 12 }}>{item.seed}</div>
                          {item.note && <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{item.note}</div>}
                        </div>
                        <span style={{ fontSize: 11, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <MapPin size={11} />
                          {zh ? '打开' : 'Open'}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'backup' && (
            <div className="section-card">
              <div className="section-head">
                <span>{zh ? '完整工作区进度备份与恢复' : 'Full Workspace Backup & Restore'}</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                {zh
                  ? '打包导出所有收藏的种子、所有维度与种子下的自定义图标标点、已导入种子队列，以及主题、帧率与缓存上限偏好设置。重装或换电脑后可一键无损恢复。'
                  : 'Exports all bookmarked seeds, custom icon waypoints across all seeds, imported seed queues, and theme/FPS/cache preferences into a single portable JSON file.'}
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                <button type="button" className="btn-primary" style={{ flex: 1 }} onClick={handleExportProgress}>
                  <Download size={14} />
                  <span>{zh ? '导出进度备份 (.json)' : 'Export Backup (.json)'}</span>
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ flex: 1, height: 36 }}
                  onClick={() => progressFileRef.current?.click()}
                >
                  <Upload size={14} />
                  <span>{zh ? '导入恢复进度 (.json)' : 'Import Backup (.json)'}</span>
                </button>
                <input
                  ref={progressFileRef}
                  type="file"
                  accept=".json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportProgressFile(f);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
