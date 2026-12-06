import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layers, Radar, PanelLeftClose, PanelLeftOpen, RefreshCw, AlertTriangle } from 'lucide-react';
import type {
  Dim,
  Lang,
  MetaResponse,
  ProfileDetail,
  SearchResult,
  SpawnResponse,
  Stage,
  StructureRecord,
  Witness,
  WorldHandle,
} from './types/api';
import { STRUCTURE_CATALOG } from './data/structures';
import { api, initAuthFromHash } from './lib/api';
import { randomSeed } from './lib/seed';
import { MapEngine, type MapMode } from './renderer/MapEngine';
import {
  renderOverlay,
  type MeasureMode,
  type StructureHitTarget,
  type Waypoint,
} from './renderer/OverlayRenderer';
import { TopBar, type SavedSeed } from './components/TopBar';
import { LayersPanel } from './components/LayersPanel';
import { SeedFinderPanel } from './components/SeedFinderPanel';
import { MapHUD, type ContextMenuState, type CursorSampleInfo } from './components/MapHUD';
import { EngineModal } from './components/EngineModal';
import { SettingsModal } from './components/SettingsModal';
import { RegionExportModal, type InitialExportBounds } from './components/RegionExportModal';
import { WaypointModal } from './components/WaypointModal';
import { ToastHost, type ToastMessage } from './components/ToastHost';
import {
  BOOKMARKS_KEY,
  WAYPOINTS_PREFIX,
  loadImportedSeeds,
  loadSettings,
  saveImportedSeeds,
  saveSettings,
  type ImportedSeedItem,
  type StudioSettings,
} from './lib/settings';

function loadBookmarks(): SavedSeed[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    return raw ? (JSON.parse(raw) as SavedSeed[]) : [];
  } catch {
    return [];
  }
}

