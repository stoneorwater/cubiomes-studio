import { X, Cpu, ShieldCheck, Layers, Keyboard } from 'lucide-react';
import type { Lang, MetaResponse, ProfileDetail } from '../types/api';

interface EngineModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  meta: MetaResponse | null;
  profile: ProfileDetail | null;
  rendererKind: 'webgl2' | 'canvas2d';
  cacheStats: { count: number; bytes: number; inflight: number };
}

export function EngineModal({
  open,
  onClose,
  lang,
  meta,
  profile,
  rendererKind,
  cacheStats,
}: EngineModalProps) {
  if (!open) return null;

  const zh = lang === 'zh';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card glass-strong" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <Cpu size={18} color="var(--accent)" />
            <h3 style={{ fontSize: 15, fontWeight: 700 }}>
              {zh ? '引擎与硬件加速状态' : 'Engine & Hardware Status'}
            </h3>
          </div>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="section-card">
          <div className="section-head">
            <span>{zh ? '计算内核' : 'Compute Core'}</span>
            <span className="mono" style={{ color: 'var(--accent)' }}>
              {meta?.simdSelected?.toUpperCase() || '—'}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 }}>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{zh ? '引擎构建' : 'Engine Build'}</div>
              <div className="mono">{meta?.engineBuild || '—'}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{zh ? '逻辑线程数' : 'Logical CPUs'}</div>
              <div className="mono">{meta?.logicalCpus ?? '—'}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{zh ? '检测到的 SIMD' : 'Detected SIMD'}</div>
              <div className="mono">{meta?.simdDetected?.join(', ') || '—'}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{zh ? '前端渲染器' : 'Map Renderer'}</div>
              <div className="mono">{rendererKind.toUpperCase()}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{zh ? '上游参考 SHA' : 'Upstream SHA'}</div>
              <div className="mono">{meta?.upstreamSha?.slice(0, 12) || '—'}</div>
            </div>
            <div>
              <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{zh ? '前端瓦片缓存' : 'Tile Cache'}</div>
              <div className="mono">
                {cacheStats.count} tiles ({(cacheStats.bytes / (1024 * 1024)).toFixed(1)} MiB)
              </div>
            </div>
          </div>
        </div>

        {profile && (
          <div className="section-card">
            <div className="section-head">
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={13} color="var(--accent)" />
                {zh ? '当前版本规则摘要' : 'Active Profile Verification'}
              </span>
              <span className="mono">Java {profile.javaVersion}</span>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div>
                {zh ? '规则哈希：' : 'Rules Hash: '}
                <span className="mono" style={{ color: 'var(--text-primary)' }}>
                  {profile.rulesHash.slice(0, 20)}
                </span>
              </div>
              <div>
                {zh ? '群系注册表数量：' : 'Registered Biomes: '}
                <span className="mono" style={{ color: 'var(--text-primary)' }}>
                  {profile.biomes.length}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="section-card">
          <div className="section-head">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Keyboard size={13} />
              {zh ? '快捷键' : 'Keyboard Shortcuts'}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
            <div><span className="mono" style={{ color: 'var(--text-primary)' }}>R</span> — {zh ? '随机新种子' : 'Random Seed'}</div>
            <div><span className="mono" style={{ color: 'var(--text-primary)' }}>Space</span> — {zh ? '回到出生点' : 'Fly to Spawn'}</div>
            <div><span className="mono" style={{ color: 'var(--text-primary)' }}>G</span> — {zh ? '开关区块网格' : 'Toggle Grid'}</div>
            <div><span className="mono" style={{ color: 'var(--text-primary)' }}>M</span> — {zh ? '多路径点测距' : 'Route Measure'}</div>
            <div><span className="mono" style={{ color: 'var(--text-primary)' }}>A</span> — {zh ? '多边形面积测量' : 'Polygon Area'}</div>
            <div><span className="mono" style={{ color: 'var(--text-primary)' }}>E</span> — {zh ? '区域群系/结构导出' : 'Region Export'}</div>
            <div><span className="mono" style={{ color: 'var(--text-primary)' }}>H</span> — {zh ? '开关立体地形阴影' : 'Toggle Relief'}</div>
            <div><span className="mono" style={{ color: 'var(--text-primary)' }}>[ / ]</span> — {zh ? '快速调整 Y 切片' : 'Adjust Y Slice'}</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Layers size={12} />
            CBT1 Binary Tiles · Zero-refetch GPU Palette & Relief
          </span>
          <button type="button" className="btn-ghost" onClick={onClose}>
            {zh ? '关闭' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
