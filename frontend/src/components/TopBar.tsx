import { useState, useEffect, useRef, useMemo } from 'react';
import {
  Compass,
  Dices,
  Copy,
  Star,
  Globe2,
  Flame,
  Sparkles,
  Cpu,
  Languages,
  History,
  Settings,
  ChevronDown,
  Search,
} from 'lucide-react';
import type { Dim, Lang, MetaResponse, ProfileSummary } from '../types/api';
import { parseSeedInput } from '../lib/seed';

export interface SavedSeed {
  seed: string;
  label: string;
  profileId: string;
  savedAt: number;
}

interface TopBarProps {
  lang: Lang;
  onToggleLang: () => void;
  meta: MetaResponse | null;
  connected: boolean;
  profiles: ProfileSummary[];
  profileId: string;
  onSelectProfile: (id: string) => void;
  dimension: Dim;
  availableDimensions: Dim[];
  onSelectDimension: (dim: Dim) => void;
  seed: string;
  onApplySeed: (seed: string) => void;
  onRandomSeed: () => void;
  onCopySeed: () => void;
  bookmarks: SavedSeed[];
  onToggleBookmark: () => void;
  isBookmarked: boolean;
  onOpenEngineModal: () => void;
  onOpenSettingsModal: () => void;
  importedSeedsCount?: number;
}

function versionTag(javaVersion: string, lang: Lang): string | null {
  const zh = lang === 'zh';
  if (javaVersion.startsWith('26.')) return zh ? '2026 新版' : '2026 Drop';
  if (javaVersion === '1.21.4') return zh ? '苍白花园' : 'Pale Garden';
  if (javaVersion === '1.21.1') return zh ? '基线验证' : 'Baseline';
  if (javaVersion === '1.20.1') return zh ? '模组热门' : 'Modding';
  if (javaVersion === '1.16.1') return zh ? '速通经典' : 'Speedrun';
  if (javaVersion === '1.12.2') return zh ? '模组神版' : 'Classic Mod';
  if (javaVersion === '1.7.10') return zh ? '远古模组' : 'Legacy Mod';
  if (javaVersion.toLowerCase().startsWith('b') || javaVersion.toLowerCase().startsWith('beta')) {
    return zh ? '怀旧 Beta' : 'Beta Era';
  }
  return null;
}

function classifyEra(javaVersion: string): 'latest' | 'modern' | 'transition' | 'legacy' {
  const v = javaVersion.toLowerCase();
  if (v.startsWith('26.') || v.startsWith('1.21')) return 'latest';
  if (v.startsWith('1.20') || v.startsWith('1.19') || v.startsWith('1.18')) return 'modern';
  if (
    v.startsWith('1.17') ||
    v.startsWith('1.16') ||
    v.startsWith('1.15') ||
    v.startsWith('1.14') ||
    v.startsWith('1.13')
  ) {
    return 'transition';
  }
  return 'legacy';
}

function versionSortKey(javaVersion: string): number {
  const v = javaVersion.toLowerCase();
  if (v.startsWith('b') || v.startsWith('beta')) {
    const m = v.match(/(\d+)\.(\d+)/);
    return m ? Number(m[1]) * 10 + Number(m[2]) : 0;
  }
  const nums = v.split(/[^0-9]+/).filter(Boolean).map(Number);
  const major = nums[0] ?? 0;
  const minor = nums[1] ?? 0;
  const patch = nums[2] ?? 0;
  // Year-based versions (26.x) sort above 1.x
  if (major >= 20) return 10_000_000 + major * 10_000 + minor * 100 + patch;
  return major * 100_000 + minor * 1_000 + patch;
}

