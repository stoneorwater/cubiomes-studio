import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  Plus,
  Trash2,
  Download,
  Sparkles,
  Radar,
  Shuffle,
  CheckCircle2,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import type {
  BiomeEntry,
  Dim,
  FilterExpr,
  Job,
  Lang,
  MetaResponse,
  ProfileDetail,
  SearchResult,
  Stage,
} from '../types/api';
import { getBiomeLabel, isBiomeVariant } from '../data/biomes';
import { getStructureLabel } from '../data/structures';
import { FINDER_PRESETS, presetDesc, presetTitle } from '../data/presets';
import { api } from '../lib/api';
import { formatBigCount, formatRate, parseSeedInput, randomSeedRange } from '../lib/seed';

interface SeedFinderPanelProps {
  lang: Lang;
  meta: MetaResponse | null;
  profile: ProfileDetail | null;
  activeSeed: string;
  hideVariantBiomes: boolean;
  onInspectResult: (result: SearchResult) => void;
  onToast: (kind: 'success' | 'error' | 'info', text: string) => void;
}

type LeafCondition = Extract<
  FilterExpr,
  { op: 'biomeInArea' | 'biomeAt' | 'structureCount' | 'structureCluster' }
>;

export function SeedFinderPanel({
  lang,
  meta,
  profile,
  activeSeed,
  hideVariantBiomes,
  onInspectResult,
  onToast,
}: SeedFinderPanelProps) {
  const zh = lang === 'zh';

  const [combinator, setCombinator] = useState<'all' | 'any'>('all');
  const [conditions, setConditions] = useState<LeafCondition[]>([
    FINDER_PRESETS[0].conditions[0] as LeafCondition,
    FINDER_PRESETS[0].conditions[1] as LeafCondition,
  ]);
  const [firstSeed, setFirstSeed] = useState('1');
  const [lastSeed, setLastSeed] = useState('250000');
  const [workers, setWorkers] = useState<number>(Math.max(2, Math.min(16, (meta?.logicalCpus ?? 8) - 2)));

  const [job, setJob] = useState<Job | null>(null);
  const [recentJobs, setRecentJobs] = useState<Job[]>([]);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [snapshotSeq, setSnapshotSeq] = useState<string>('0');
  const [rateHistory, setRateHistory] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const unsubRef = useRef<(() => void) | null>(null);
  const activeJobIdRef = useRef<string | null>(null);

  const overworldStructures = useMemo(() => {
    const ow = profile?.dimensions.find((d) => d.id === 'minecraft:overworld');
    return ow?.structures ?? [];
  }, [profile]);

  const allBiomes: BiomeEntry[] = useMemo(() => {
    const list = profile?.biomes ?? [];
    return hideVariantBiomes ? list.filter((b) => !isBiomeVariant(b.id)) : list;
  }, [profile, hideVariantBiomes]);

  // Load recent resumable jobs on mount
  const refreshJobList = async () => {
    try {
      const list = await api.listJobs(12);
      setRecentJobs(list.items);
    } catch {
      // ignore if backend offline
    }
  };

  useEffect(() => {
    void refreshJobList();
    return () => {
      unsubRef.current?.();
    };
  }, []);

  const fetchResultsPage = async (jobId: string) => {
    try {
      const page = await api.getJobResults(jobId, 'match', 100);
      setResults(page.items);
      setSnapshotSeq(page.snapshotSeq);
    } catch {
      // ignore
    }
  };

  const attachToJob = (target: Job) => {
    unsubRef.current?.();
    activeJobIdRef.current = target.jobId;
    setJob(target);
    setRateHistory([target.seedsPerSec || 0]);
    void fetchResultsPage(target.jobId);

    const terminal =
      target.state === 'completed' || target.state === 'cancelled' || target.state === 'failed';
    if (terminal) return;

    unsubRef.current = api.subscribeJobEvents(
      target.jobId,
      {
        onJob: (updated) => {
          if (activeJobIdRef.current !== updated.jobId) return;
          setJob(updated);
          setRateHistory((prev) => [...prev.slice(-27), updated.seedsPerSec || 0]);
          if (
            updated.state === 'completed' ||
            updated.state === 'cancelled' ||
            updated.state === 'failed'
          ) {
            void fetchResultsPage(updated.jobId);
            void refreshJobList();
          }
        },
        onResults: () => {
          if (activeJobIdRef.current !== target.jobId) return;
          void fetchResultsPage(target.jobId);
        },
      },
      target.lastEventId
    );
  };

  const applyPreset = (presetIdx: number) => {
    const p = FINDER_PRESETS[presetIdx];
    if (!p) return;
    setCombinator(p.combinator);
    setConditions(
      p.conditions.map((c, i) => ({
        ...(JSON.parse(JSON.stringify(c)) as LeafCondition),
        id: `${p.id}_${i}_${Date.now().toString(36).slice(-3)}`,
      }))
    );
    onToast('info', zh ? `已加载模板：${p.zhName}` : `Loaded preset: ${p.enName}`);
  };

  const addCondition = (op: LeafCondition['op']) => {
    const id = `cond_${Date.now().toString(36).slice(-4)}`;
    if (op === 'biomeInArea') {
      const hasPale = allBiomes.some((b) => b.id === 'minecraft:pale_garden');
      setConditions((prev) => [
        ...prev,
        {
          op: 'biomeInArea',
          id,
          dimension: 'minecraft:overworld',
          center: { kind: 'spawn', method: 'estimate' },
          radius: 512,
          y: 64,
          step: 32,
          space: 'quart',
          oneOf: [hasPale ? 'minecraft:pale_garden' : 'minecraft:cherry_grove'],
        },
      ]);
    } else if (op === 'biomeAt') {
      setConditions((prev) => [
        ...prev,
        {
          op: 'biomeAt',
          id,
          dimension: 'minecraft:overworld',
          at: { x: 0, y: 64, z: 0 },
          space: 'block',
          oneOf: ['minecraft:plains'],
        },
      ]);
    } else if (op === 'structureCount') {
      setConditions((prev) => [
        ...prev,
        {
          op: 'structureCount',
          id,
          dimension: 'minecraft:overworld',
          types: ['minecraft:village'],
          center: { kind: 'spawn', method: 'estimate' },
          radius: 512,
          min: 1,
          stage: 'biomeViable',
        },
      ]);
    } else {
      setConditions((prev) => [
        ...prev,
        {
          op: 'structureCluster',
          id,
          dimension: 'minecraft:overworld',
          type: 'minecraft:swamp_hut',
          center: { kind: 'point', x: 0, z: 0 },
          radius: 2048,
          count: 4,
          maxPairDistance: 256,
          stage: 'biomeViable',
        },
      ]);
    }
  };

  const updateCond = (idx: number, patch: Partial<LeafCondition>) => {
    setConditions((prev) =>
      prev.map((c, i) => (i === idx ? ({ ...c, ...patch } as LeafCondition) : c))
    );
  };

  const removeCond = (idx: number) => {
    setConditions((prev) => prev.filter((_, i) => i !== idx));
  };

  const startSearch = async () => {
    if (!profile) {
      onToast('error', zh ? '引擎尚未连接' : 'Engine not connected');
      return;
    }
    if (conditions.length === 0) {
      onToast('error', zh ? '请至少添加一个筛选条件' : 'Add at least one filter condition');
      return;
    }
    const pFirst = parseSeedInput(firstSeed);
    const pLast = parseSeedInput(lastSeed);
    if (!pFirst.valid || !pLast.valid || BigInt(pFirst.seed) > BigInt(pLast.seed)) {
      onToast('error', zh ? '种子区间无效（起始种子需 ≤ 结束种子）' : 'Invalid seed range');
      return;
    }

    setSubmitting(true);
    try {
      // Automatically pause any previously active running/queued jobs so background tasks never pile up silently
      const runningIds = new Set<string>();
      if (job && (job.state === 'running' || job.state === 'queued')) {
        runningIds.add(job.jobId);
      }
      for (const rj of recentJobs) {
        if (rj.state === 'running' || rj.state === 'queued') {
          runningIds.add(rj.jobId);
        }
      }
      if (runningIds.size > 0) {
        await Promise.all(
          [...runningIds].map((id) => api.jobAction(id, 'pause').catch(() => null))
        );
      }

      const filter: FilterExpr =
        conditions.length === 1
          ? conditions[0]
          : { op: combinator, args: conditions };
      const created = await api.createJob({
        profileId: profile.profileId,
        seedRange: { first: pFirst.seed, last: pLast.seed },
        filter,
        workers,
      });
      setResults([]);
      attachToJob(created);
      void refreshJobList();
      onToast('success', zh ? '多线程寻种任务已启动' : 'Seed search started');
    } catch (err) {
      onToast('error', (err as Error).message || 'Failed to start job');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (action: 'pause' | 'resume' | 'cancel') => {
    if (!job) return;
    try {
      const updated = await api.jobAction(job.jobId, action);
      setJob(updated);
      if (action === 'resume') {
        attachToJob(updated);
      }
      void refreshJobList();
    } catch (err) {
      onToast('error', (err as Error).message || 'Action failed');
    }
  };

  const handleExport = async (format: 'ndjson' | 'csv') => {
    if (!job) return;
    try {
      const blob = await api.exportJobResults(job.jobId, format, 'match', snapshotSeq);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cubiomes-seeds-${job.jobId.slice(0, 8)}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('success', zh ? `已导出 ${format.toUpperCase()} 结果文件` : `Exported ${format.toUpperCase()}`);
    } catch (err) {
      onToast('error', (err as Error).message || 'Export failed');
    }
  };

  const progressPct = useMemo(() => {
    if (!job) return 0;
    try {
      const checked = BigInt(job.checked || '0');
      const total = BigInt(job.total || '1');
      if (total <= 0n) return 0;
      return Math.min(100, Number((checked * 10000n) / total) / 100);
    } catch {
      return 0;
    }
  }, [job]);

  const sparkPath = useMemo(() => {
    if (rateHistory.length < 2) return '';
    const maxV = Math.max(1, ...rateHistory);
    const w = 130;
    const h = 24;
    return rateHistory
      .map((v, i) => {
        const x = (i / (rateHistory.length - 1)) * w;
        const y = h - (v / maxV) * (h - 4) - 2;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [rateHistory]);

  const isRunning = job?.state === 'running' || job?.state === 'queued';
  const isPaused = job?.state === 'paused' || job?.state === 'pausing';
  const peakRate = useMemo(() => Math.max(0, ...rateHistory), [rateHistory]);

  const stateLabel = (st: Job['state']): string => {
    if (!zh) return st.toUpperCase();
    const map: Record<Job['state'], string> = {
      queued: '排队中',
      running: '极速扫描中',
      pausing: '正在暂停',
      paused: '已暂停',
      cancelling: '正在取消',
      cancelled: '已取消',
      completed: '扫描完成',
      failed: '执行失败',
    };
    return map[st] || st;
  };

  const witnessLabel = (leafId: string, structType?: string): string => {
    if (structType) return getStructureLabel(structType, lang);
    const cond = conditions.find((c) => c.id === leafId);
    if (cond) {
      if (cond.op === 'biomeInArea' || cond.op === 'biomeAt') {
        return getBiomeLabel(cond.oneOf[0] || leafId, lang);
      }
      if (cond.op === 'structureCount') {
        return getStructureLabel(cond.types[0] || leafId, lang);
      }
      if (cond.op === 'structureCluster') {
        return getStructureLabel(cond.type, lang);
      }
    }
    if (leafId.includes('pale_garden')) return getBiomeLabel('minecraft:pale_garden', lang);
    if (leafId.includes('cherry')) return getBiomeLabel('minecraft:cherry_grove', lang);
    if (leafId.includes('mushroom')) return getBiomeLabel('minecraft:mushroom_fields', lang);
    return leafId;
  };

  return (
    <>
      {/* Quick Presets */}
      <div className="section-card">
        <div className="section-head">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={12} color="var(--amber)" />
            {zh ? '一键热门寻种模板' : 'Quick Seed Presets'}
          </span>
        </div>
        <div className="chip-row">
          {FINDER_PRESETS.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              className="chip"
              onClick={() => applyPreset(idx)}
              title={presetDesc(p, lang)}
              style={{ borderColor: `${p.accent}55` }}
            >
              <span className="swatch" style={{ background: p.accent }} />
              <span>{presetTitle(p, lang)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Condition Builder */}
      <div className="section-card">
        <div className="section-head">
          <span>{zh ? '筛选条件卡片' : 'Filter Conditions'}</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className={`chip ${combinator === 'all' ? 'active' : ''}`}
              style={{ height: 22, fontSize: 10.5 }}
              onClick={() => setCombinator('all')}
            >
              {zh ? '全部满足 (AND)' : 'ALL'}
            </button>
            <button
              type="button"
              className={`chip ${combinator === 'any' ? 'active' : ''}`}
              style={{ height: 22, fontSize: 10.5 }}
              onClick={() => setCombinator('any')}
            >
              {zh ? '任一满足 (OR)' : 'ANY'}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {conditions.map((c, idx) => (
            <div key={c.id} className="condition-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent)' }}>
                  {c.op === 'biomeInArea' && (zh ? '区域包含群系' : 'Biome in Radius')}
                  {c.op === 'biomeAt' && (zh ? '定点群系' : 'Biome at Point')}
                  {c.op === 'structureCount' && (zh ? '区域结构数量' : 'Structure in Radius')}
                  {c.op === 'structureCluster' && (zh ? '多联结构集群' : 'Structure Cluster')}
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24 }}
                  onClick={() => removeCond(idx)}
                >
                  <Trash2 size={13} />
                </button>
              </div>

              {c.op === 'biomeInArea' && (
                <>
                  <select
                    className="field-input"
                    value={c.oneOf[0] || ''}
                    onChange={(e) => updateCond(idx, { oneOf: [e.target.value] })}
                  >
                    {allBiomes.map((b) => (
                      <option key={b.id} value={b.id} style={{ background: '#0f172a' }}>
                        {getBiomeLabel(b.id, lang)} ({b.id.replace('minecraft:', '')})
                      </option>
                    ))}
                  </select>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {zh ? '参考点' : 'Anchor'}
                      <select
                        className="field-input"
                        style={{ marginTop: 3 }}
                        value={c.center.kind}
                        onChange={(e) =>
                          updateCond(idx, {
                            center:
                              e.target.value === 'spawn'
                                ? { kind: 'spawn', method: 'estimate' }
                                : { kind: 'point', x: 0, z: 0 },
                          })
                        }
                      >
                        <option value="spawn" style={{ background: '#0f172a' }}>
                          {zh ? '出生点' : 'Spawn'}
                        </option>
                        <option value="point" style={{ background: '#0f172a' }}>
                          (0, 0)
                        </option>
                      </select>
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {zh ? '半径 (格)' : 'Radius'}
                      <input
                        type="number"
                        className="field-input mono"
                        style={{ marginTop: 3 }}
                        min={16}
                        max={4096}
                        step={64}
                        value={c.radius}
                        onChange={(e) => updateCond(idx, { radius: Number(e.target.value) || 512 })}
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      Y
                      <input
                        type="number"
                        className="field-input mono"
                        style={{ marginTop: 3 }}
                        min={-64}
                        max={319}
                        value={c.y}
                        onChange={(e) => updateCond(idx, { y: Number(e.target.value) || 64 })}
                      />
                    </label>
                  </div>
                </>
              )}

              {c.op === 'biomeAt' && (
                <>
                  <select
                    className="field-input"
                    value={c.oneOf[0] || ''}
                    onChange={(e) => updateCond(idx, { oneOf: [e.target.value] })}
                  >
                    {allBiomes.map((b) => (
                      <option key={b.id} value={b.id} style={{ background: '#0f172a' }}>
                        {getBiomeLabel(b.id, lang)}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    {(['x', 'y', 'z'] as const).map((axis) => (
                      <label key={axis} style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        {axis.toUpperCase()}
                        <input
                          type="number"
                          className="field-input mono"
                          style={{ marginTop: 3 }}
                          value={c.at[axis]}
                          onChange={(e) =>
                            updateCond(idx, {
                              at: { ...c.at, [axis]: Number(e.target.value) || 0 },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </>
              )}

              {c.op === 'structureCount' && (
                <>
                  <select
                    className="field-input"
                    value={c.types[0] || ''}
                    onChange={(e) => updateCond(idx, { types: [e.target.value] })}
                  >
                    {overworldStructures.map((s) => (
                      <option key={s.id} value={s.id} style={{ background: '#0f172a' }}>
                        {getStructureLabel(s.id, lang)}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {zh ? '参考点' : 'Anchor'}
                      <select
                        className="field-input"
                        style={{ marginTop: 3 }}
                        value={c.center.kind}
                        onChange={(e) =>
                          updateCond(idx, {
                            center:
                              e.target.value === 'spawn'
                                ? { kind: 'spawn', method: 'estimate' }
                                : { kind: 'point', x: 0, z: 0 },
                          })
                        }
                      >
                        <option value="spawn" style={{ background: '#0f172a' }}>
                          {zh ? '出生点' : 'Spawn'}
                        </option>
                        <option value="point" style={{ background: '#0f172a' }}>
                          (0, 0)
                        </option>
                      </select>
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {zh ? '半径' : 'Radius'}
                      <input
                        type="number"
                        className="field-input mono"
                        style={{ marginTop: 3 }}
                        min={64}
                        max={4096}
                        step={64}
                        value={c.radius}
                        onChange={(e) => updateCond(idx, { radius: Number(e.target.value) || 512 })}
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {zh ? '至少个数' : 'Min'}
                      <input
                        type="number"
                        className="field-input mono"
                        style={{ marginTop: 3 }}
                        min={1}
                        max={16}
                        value={c.min}
                        onChange={(e) => updateCond(idx, { min: Math.max(1, Number(e.target.value) || 1) })}
                      />
                    </label>
                  </div>
                </>
              )}

              {c.op === 'structureCluster' && (
                <>
                  <select
                    className="field-input"
                    value={c.type}
                    onChange={(e) => updateCond(idx, { type: e.target.value })}
                  >
                    {overworldStructures.map((s) => (
                      <option key={s.id} value={s.id} style={{ background: '#0f172a' }}>
                        {getStructureLabel(s.id, lang)}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {zh ? '集群数' : 'Count'}
                      <input
                        type="number"
                        className="field-input mono"
                        style={{ marginTop: 3 }}
                        min={2}
                        max={8}
                        value={c.count}
                        onChange={(e) => updateCond(idx, { count: Math.max(2, Number(e.target.value) || 4) })}
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {zh ? '最大间距' : 'Max Pair'}
                      <input
                        type="number"
                        className="field-input mono"
                        style={{ marginTop: 3 }}
                        min={32}
                        max={4096}
                        value={c.maxPairDistance}
                        onChange={(e) =>
                          updateCond(idx, { maxPairDistance: Number(e.target.value) || 256 })
                        }
                      />
                    </label>
                    <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {zh ? '搜索半径' : 'Radius'}
                      <input
                        type="number"
                        className="field-input mono"
                        style={{ marginTop: 3 }}
                        min={128}
                        max={4096}
                        value={c.radius}
                        onChange={(e) => updateCond(idx, { radius: Number(e.target.value) || 2048 })}
                      />
                    </label>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        <div className="chip-row">
          <button type="button" className="chip" onClick={() => addCondition('biomeInArea')}>
            <Plus size={11} />
            <span>{zh ? '区域群系' : 'Biome Area'}</span>
          </button>
          <button type="button" className="chip" onClick={() => addCondition('structureCount')}>
            <Plus size={11} />
            <span>{zh ? '结构数量' : 'Structure'}</span>
          </button>
          <button type="button" className="chip" onClick={() => addCondition('structureCluster')}>
            <Plus size={11} />
            <span>{zh ? '多联集群' : 'Cluster'}</span>
          </button>
          <button type="button" className="chip" onClick={() => addCondition('biomeAt')}>
            <Plus size={11} />
            <span>{zh ? '坐标群系' : 'Point'}</span>
          </button>
        </div>
      </div>

      {/* Seed Range & Execution Deck */}
      <div className="section-card">
        <div className="section-head">
          <span>{zh ? '搜索区间与并发' : 'Range & Concurrency'}</span>
          <button
            type="button"
            onClick={() => {
              const r = randomSeedRange(500_000n);
              setFirstSeed(r.first);
              setLastSeed(r.last);
            }}
            style={{
              border: 'none',
              background: 'transparent',
              color: 'var(--sky)',
              fontSize: 11,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Shuffle size={11} />
            {zh ? '随机 50 万区间' : 'Random 500K'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
            {zh ? '起始种子' : 'First Seed'}
            <input
              className="field-input mono"
              style={{ marginTop: 3 }}
              value={firstSeed}
              onChange={(e) => setFirstSeed(e.target.value)}
            />
          </label>
          <label style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
            {zh ? '结束种子' : 'Last Seed'}
            <input
              className="field-input mono"
              style={{ marginTop: 3 }}
              value={lastSeed}
              onChange={(e) => setLastSeed(e.target.value)}
            />
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
          <span style={{ color: 'var(--text-secondary)' }}>{zh ? '寻种并发线程' : 'Search Threads'}</span>
          <span className="mono" style={{ color: 'var(--accent)' }}>
            {workers} / {meta?.logicalCpus ?? 16}
          </span>
        </div>
        <input
          type="range"
          className="studio-slider"
          min={1}
          max={meta?.logicalCpus ?? 24}
          value={workers}
          onChange={(e) => setWorkers(Number(e.target.value))}
        />

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1 }}
            disabled={submitting}
            onClick={startSearch}
          >
            <Radar size={15} />
            <span>{zh ? '开始高速寻种' : 'Start Seed Search'}</span>
          </button>
          {isRunning && (
            <button type="button" className="btn-ghost" onClick={() => handleAction('pause')} title={zh ? '暂停寻种' : 'Pause'}>
              <Pause size={14} />
            </button>
          )}
          {isPaused && (
            <button type="button" className="btn-ghost" onClick={() => handleAction('resume')} title={zh ? '继续寻种' : 'Resume'}>
              <Play size={14} />
            </button>
          )}
          {(isRunning || isPaused) && (
            <button
              type="button"
              className="btn-ghost danger"
              onClick={() => handleAction('cancel')}
              title={zh ? '取消寻种' : 'Cancel'}
            >
              <Square size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Live Telemetry & Results */}
      {job && (
        <div className="section-card">
          <div className="section-head">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                className={`live-dot ${isRunning ? '' : 'offline'}`}
                style={
                  !isRunning
                    ? {
                        background: job.state === 'completed' ? '#34d399' : '#fbbf24',
                        boxShadow: 'none',
                        animation: 'none',
                      }
                    : undefined
                }
              />
              <span>{stateLabel(job.state)}</span>
            </span>
            <span className="mono" style={{ color: 'var(--accent)', fontSize: 11.5 }}>
              {isRunning
                ? `${formatRate(job.seedsPerSec)} seeds/s`
                : peakRate > 0
                ? `${zh ? '峰值' : 'Peak'} ${formatRate(peakRate)}/s`
                : '0 seeds/s'}
            </span>
          </div>

          <div className="progress-track">
            <div
              className={`progress-fill ${isRunning ? 'running' : ''}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
            <div className="mono" style={{ color: 'var(--text-secondary)' }}>
              {formatBigCount(job.checked)} / {formatBigCount(job.total)} ({progressPct.toFixed(1)}%)
            </div>
            {sparkPath && (
              <svg width="130" height="24" style={{ overflow: 'visible' }}>
                <path d={sparkPath} fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#34d399', fontWeight: 600 }}>
              <CheckCircle2 size={13} />
              {zh ? `命中 ${job.matches} 个种子` : `${job.matches} matches`}
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="chip"
                disabled={results.length === 0}
                onClick={() => handleExport('ndjson')}
              >
                <Download size={10} />
                NDJSON
              </button>
              <button
                type="button"
                className="chip"
                disabled={results.length === 0}
                onClick={() => handleExport('csv')}
              >
                <Download size={10} />
                CSV
              </button>
            </div>
          </div>

          <div
            className="custom-scroll"
            style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 240, overflowY: 'auto', paddingRight: 2 }}
          >
            {results.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '14px 6px', color: 'var(--text-muted)', fontSize: 12 }}>
                {isRunning
                  ? zh
                    ? '正在高速扫描中，命中后将实时弹出...'
                    : 'Scanning seeds at full speed...'
                  : zh
                  ? '该区间内暂无命中结果'
                  : 'No matches in this range'}
              </div>
            ) : (
              results.map((r) => (
                <div
                  key={`${r.seq}-${r.seed}`}
                  className={`result-row ${activeSeed === r.seed ? 'active' : ''}`}
                  onClick={() => onInspectResult(r)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="mono" style={{ fontWeight: 700, fontSize: 12.5, color: '#f8fafc' }}>
                      {r.seed}
                    </span>
                    <span style={{ fontSize: 10.5, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: 3 }}>
                      <MapPin size={10} />
                      {zh ? '预览' : 'View'}
                    </span>
                  </div>
                  <div className="chip-row">
                    {r.witnesses.slice(0, 3).map((w, wi) => {
                      const pt = w.structures[0] || w.points[0];
                      return (
                        <span
                          key={`${w.leafId}-${wi}`}
                          style={{
                            fontSize: 10,
                            padding: '1px 6px',
                            borderRadius: 5,
                            background: 'rgba(148,163,184,0.14)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {witnessLabel(w.leafId, w.structures[0]?.type)}
                          {pt ? ` (${pt.x}, ${pt.z})` : ''}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Resumable Job History */}
      {recentJobs.length > 0 && (
        <div className="section-card">
          <div className="section-head">
            <span>{zh ? '历史与可恢复任务' : 'Saved Jobs'}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {recentJobs.some((j) => j.state === 'running' || j.state === 'queued') && (
                <button
                  type="button"
                  onClick={async () => {
                    const active = recentJobs.filter(
                      (j) => j.state === 'running' || j.state === 'queued'
                    );
                    await Promise.all(
                      active.map((j) => api.jobAction(j.jobId, 'pause').catch(() => null))
                    );
                    if (job && active.some((a) => a.jobId === job.jobId)) {
                      const updated = await api.getJob(job.jobId).catch(() => null);
                      if (updated) setJob(updated);
                    }
                    void refreshJobList();
                    onToast('info', zh ? '已暂停全部后台寻种任务' : 'Paused all active search jobs');
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--rose)',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {zh ? '全部暂停' : 'Pause All'}
                </button>
              )}
              <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={refreshJobList}>
                <RefreshCw size={11} />
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {recentJobs.slice(0, 6).map((j) => {
              const activeBg = j.state === 'running' || j.state === 'queued';
              return (
                <div
                  key={j.jobId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    borderRadius: 8,
                    padding: '4px 6px',
                    background: activeBg ? 'rgba(52, 211, 153, 0.1)' : 'transparent',
                  }}
                >
                  <button
                    type="button"
                    className="context-item"
                    style={{ flex: 1, padding: '3px 4px', justifyContent: 'space-between' }}
                    onClick={() => attachToJob(j)}
                  >
                    <span className="mono" style={{ fontSize: 11, color: activeBg ? '#34d399' : 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5 }}>
                      {activeBg && <span className="live-dot" style={{ width: 6, height: 6 }} />}
                      #{j.jobId.slice(0, 8)} · {stateLabel(j.state)}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>
                      {j.matches} {zh ? '命中' : 'hits'}
                    </span>
                  </button>
                  {activeBg && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 22, height: 22, color: 'var(--rose)' }}
                      title={zh ? '立即暂停该后台任务' : 'Pause background job'}
                      onClick={async (e) => {
                        e.stopPropagation();
                        await api.jobAction(j.jobId, 'pause').catch(() => null);
                        if (job?.jobId === j.jobId) {
                          const updated = await api.getJob(j.jobId).catch(() => null);
                          if (updated) setJob(updated);
                        }
                        void refreshJobList();
                      }}
                    >
                      <Pause size={11} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