export function App() {
  const [lang, setLang] = useState<Lang>('zh');
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [connected, setConnected] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [profileId, setProfileId] = useState<string>('');
  const [profile, setProfile] = useState<ProfileDetail | null>(null);
  const [dimension, setDimension] = useState<Dim>('minecraft:overworld');
  const [seed, setSeed] = useState<string>('123456789');
  const [world, setWorld] = useState<WorldHandle | null>(null);
  const [spawn, setSpawn] = useState<SpawnResponse | null>(null);

  const [dockTab, setDockTab] = useState<'layers' | 'finder'>('layers');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [engineModalOpen, setEngineModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settings, setSettings] = useState<StudioSettings>(loadSettings);
  const [importedSeeds, setImportedSeeds] = useState<ImportedSeedItem[]>(loadImportedSeeds);

  const updateSettings = useCallback((patch: Partial<StudioSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  // Map Visualization State
  const [mode, setMode] = useState<MapMode>('biome.relief');
  const [yLevel, setYLevel] = useState<number>(64);
  const [contours, setContours] = useState<boolean>(true);
  const [hillshadeStrength, setHillshadeStrength] = useState<number>(0.72);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showSlime, setShowSlime] = useState<boolean>(false);
  const [showSpawn, setShowSpawn] = useState<boolean>(true);
  const [highlightedBiomes, setHighlightedBiomes] = useState<Set<number>>(new Set());

  const [enabledStructures, setEnabledStructures] = useState<Set<string>>(() => {
    const init = new Set<string>();
    for (const s of Object.values(STRUCTURE_CATALOG)) {
      if (s.defaultEnabled) init.add(s.id);
    }
    return init;
  });
  const [structureStage, setStructureStage] = useState<Stage>('biomeViable');
  const [structures, setStructures] = useState<StructureRecord[]>([]);
  const [hoveredStructure, setHoveredStructure] = useState<StructureRecord | null>(null);

  const [witnesses, setWitnesses] = useState<Witness[]>([]);
  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  const [measureMode, setMeasureMode] = useState<MeasureMode>('off');
  const [measurePoints, setMeasurePoints] = useState<{ x: number; z: number }[]>([]);

  const [waypointDraft, setWaypointDraft] = useState<{
    open: boolean;
    x: number;
    z: number;
    label: string;
  }>({ open: false, x: 0, z: 0, label: '' });

  const [regionExportOpen, setRegionExportOpen] = useState(false);
  const [regionExportBounds, setRegionExportBounds] = useState<InitialExportBounds>({
    minX: -1024,
    minZ: -1024,
    maxX: 1024,
    maxZ: 1024,
  });

  const [cursor, setCursor] = useState<CursorSampleInfo | null>(null);
  const [cursorWorld, setCursorWorld] = useState<{ x: number; z: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [hudCamera, setHudCamera] = useState({ bpp: 4, fps: 60, refining: false, refineReady: 0, refineTotal: 0 });
  const [bookmarks, setBookmarks] = useState<SavedSeed[]>(loadBookmarks);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [dragging, setDragging] = useState(false);

  const mapStageRef = useRef<HTMLDivElement>(null);
  const mapCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<MapEngine | null>(null);
  const hitTargetsRef = useRef<StructureHitTarget[]>([]);
  const worldIdRef = useRef<string | null>(null);
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number; moved: boolean }>({
    active: false,
    lastX: 0,
    lastY: 0,
    moved: false,
  });

  const pushToast = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const dimSpec = useMemo(
    () => profile?.dimensions.find((d) => d.id === dimension) ?? null,
    [profile, dimension]
  );

  const biomeByIndex = useMemo(() => {
    const m = new Map<number, { id: string; colorRgb: string }>();
    for (const b of profile?.biomes ?? []) {
      m.set(b.index, { id: b.id, colorRgb: b.colorRgb });
    }
    return m;
  }, [profile]);

  const hasHeightLayer = useMemo(
    () => Boolean(dimSpec?.layers.some((l) => l.id === 'height.estimate')),
    [dimSpec]
  );

  // Initialize auth token from URL fragment & connect to backend
  const bootstrap = useCallback(async () => {
    initAuthFromHash();
    try {
      const m = await api.getMeta();
      setMeta(m);
      setConnected(true);
      setConnectError(null);
      if (m.profiles.length > 0) {
        // Prefer latest normal Overworld release (26.x / 1.21.4 / 1.21.1)
        const normalProfiles = m.profiles.filter((p) => !p.presetId.includes('large'));
        const preferred =
          normalProfiles.find((p) => p.javaVersion === '1.21.4') ||
          normalProfiles.find((p) => p.javaVersion.startsWith('1.21')) ||
          normalProfiles[normalProfiles.length - 1] ||
          m.profiles[0];
        setProfileId((cur) => cur || preferred.profileId);
      }
    } catch (err) {
      setConnected(false);
      setConnectError((err as Error).message || 'Cannot reach Cubiomes Studio backend');
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Load selected profile detail
  useEffect(() => {
    if (!profileId || !connected) return;
    let cancelled = false;
    api
      .getProfile(profileId)
      .then((p) => {
        if (cancelled) return;
        setProfile(p);
        engineRef.current?.updatePalette(p.biomes);
        if (!p.dimensions.some((d) => d.id === dimension) && p.dimensions.length > 0) {
          setDimension(p.dimensions[0].id);
        }
      })
      .catch((err) => {
        if (!cancelled) pushToast('error', (err as Error).message);
      });
    return () => {
      cancelled = true;
    };
  }, [profileId, connected, dimension, pushToast]);

  // Create immutable WorldHandle when profileId / seed / dimension changes
  useEffect(() => {
    if (!profileId || !connected) return;
    let cancelled = false;
    const prevWorldId = worldIdRef.current;

    api
      .createWorld(profileId, seed, dimension)
      .then((handle) => {
        if (cancelled) {
          void api.deleteWorld(handle.worldId);
          return;
        }
        worldIdRef.current = handle.worldId;
        setWorld(handle);
        setSpawn(null);
        setStructures([]);
        engineRef.current?.tileCache.bumpGeneration();

        if (prevWorldId && prevWorldId !== handle.worldId) {
          void api.deleteWorld(prevWorldId).catch(() => {});
        }

        if (dimension === 'minecraft:overworld') {
          api
            .getSpawn(handle.worldId)
            .then((sp) => {
              if (!cancelled && worldIdRef.current === handle.worldId) {
                setSpawn(sp);
              }
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) pushToast('error', (err as Error).message);
      });

    return () => {
      cancelled = true;
    };
  }, [profileId, seed, dimension, connected, pushToast]);

  // Ensure mode is valid for current dimension
  useEffect(() => {
    if (!dimSpec) return;
    const ids = new Set(dimSpec.layers.map((l) => l.id));
    if (mode === 'biome.relief' && !ids.has('height.estimate')) {
      setMode('biome.block');
    } else if (mode !== 'biome.relief' && !ids.has(mode)) {
      setMode('biome.block');
    }
    if (yLevel < dimSpec.minY || yLevel >= dimSpec.maxYExclusive) {
      setYLevel(Math.max(dimSpec.minY, Math.min(dimSpec.maxYExclusive - 1, 64)));
    }
  }, [dimSpec, mode, yLevel]);

  // Initialize MapEngine once
  useEffect(() => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const engine = new MapEngine(canvas, () => {});
    engineRef.current = engine;
    if (profile) {
      engine.updatePalette(profile.biomes);
    }
    return () => {
      engine.clearGpu();
      engineRef.current = null;
    };
  }, []);

  // Push highlight mask to GPU whenever highlightedBiomes changes
  useEffect(() => {
    engineRef.current?.updateHighlights(highlightedBiomes);
  }, [highlightedBiomes]);

  // Bump tile generation when Y changes so stale fetches abort cleanly
  useEffect(() => {
    engineRef.current?.tileCache.bumpGeneration();
  }, [yLevel, mode]);

  // Apply cache limit immediately when changed in Settings
  useEffect(() => {
    engineRef.current?.tileCache.setMaxBytes(settings.cacheLimitMb * 1024 * 1024);
  }, [settings.cacheLimitMb]);

  const fpsLimitRef = useRef<number>(settings.fpsLimit);
  fpsLimitRef.current = settings.fpsLimit;

  // Keep latest render refs for 60fps animation loop without restarting RAF
  const renderStateRef = useRef({
    world,
    mode,
    yLevel,
    contours,
    hillshadeStrength,
    highlightedBiomes,
    hasHeightLayer,
    seed,
    dimension,
    lang,
    showGrid,
    showSlime,
    showSpawn,
    spawn,
    structures,
    hoveredStructure,
    witnesses,
    waypoints,
    measureMode,
    measurePoints,
    cursorWorld,
  });

  renderStateRef.current = {
    world,
    mode,
    yLevel,
    contours,
    hillshadeStrength,
    highlightedBiomes,
    hasHeightLayer,
    seed,
    dimension,
    lang,
    showGrid,
    showSlime,
    showSpawn,
    spawn,
    structures,
    hoveredStructure,
    witnesses,
    waypoints,
    measureMode,
    measurePoints,
    cursorWorld,
  };

  // Load persisted custom icon waypoints per (seed, dimension)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`${WAYPOINTS_PREFIX}${seed}_${dimension}`);
      setWaypoints(raw ? (JSON.parse(raw) as Waypoint[]) : []);
    } catch {
      setWaypoints([]);
    }
  }, [seed, dimension]);

  const persistWaypoints = useCallback(
    (next: Waypoint[]) => {
      setWaypoints(next);
      try {
        localStorage.setItem(`${WAYPOINTS_PREFIX}${seed}_${dimension}`, JSON.stringify(next));
      } catch {}
    },
    [seed, dimension]
  );

  useEffect(() => {
    let rafId = 0;
    let lastHudSync = 0;
    let lastRenderAt = 0;

    const frame = (now: number) => {
      const cap = fpsLimitRef.current;
      if (cap > 0 && now - lastRenderAt < 1000 / cap - 1) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      lastRenderAt = now;

      const eng = engineRef.current;
      const overlay = overlayCanvasRef.current;
      const st = renderStateRef.current;
      if (eng) {
        eng.stepPhysics(now);
        eng.render(
          {
            worldId: st.world?.worldId ?? null,
            mode: st.mode,
            y: st.yLevel,
            contours: st.contours,
            hillshadeStrength: st.hillshadeStrength,
            highlightedBiomes: st.highlightedBiomes,
            hasHeightLayer: st.hasHeightLayer,
          },
          now
        );

        if (overlay) {
          hitTargetsRef.current = renderOverlay(
            overlay,
            eng,
            {
              seed: st.seed,
              dimension: st.dimension,
              lang: st.lang,
              showGrid: st.showGrid,
              showSlime: st.showSlime,
              showSpawn: st.showSpawn,
              spawn: st.spawn,
              structures: st.structures,
              hoveredStructure: st.hoveredStructure,
              witnesses: st.witnesses,
              waypoints: st.waypoints,
              measureMode: st.measureMode,
              measurePoints: st.measurePoints,
              cursorWorld: st.cursorWorld,
            },
            now
          );
        }

        if (now - lastHudSync > 120) {
          lastHudSync = now;
          const rp = eng.refinementProgress;
          setHudCamera({
            bpp: eng.camera.blocksPerPixel,
            fps: eng.fps,
            refining: rp.loading,
            refineReady: rp.ready,
            refineTotal: rp.total,
          });
        }
      }
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Faster 220ms camera settle check so pins appear instantaneously alongside coarse map preview!
  const [cameraPulse, setCameraPulse] = useState(0);
  useEffect(() => {
    const id = setInterval(() => {
      setCameraPulse((v) => v + 1);
    }, 220);
    return () => clearInterval(id);
  }, []);

  const lastStructQueryKeyRef = useRef('');
  const structCtrlRef = useRef<AbortController | null>(null);
  useEffect(() => {
    const eng = engineRef.current;
    if (!world || !eng || !dimSpec) return;

    const availableSpecs = dimSpec.structures.filter((s) => enabledStructures.has(s.id));
    if (availableSpecs.length === 0) {
      structCtrlRef.current?.abort();
      setStructures([]);
      return;
    }

    const rect = mapCanvasRef.current?.getBoundingClientRect();
    const w = rect?.width ?? 1280;
    const h = rect?.height ?? 720;
    const halfW = Math.min(4000, (w * 0.55) * eng.camera.blocksPerPixel);
    const halfH = Math.min(4000, (h * 0.55) * eng.camera.blocksPerPixel);

    // Hide structures when zoomed super far out (> 48 blocks/px) to stay responsive
    if (eng.camera.blocksPerPixel > 48) {
      structCtrlRef.current?.abort();
      setStructures([]);
      return;
    }

    const qMinX = Math.floor((eng.camera.centerX - halfW) / 256) * 256;
    const qMaxX = Math.ceil((eng.camera.centerX + halfW) / 256) * 256;
    const qMinZ = Math.floor((eng.camera.centerZ - halfH) / 256) * 256;
    const qMaxZ = Math.ceil((eng.camera.centerZ + halfH) / 256) * 256;

    const clampedMaxX = Math.min(qMaxX, qMinX + 8000);
    const clampedMaxZ = Math.min(qMaxZ, qMinZ + 8000);

    // Separate ultra-dense underground features (veins & mineshafts) from major structures
    // so dense veins never starve villages/igloos/cities under the per-request limit!
    const DENSE_TYPES = new Set([
      'minecraft:copper_vein',
      'minecraft:iron_vein',
      'minecraft:mineshaft',
    ]);
    const showDense = eng.camera.blocksPerPixel <= 8;

    const batches: { stage: Stage; types: string[]; limit: number }[] = [];
    const majorByStage = new Map<Stage, string[]>();
    const denseByStage = new Map<Stage, string[]>();

    for (const spec of availableSpecs) {
      const stage: Stage = spec.stages.includes(structureStage)
        ? structureStage
        : spec.stages[spec.stages.length - 1] ?? 'biomeViable';
      if (DENSE_TYPES.has(spec.id)) {
        if (!showDense) continue;
        const arr = denseByStage.get(stage) ?? [];
        arr.push(spec.id);
        denseByStage.set(stage, arr);
      } else {
        const arr = majorByStage.get(stage) ?? [];
        arr.push(spec.id);
        majorByStage.set(stage, arr);
      }
    }

    for (const [stage, types] of majorByStage.entries()) {
      batches.push({ stage, types, limit: 600 });
    }
    for (const [stage, types] of denseByStage.entries()) {
      // Query each dense type independently with a clean cap so iron & copper veins both show evenly
      for (const t of types) {
        batches.push({ stage, types: [t], limit: 140 });
      }
    }

    const typeSummary = batches
      .map((b) => `${b.stage}:${b.types.sort().join(',')}`)
      .sort()
      .join(';');
    const queryKey = `${world.worldId}|${qMinX}|${qMinZ}|${clampedMaxX}|${clampedMaxZ}|${typeSummary}`;
    // IMPORTANT: Do NOT abort inflight request if queryKey hasn't changed!
    if (queryKey === lastStructQueryKeyRef.current) return;
    lastStructQueryKeyRef.current = queryKey;

    structCtrlRef.current?.abort();
    if (batches.length === 0) {
      setStructures([]);
      return;
    }

    const ctrl = new AbortController();
    structCtrlRef.current = ctrl;
    Promise.all(
      batches.map((b) =>
        api.getStructures(
          world.worldId,
          {
            minX: qMinX,
            minZ: qMinZ,
            maxX: clampedMaxX,
            maxZ: clampedMaxZ,
            types: b.types,
            stage: b.stage,
            limit: b.limit,
          },
          ctrl.signal
        )
      )
    )
      .then((pages) => {
        if (!ctrl.signal.aborted) {
          setStructures(pages.flatMap((p) => p.items));
        }
      })
      .catch(() => {});
  }, [world, dimSpec, enabledStructures, structureStage, cameraPulse]);

  // Debounced live cursor sample
  const sampleCtrlRef = useRef<AbortController | null>(null);
  const sampleTimerRef = useRef<number>(0);

  const scheduleCursorSample = useCallback(
    (wx: number, wz: number) => {
      setCursorWorld({ x: wx, z: wz });
      if (!world) return;
      clearTimeout(sampleTimerRef.current);
      sampleTimerRef.current = window.setTimeout(() => {
        sampleCtrlRef.current?.abort();
        const ctrl = new AbortController();
        sampleCtrlRef.current = ctrl;

        const layers = ['biome.block'];
        if (hasHeightLayer) layers.push('height.estimate');

        api
          .samplePoints(world.worldId, [{ x: wx, y: yLevel, z: wz }], layers, ctrl.signal)
          .then((res) => {
            if (ctrl.signal.aborted || !res.rows[0]) return;
            const row = res.rows[0];
            const bIdx = row.values['biome.block'];
            const entry = typeof bIdx === 'number' ? biomeByIndex.get(bIdx) : undefined;
            const h = row.values['height.estimate'];
            setCursor({
              x: wx,
              y: yLevel,
              z: wz,
              biomeIndex: typeof bIdx === 'number' ? bIdx : null,
              biomeId: entry?.id ?? null,
              biomeColor: entry?.colorRgb ?? null,
              height: typeof h === 'number' ? h : null,
              temperature: null,
            });
          })
          .catch(() => {});
      }, 45);
    },
    [world, yLevel, hasHeightLayer, biomeByIndex]
  );

  // Re-sample cursor immediately when Y-level or world changes so inspector pill never shows stale Y
  useEffect(() => {
    if (cursorWorld && world) {
      scheduleCursorSample(cursorWorld.x, cursorWorld.z);
    }
  }, [yLevel, world, scheduleCursorSample]);

  // Pointer interactions on Map Stage
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setContextMenu(null);
    if (e.button !== 0) return;

    const eng = engineRef.current;
    if (measureMode !== 'off' && eng) {
      const rect = e.currentTarget.getBoundingClientRect();
      const pt = eng.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      setMeasurePoints((prev) => [...prev, pt]);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY, moved: false };
    setDragging(true);
    eng?.setVelocity(0, 0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const eng = engineRef.current;
    if (!eng) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.lastX;
      const dy = e.clientY - dragRef.current.lastY;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) dragRef.current.moved = true;
      dragRef.current.lastX = e.clientX;
      dragRef.current.lastY = e.clientY;
      eng.applyPan(dx, dy);
      eng.setVelocity(-dx * eng.camera.blocksPerPixel * 0.55, -dy * eng.camera.blocksPerPixel * 0.55);
      return;
    }

    // Structure hover hit-test
    let found: StructureRecord | null = null;
    for (const t of hitTargetsRef.current) {
      const d = Math.hypot(sx - t.sx, sy - t.sy);
      if (d <= t.radius) {
        found = t.structure;
        break;
      }
    }
    if (found?.key !== hoveredStructure?.key) {
      setHoveredStructure(found);
    }

    const wp = eng.screenToWorld(sx, sy);
    scheduleCursorSample(wp.x, wp.z);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.active) {
      dragRef.current.active = false;
      setDragging(false);
      if (!dragRef.current.moved && hoveredStructure) {
        // Clicking a structure opens its quick /tp popover
        setContextMenu({
          screenX: e.clientX,
          screenY: e.clientY,
          worldX: hoveredStructure.x,
          worldZ: hoveredStructure.z,
          biomeIndex: cursor?.biomeIndex ?? null,
          biomeId: cursor?.biomeId ?? null,
          structure: hoveredStructure,
        });
      }
    }
  };

  // Non-passive wheel listener so preventDefault works with zero browser console warnings
  useEffect(() => {
    const el = mapStageRef.current;
    if (!el) return;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      const eng = engineRef.current;
      if (!eng) return;
      const rect = el.getBoundingClientRect();
      const factor = e.deltaY > 0 ? 1.18 : 1 / 1.18;
      eng.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
    };
    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => el.removeEventListener('wheel', onWheelNative);
  }, []);

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const eng = engineRef.current;
    if (!eng) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const wp = eng.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    setContextMenu({
      screenX: e.clientX,
      screenY: e.clientY,
      worldX: wp.x,
      worldZ: wp.z,
      biomeIndex: cursor?.biomeIndex ?? null,
      biomeId: cursor?.biomeId ?? null,
      structure: hoveredStructure,
    });
  };

  // Actions
  const flyToSpawn = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (spawn && dimension === 'minecraft:overworld') {
      eng.flyTo(spawn.x, spawn.z, 3);
    } else {
      eng.flyTo(0, 0, 4);
    }
  }, [spawn, dimension]);

  const handleCopyTp = (x: number, y: number | null, z: number) => {
    const cmd = y !== null ? `/tp @s ${x} ${y} ${z}` : `/tp @s ${x} ~ ${z}`;
    void navigator.clipboard.writeText(cmd);
    pushToast('success', `${lang === 'zh' ? '已复制' : 'Copied'}: ${cmd}`);
  };

  const handleScreenshot = () => {
    const mapC = mapCanvasRef.current;
    const ovC = overlayCanvasRef.current;
    if (!mapC || !ovC) return;
    const out = document.createElement('canvas');
    out.width = mapC.width;
    out.height = mapC.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(mapC, 0, 0);
    ctx.drawImage(ovC, 0, 0);
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `cubiomes-seed-${seed}-${dimension.replace('minecraft:', '')}.png`;
    a.click();
    pushToast('success', lang === 'zh' ? '已导出高清地图 PNG 截图' : 'Exported PNG map screenshot');
  };

  const toggleBookmark = () => {
    const exists = bookmarks.some((b) => b.seed === seed);
    let next: SavedSeed[];
    if (exists) {
      next = bookmarks.filter((b) => b.seed !== seed);
      pushToast('info', lang === 'zh' ? '已取消收藏该种子' : 'Removed bookmark');
    } else {
      next = [
        {
          seed,
          label: `Java ${profile?.javaVersion || ''} · ${dimension.replace('minecraft:', '')}`,
          profileId,
          savedAt: Date.now(),
        },
        ...bookmarks,
      ];
      pushToast('success', lang === 'zh' ? '已收藏到种子书签' : 'Seed bookmarked');
    }
    setBookmarks(next);
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
    } catch {}
  };

  const handleInspectSearchResult = (res: SearchResult) => {
    setSeed(res.seed);
    setWitnesses(res.witnesses);
    const firstWitness = res.witnesses[0];
    if (firstWitness) {
      if (firstWitness.dimension !== dimension) {
        setDimension(firstWitness.dimension);
      }
      const target = firstWitness.structures[0] || firstWitness.points[0];
      if (target) {
        engineRef.current?.flyTo(target.x, target.z, 3);
      }
    }
    pushToast(
      'success',
      lang === 'zh' ? `已切换并定位到命中种子 ${res.seed}` : `Jumped to matched seed ${res.seed}`
    );
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'r' || e.key === 'R') {
        setSeed(randomSeed());
        setWitnesses([]);
      } else if (e.key === ' ') {
        e.preventDefault();
        flyToSpawn();
      } else if (e.key === 'g' || e.key === 'G') {
        setShowGrid((v) => !v);
      } else if (e.key === 'm' || e.key === 'M') {
        setMeasureMode((prev) => {
          const next = prev === 'path' ? 'off' : 'path';
          setMeasurePoints([]);
          return next;
        });
      } else if (e.key === 'a' || e.key === 'A') {
        setMeasureMode((prev) => {
          const next = prev === 'area' ? 'off' : 'area';
          setMeasurePoints([]);
          return next;
        });
      } else if (e.key === 'e' || e.key === 'E') {
        const b = engineRef.current?.getViewportBounds() ?? {
          minX: -1024,
          minZ: -1024,
          maxX: 1024,
          maxZ: 1024,
        };
        setRegionExportBounds(b);
        setRegionExportOpen(true);
      } else if (e.key === 'Backspace' && measureMode !== 'off') {
        setMeasurePoints((prev) => prev.slice(0, -1));
      } else if (e.key === 'h' || e.key === 'H') {
        if (hasHeightLayer) {
          setMode((m) => (m === 'biome.relief' ? 'biome.block' : 'biome.relief'));
        }
      } else if (e.key === '[') {
        setYLevel((y) => Math.max(dimSpec?.minY ?? -64, y - 8));
      } else if (e.key === ']') {
        setYLevel((y) => Math.min((dimSpec?.maxYExclusive ?? 320) - 1, y + 8));
      } else if (e.key === 'Escape') {
        setMeasureMode('off');
        setMeasurePoints([]);
        setContextMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flyToSpawn, hasHeightLayer, dimSpec, measureMode]);

  const themeClass = `theme-${settings.theme}`;
  const dimThemeClass =
    settings.theme === 'light'
      ? ''
      : dimension === 'minecraft:the_nether'
      ? 'dim-nether'
      : dimension === 'minecraft:the_end'
      ? 'dim-end'
      : '';

  const dimOrder: Record<string, number> = {
    'minecraft:overworld': 0,
    'minecraft:the_nether': 1,
    'minecraft:the_end': 2,
  };
  const availableDims: Dim[] = [
    ...(profile?.dimensions.map((d) => d.id) ?? [
      'minecraft:overworld',
      'minecraft:the_nether',
      'minecraft:the_end',
    ]),
  ].sort((a, b) => (dimOrder[a] ?? 9) - (dimOrder[b] ?? 9));

  return (
    <div className={`studio-root ${themeClass} ${dimThemeClass}`}>
      {/* Fullscreen WebGL2 + HiDPI Overlay Map Canvas */}
      <div
        ref={mapStageRef}
        className={`map-stage ${dragging ? 'dragging' : ''} ${measureMode !== 'off' ? 'measuring' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={handleContextMenu}
      >
        <canvas ref={mapCanvasRef} className="map-canvas" />
        <canvas ref={overlayCanvasRef} className="overlay-canvas" />
      </div>

      {/* Top Glass Command Bar */}
      <TopBar
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'zh' ? 'en' : 'zh'))}
        meta={meta}
        connected={connected}
        profiles={meta?.profiles ?? []}
        profileId={profileId}
        onSelectProfile={setProfileId}
        dimension={dimension}
        availableDimensions={availableDims}
        onSelectDimension={(d) => {
          setDimension(d);
          lastStructQueryKeyRef.current = '';
        }}
        seed={seed}
        onApplySeed={(s) => {
          setSeed(s);
          setWitnesses([]);
          lastStructQueryKeyRef.current = '';
        }}
        onRandomSeed={() => {
          setSeed(randomSeed());
          setWitnesses([]);
          lastStructQueryKeyRef.current = '';
        }}
        onCopySeed={() => {
          void navigator.clipboard.writeText(seed);
          pushToast('success', `${lang === 'zh' ? '已复制种子' : 'Copied seed'}: ${seed}`);
        }}
        bookmarks={bookmarks}
        onToggleBookmark={toggleBookmark}
        isBookmarked={bookmarks.some((b) => b.seed === seed)}
        onOpenEngineModal={() => setEngineModalOpen(true)}
        onOpenSettingsModal={() => setSettingsModalOpen(true)}
        importedSeedsCount={importedSeeds.length}
      />

      {/* Subtle Coarse-to-Fine Refinement Pill (visible only while sharp tiles stream in over coarse preview) */}
      {connected && hudCamera.refining && hudCamera.refineTotal > 0 && (
        <div
          className="glass mono"
          style={{
            position: 'absolute',
            top: 78,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 24,
            padding: '5px 12px',
            borderRadius: 99,
            fontSize: 11,
            color: 'var(--accent)',
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            pointerEvents: 'none',
          }}
        >
          <span className="live-dot" style={{ width: 6, height: 6 }} />
          <span>
            {lang === 'zh'
              ? `已呈现粗模与标点 · 精模细化中 (${hudCamera.refineReady}/${hudCamera.refineTotal})`
              : `Coarse preview & pins ready · Refining HD (${hudCamera.refineReady}/${hudCamera.refineTotal})`}
          </span>
        </div>
      )}

      {/* Offline Connection Notice */}
      {!connected && connectError && (
        <div className="offline-banner glass-strong">
          <AlertTriangle size={16} color="#fb7185" />
          <span style={{ fontSize: 12.5 }}>
            {lang === 'zh'
              ? `尚未连接到本地计算引擎 (${connectError})`
              : `Engine disconnected (${connectError})`}
          </span>
          <button type="button" className="btn-ghost" onClick={bootstrap}>
            <RefreshCw size={13} />
            {lang === 'zh' ? '重连' : 'Retry'}
          </button>
        </div>
      )}

      {/* Reopen Dock Pill */}
      {dockCollapsed && (
        <button
          type="button"
          className="dock-reopen-btn glass"
          onClick={() => setDockCollapsed(false)}
        >
          <PanelLeftOpen size={15} />
          <span>{lang === 'zh' ? '展开控制台' : 'Studio Panel'}</span>
        </button>
      )}

      {/* Left Collapsible Dock */}
      <aside className={`left-dock-wrap ${dockCollapsed ? 'collapsed' : ''}`}>
        <div className="left-dock glass">
          <div className="dock-tabs">
            <button
              type="button"
              className={`dock-tab ${dockTab === 'layers' ? 'active' : ''}`}
              onClick={() => setDockTab('layers')}
            >
              <Layers size={14} />
              <span>{lang === 'zh' ? '图层与地形' : 'Layers'}</span>
            </button>
            <button
              type="button"
              className={`dock-tab ${dockTab === 'finder' ? 'active' : ''}`}
              onClick={() => setDockTab('finder')}
            >
              <Radar size={14} />
              <span>{lang === 'zh' ? '高速寻种器' : 'Seed Finder'}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setDockCollapsed(true)}
              title={lang === 'zh' ? '收起侧边栏' : 'Collapse Panel'}
            >
              <PanelLeftClose size={15} />
            </button>
          </div>

          <div className="dock-body">
            {dockTab === 'layers' ? (
              <LayersPanel
                lang={lang}
                dimension={dimension}
                dimSpec={dimSpec}
                biomes={profile?.biomes ?? []}
                mode={mode}
                onModeChange={setMode}
                y={yLevel}
                onYChange={setYLevel}
                contours={contours}
                onContoursChange={setContours}
                hillshadeStrength={hillshadeStrength}
                onHillshadeChange={setHillshadeStrength}
                showGrid={showGrid}
                onShowGridChange={setShowGrid}
                showSlime={showSlime}
                onShowSlimeChange={setShowSlime}
                showSpawn={showSpawn}
                onShowSpawnChange={setShowSpawn}
                enabledStructures={enabledStructures}
                onToggleStructure={(id) => {
                  lastStructQueryKeyRef.current = '';
                  setEnabledStructures((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                }}
                onSetAllStructures={(ids) => {
                  lastStructQueryKeyRef.current = '';
                  setEnabledStructures(new Set(ids));
                }}
                structureStage={structureStage}
                onStructureStageChange={(st) => {
                  lastStructQueryKeyRef.current = '';
                  setStructureStage(st);
                }}
                highlightedBiomes={highlightedBiomes}
                onToggleHighlightBiome={(idx) => {
                  setHighlightedBiomes((prev) => {
                    const next = new Set(prev);
                    if (next.has(idx)) next.delete(idx);
                    else next.add(idx);
                    return next;
                  });
                }}
                onClearHighlights={() => setHighlightedBiomes(new Set())}
                hideVariantBiomes={settings.hideVariantBiomes}
                onToggleHideVariantBiomes={() =>
                  updateSettings({ hideVariantBiomes: !settings.hideVariantBiomes })
                }
              />
            ) : (
              <SeedFinderPanel
                lang={lang}
                meta={meta}
                profile={profile}
                activeSeed={seed}
                hideVariantBiomes={settings.hideVariantBiomes}
                onInspectResult={handleInspectSearchResult}
                onToast={pushToast}
              />
            )}
          </div>
        </div>
      </aside>

      {/* Bottom HUD + Right-Click Popover */}
      <MapHUD
        lang={lang}
        dockCollapsed={dockCollapsed}
        dimension={dimension}
        cursor={cursor}
        spawn={spawn}
        blocksPerPixel={hudCamera.bpp}
        fps={hudCamera.fps}
        isRelief={mode === 'biome.relief'}
        measureMode={measureMode}
        measurePoints={measurePoints}
        hasWaypoints={waypoints.length > 0}
        onZoomIn={() => {
          const r = mapCanvasRef.current?.getBoundingClientRect();
          if (r) engineRef.current?.zoomAt(r.width / 2, r.height / 2, 0.72);
        }}
        onZoomOut={() => {
          const r = mapCanvasRef.current?.getBoundingClientRect();
          if (r) engineRef.current?.zoomAt(r.width / 2, r.height / 2, 1.38);
        }}
        onFlyToSpawn={flyToSpawn}
        onFlyToCoords={(x, z) => {
          engineRef.current?.flyTo(x, z, 2.5);
          pushToast('info', `${lang === 'zh' ? '已定位到坐标' : 'Flew to'} (${x}, ${z})`);
        }}
        onToggleRelief={() => {
          if (hasHeightLayer) {
            setMode((m) => (m === 'biome.relief' ? 'biome.block' : 'biome.relief'));
          }
        }}
        onSetMeasureMode={(m) => {
          setMeasureMode(m);
          setMeasurePoints([]);
        }}
        onUndoMeasurePoint={() => setMeasurePoints((prev) => prev.slice(0, -1))}
        onClearMeasure={() => {
          setMeasureMode('off');
          setMeasurePoints([]);
        }}
        onExportMeasuredArea={() => {
          if (measurePoints.length < 3) return;
          const xs = measurePoints.map((p) => p.x);
          const zs = measurePoints.map((p) => p.z);
          setRegionExportBounds({
            minX: Math.min(...xs),
            maxX: Math.max(...xs),
            minZ: Math.min(...zs),
            maxZ: Math.max(...zs),
          });
          setRegionExportOpen(true);
        }}
        onOpenRegionExport={() => {
          const b = engineRef.current?.getViewportBounds() ?? {
            minX: -1024,
            minZ: -1024,
            maxX: 1024,
            maxZ: 1024,
          };
          setRegionExportBounds(b);
          setRegionExportOpen(true);
        }}
        onScreenshot={handleScreenshot}
        contextMenu={contextMenu}
        onCloseContext={() => setContextMenu(null)}
        onCopyTp={handleCopyTp}
        onOpenWaypointModal={(x, z, label) => {
          setWaypointDraft({ open: true, x, z, label });
        }}
        onClearWaypoints={() => {
          persistWaypoints([]);
          pushToast('info', lang === 'zh' ? '已清空当前维度标点' : 'Cleared waypoints');
        }}
        onHighlightBiome={(idx) => {
          setHighlightedBiomes(new Set([idx]));
          setDockTab('layers');
        }}
        onStartMeasureAt={(m, x, z) => {
          setMeasureMode(m);
          setMeasurePoints([{ x, z }]);
        }}
      />

      {/* Custom Icon Waypoint Creator Modal */}
      <WaypointModal
        open={waypointDraft.open}
        onClose={() => setWaypointDraft((w) => ({ ...w, open: false }))}
        lang={lang}
        initialX={waypointDraft.x}
        initialZ={waypointDraft.z}
        initialLabel={waypointDraft.label}
        onSave={(wp) => {
          persistWaypoints([...waypoints, { id: `${Date.now()}`, ...wp }]);
          pushToast('success', `${lang === 'zh' ? '已添加图标标点' : 'Added waypoint'}: ${wp.label}`);
        }}
      />

      {/* Region Biomes & Structures Export Studio */}
      <RegionExportModal
        open={regionExportOpen}
        onClose={() => setRegionExportOpen(false)}
        lang={lang}
        world={world}
        dimSpec={dimSpec}
        biomes={profile?.biomes ?? []}
        spawn={spawn}
        waypoints={waypoints}
        yLevel={yLevel}
        enabledStructures={enabledStructures}
        structureStage={structureStage}
        initialBounds={regionExportBounds}
        getViewportBounds={() =>
          engineRef.current?.getViewportBounds() ?? {
            minX: -1024,
            minZ: -1024,
            maxX: 1024,
            maxZ: 1024,
          }
        }
        onFlyTo={(x, z) => engineRef.current?.flyTo(x, z, 2.5)}
        onCopyTp={handleCopyTp}
        onToast={pushToast}
      />

      {/* Unified Settings & Data Center Modal */}
      <SettingsModal
        open={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        lang={lang}
        settings={settings}
        onUpdateSettings={updateSettings}
        cacheStats={engineRef.current?.tileCache.getStats() ?? { count: 0, bytes: 0, inflight: 0 }}
        onClearCache={() => {
          engineRef.current?.clearGpu();
          pushToast('info', lang === 'zh' ? '已清空前端瓦片与显存缓存' : 'Cleared tile & GPU cache');
        }}
        importedSeeds={importedSeeds}
        onSetImportedSeeds={(items) => {
          setImportedSeeds(items);
          saveImportedSeeds(items);
        }}
        onJumpSeed={(s) => {
          setSeed(s);
          setWitnesses([]);
          lastStructQueryKeyRef.current = '';
          pushToast('success', `${lang === 'zh' ? '已切换至种子' : 'Switched to seed'} ${s}`);
        }}
        onAddSeedsToBookmarks={(items) => {
          const existing = new Set(bookmarks.map((b) => b.seed));
          const added: SavedSeed[] = items
            .filter((i) => !existing.has(i.seed))
            .map((i) => ({
              seed: i.seed,
              label: i.note || `Imported · ${profile?.javaVersion || ''}`,
              profileId,
              savedAt: Date.now(),
            }));
          const next = [...added, ...bookmarks];
          setBookmarks(next);
          try {
            localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
          } catch {}
          pushToast(
            'success',
            lang === 'zh' ? `已批量收藏 ${added.length} 个新种子` : `Bookmarked ${added.length} new seeds`
          );
        }}
        onReloadWorkspaceFromStorage={() => {
          setBookmarks(loadBookmarks());
          setImportedSeeds(loadImportedSeeds());
          try {
            const raw = localStorage.getItem(`${WAYPOINTS_PREFIX}${seed}_${dimension}`);
            setWaypoints(raw ? (JSON.parse(raw) as Waypoint[]) : []);
          } catch {}
        }}
        onToast={pushToast}
      />

      {/* Engine Info & Shortcuts Modal */}
      <EngineModal
        open={engineModalOpen}
        onClose={() => setEngineModalOpen(false)}
        lang={lang}
        meta={meta}
        profile={profile}
        rendererKind={engineRef.current?.rendererKind ?? 'webgl2'}
        cacheStats={engineRef.current?.tileCache.getStats() ?? { count: 0, bytes: 0, inflight: 0 }}
      />

      {/* Toast Notifications */}
      <ToastHost toasts={toasts} />
    </div>
  );
}