export function TopBar({
  lang,
  onToggleLang,
  meta,
  connected,
  profiles,
  profileId,
  onSelectProfile,
  dimension,
  availableDimensions,
  onSelectDimension,
  seed,
  onApplySeed,
  onRandomSeed,
  onCopySeed,
  bookmarks,
  onToggleBookmark,
  isBookmarked,
  onOpenEngineModal,
  onOpenSettingsModal,
  importedSeedsCount = 0,
}: TopBarProps) {
  const zh = lang === 'zh';
  const [draft, setDraft] = useState(seed);
  const [spinning, setSpinning] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [versionQuery, setVersionQuery] = useState('');
  const [presetFilter, setPresetFilter] = useState<'normal' | 'large'>('normal');

  const popRef = useRef<HTMLDivElement>(null);
  const verRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft(seed);
  }, [seed]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setShowBookmarks(false);
      }
      if (verRef.current && !verRef.current.contains(e.target as Node)) {
        setShowVersions(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.profileId === profileId) ?? null,
    [profiles, profileId]
  );

  const hasLargeBiomes = useMemo(
    () => profiles.some((p) => p.presetId.includes('large')),
    [profiles]
  );

  useEffect(() => {
    if (activeProfile) {
      setPresetFilter(activeProfile.presetId.includes('large') ? 'large' : 'normal');
    }
  }, [activeProfile]);

  const groupedProfiles = useMemo(() => {
    const q = versionQuery.trim().toLowerCase();
    const filtered = profiles
      .filter((p) => {
        const isLarge = p.presetId.includes('large');
        if (hasLargeBiomes && !q) {
          if (presetFilter === 'large' && !isLarge) return false;
          if (presetFilter === 'normal' && isLarge) return false;
        }
        if (!q) return true;
        return (
          p.javaVersion.toLowerCase().includes(q) ||
          p.profileId.toLowerCase().includes(q) ||
          (versionTag(p.javaVersion, lang) || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => versionSortKey(b.javaVersion) - versionSortKey(a.javaVersion));

    const groups: { key: string; title: string; items: ProfileSummary[] }[] = [
      { key: 'latest', title: zh ? '最新正式版 (26.x / 1.21.x)' : 'Latest Releases (26.x / 1.21.x)', items: [] },
      { key: 'modern', title: zh ? '现代噪声时代 (1.18 – 1.20)' : 'Modern Noise Era (1.18–1.20)', items: [] },
      { key: 'transition', title: zh ? '经典过渡时代 (1.13 – 1.17)' : 'Classic Transition (1.13–1.17)', items: [] },
      { key: 'legacy', title: zh ? '怀旧黄金时代 (Beta – 1.12)' : 'Legacy Golden Era (Beta–1.12)', items: [] },
    ];
    for (const p of filtered) {
      const era = classifyEra(p.javaVersion);
      groups.find((g) => g.key === era)?.items.push(p);
    }
    return groups.filter((g) => g.items.length > 0);
  }, [profiles, versionQuery, presetFilter, hasLargeBiomes, lang, zh]);

  const parsed = parseSeedInput(draft);

  const commitDraft = () => {
    if (parsed.valid) {
      onApplySeed(parsed.seed);
      setDraft(parsed.seed);
    }
  };

  const handleRandom = () => {
    setSpinning(true);
    onRandomSeed();
    setTimeout(() => setSpinning(false), 440);
  };

  const dimLabel = (d: Dim) => {
    if (d === 'minecraft:overworld') return zh ? '主世界' : 'Overworld';
    if (d === 'minecraft:the_nether') return zh ? '下界' : 'Nether';
    if (d === 'minecraft:the_end') return zh ? '末地' : 'End';
    return d.replace(/^minecraft:/, '');
  };

  return (
    <header className="topbar glass">
      <div className="brand">
        <div className="brand-mark">
          <Compass size={17} />
        </div>
        <div>
          <div className="brand-title">Cubiomes Studio</div>
          <div className="brand-sub">{zh ? '次世代种子制图仪' : 'Next-Gen Seed Atlas'}</div>
        </div>
      </div>

      {/* Grouped Version & World Preset Picker */}
      <div style={{ position: 'relative', flexShrink: 0 }} ref={verRef}>
        <button
          type="button"
          className="select-pill"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            padding: '0 11px',
            minWidth: 162,
            justifyContent: 'space-between',
          }}
          onClick={() => setShowVersions((v) => !v)}
          title={zh ? `共支持 ${profiles.length} 个版本与预设` : `${profiles.length} version profiles available`}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>Java {activeProfile?.javaVersion || '—'}</span>
            {activeProfile?.presetId.includes('large') && (
              <span
                style={{
                  fontSize: 9.5,
                  padding: '1px 5px',
                  borderRadius: 5,
                  background: 'rgba(251, 191, 36, 0.2)',
                  color: '#fbbf24',
                  fontWeight: 700,
                }}
              >
                {zh ? '大型' : 'LB'}
              </span>
            )}
            {activeProfile && !activeProfile.presetId.includes('large') && versionTag(activeProfile.javaVersion, lang) && (
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                · {versionTag(activeProfile.javaVersion, lang)}
              </span>
            )}
          </span>
          <ChevronDown size={13} style={{ opacity: 0.7 }} />
        </button>

        {showVersions && (
          <div
            className="glass-strong"
            style={{
              position: 'absolute',
              top: 42,
              left: 0,
              width: 320,
              maxHeight: 450,
              borderRadius: 15,
              padding: 10,
              zIndex: 55,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              animation: 'popIn 0.2s var(--ease-spring) both',
            }}
          >
            {hasLargeBiomes && (
              <div className="dim-switcher" style={{ width: '100%' }}>
                <button
                  type="button"
                  className={`dim-btn ${presetFilter === 'normal' ? 'active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setPresetFilter('normal')}
                >
                  {zh ? '默认世界' : 'Default'}
                </button>
                <button
                  type="button"
                  className={`dim-btn ${presetFilter === 'large' ? 'active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => setPresetFilter('large')}
                >
                  {zh ? '大型生物群系' : 'Large Biomes'}
                </button>
              </div>
            )}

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
                value={versionQuery}
                onChange={(e) => setVersionQuery(e.target.value)}
                placeholder={zh ? '搜索版本 (26.x / 1.21 / 1.16.1 / 1.12.2 / Beta)...' : 'Search version (26.x, 1.16.1, 1.12.2)...'}
              />
            </div>

            <div
              className="custom-scroll"
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                paddingRight: 2,
              }}
            >
              {groupedProfiles.map((grp) => (
                <div key={grp.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: 'var(--text-muted)',
                      padding: '0 4px',
                      textTransform: 'uppercase',
                      letterSpacing: '0.03em',
                    }}
                  >
                    {grp.title}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                    {grp.items.map((p) => {
                      const active = p.profileId === profileId;
                      const tag = versionTag(p.javaVersion, lang);
                      const isLarge = p.presetId.includes('large');
                      return (
                        <button
                          key={p.profileId}
                          type="button"
                          className={`mode-card ${active ? 'active' : ''}`}
                          style={{ padding: '6px 8px' }}
                          onClick={() => {
                            onSelectProfile(p.profileId);
                            setShowVersions(false);
                          }}
                        >
                          <div className="mode-card-title" style={{ justifyContent: 'space-between', fontSize: 12 }}>
                            <span className="mono">{p.javaVersion}</span>
                            {isLarge && (
                              <span style={{ fontSize: 9.5, color: '#fbbf24' }}>{zh ? '大型' : 'LB'}</span>
                            )}
                          </div>
                          {tag && (
                            <div className="mode-card-sub" style={{ fontSize: 10 }}>
                              {tag}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Dimension Switcher */}
      <div className="dim-switcher" role="tablist">
        {availableDimensions.map((d) => (
          <button
            key={d}
            type="button"
            className={`dim-btn ${dimension === d ? 'active' : ''}`}
            onClick={() => onSelectDimension(d)}
          >
            {d === 'minecraft:overworld' && <Globe2 size={13} />}
            {d === 'minecraft:the_nether' && <Flame size={13} />}
            {d === 'minecraft:the_end' && <Sparkles size={13} />}
            <span>{dimLabel(d)}</span>
          </button>
        ))}
      </div>

      {/* Seed Input */}
      <div className="seed-box" style={{ position: 'relative' }} ref={popRef}>
        <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>
          {zh ? '种子' : 'SEED'}
        </span>
        <input
          className="seed-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitDraft();
          }}
          onBlur={() => {
            if (draft.trim() && draft.trim() !== seed && parsed.valid && !parsed.wasTextHash) {
              commitDraft();
            }
          }}
          placeholder={zh ? '输入 64 位整数或任意文本...' : '64-bit integer or text seed...'}
          spellCheck={false}
        />
        {parsed.wasTextHash && (
          <span className="seed-hash-badge mono" title="Java String.hashCode()">
            → {parsed.seed}
          </span>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={handleRandom}
          title={zh ? '随机种子 (R)' : 'Random Seed (R)'}
        >
          <Dices size={15} className={spinning ? 'spin-once' : ''} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={onCopySeed}
          title={zh ? '复制种子' : 'Copy Seed'}
        >
          <Copy size={14} />
        </button>
        <button
          type="button"
          className={`icon-btn ${isBookmarked ? 'active' : ''}`}
          onClick={onToggleBookmark}
          title={zh ? '收藏当前种子' : 'Bookmark Seed'}
        >
          <Star size={14} fill={isBookmarked ? 'currentColor' : 'none'} />
        </button>
        <button
          type="button"
          className={`icon-btn ${showBookmarks ? 'active' : ''}`}
          onClick={() => setShowBookmarks((v) => !v)}
          title={zh ? '收藏夹' : 'Saved Seeds'}
        >
          <History size={14} />
        </button>

        {showBookmarks && (
          <div
            className="glass-strong"
            style={{
              position: 'absolute',
              top: 42,
              right: 0,
              width: 280,
              borderRadius: 13,
              padding: 8,
              zIndex: 50,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              animation: 'popIn 0.2s var(--ease-spring) both',
            }}
          >
            <div className="section-head" style={{ padding: '4px 6px' }}>
              <span>{zh ? '收藏的种子' : 'Bookmarked Seeds'}</span>
              <span className="mono">{bookmarks.length}</span>
            </div>
            {bookmarks.length === 0 ? (
              <div style={{ padding: '14px 8px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
                {zh ? '暂无收藏，点击星标即可保存' : 'No saved seeds yet'}
              </div>
            ) : (
              bookmarks.slice(0, 10).map((b) => (
                <button
                  key={b.seed}
                  type="button"
                  className="context-item"
                  onClick={() => {
                    onApplySeed(b.seed);
                    setShowBookmarks(false);
                  }}
                >
                  <Star size={12} color="#fbbf24" fill="#fbbf24" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="mono" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {b.seed}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{b.label}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          className="status-pill"
          onClick={onOpenEngineModal}
          title={zh ? '查看引擎硬件加速状态与快捷键' : 'Engine Status & Shortcuts'}
        >
          <span className={`live-dot ${connected ? '' : 'offline'}`} />
          <Cpu size={13} />
          <span className="mono">
            {connected && meta
              ? `${meta.simdSelected.toUpperCase()} · ${meta.logicalCpus}T`
              : zh
              ? '未连接'
              : 'Offline'}
          </span>
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettingsModal}
          title={zh ? '偏好设置、主题、帧率与数据导入导出' : 'Settings, Themes, FPS & Data Import/Export'}
          style={{ width: 34, position: 'relative' }}
        >
          <Settings size={15} />
          {importedSeedsCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: 4,
                right: 4,
                width: 6,
                height: 6,
                borderRadius: 99,
                background: 'var(--accent)',
              }}
            />
          )}
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onToggleLang}
          title={zh ? 'Switch to English' : '切换为中文'}
          style={{ width: 34 }}
        >
          <Languages size={15} />
        </button>
      </div>
    </header>
  );
}
