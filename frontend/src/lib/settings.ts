import { parseSeedInput } from './seed';

export type ThemeId = 'emerald' | 'cobalt' | 'amber' | 'crimson' | 'violet' | 'light';

export interface StudioSettings {
  theme: ThemeId;
  fpsLimit: 0 | 30 | 60 | 120; // 0 = unlimited
  cacheLimitMb: 256 | 512 | 1024 | 2048 | 4096;
  hideVariantBiomes: boolean;
}

export interface ImportedSeedItem {
  seed: string;
  note?: string;
}

export const THEME_PRESETS: { id: ThemeId; zh: string; en: string; swatch: string; isLight?: boolean }[] = [
  { id: 'emerald', zh: '翡翠暗夜', en: 'Obsidian Emerald', swatch: '#34d399' },
  { id: 'cobalt', zh: '深海靛蓝', en: 'Midnight Cobalt', swatch: '#38bdf8' },
  { id: 'amber', zh: '鎏金琥珀', en: 'Royal Amber', swatch: '#fbbf24' },
  { id: 'crimson', zh: '绯红熔岩', en: 'Crimson Forge', swatch: '#fb7185' },
  { id: 'violet', zh: '极光紫罗兰', en: 'Aurora Violet', swatch: '#a78bfa' },
  { id: 'light', zh: '制图明亮', en: 'Cartographic Light', swatch: '#0f766e', isLight: true },
];

const SETTINGS_KEY = 'cubiomes_studio_settings_v3';
const IMPORTED_SEEDS_KEY = 'cubiomes_studio_imported_seeds_v3';
export const BOOKMARKS_KEY = 'cubiomes_studio_bookmarks_v1';
export const WAYPOINTS_PREFIX = 'cubiomes_studio_wp_v2_';

export const DEFAULT_SETTINGS: StudioSettings = {
  theme: 'emerald',
  fpsLimit: 0,
  cacheLimitMb: 512,
  hideVariantBiomes: false,
};

export function loadSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<StudioSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: StudioSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {}
}

export function loadImportedSeeds(): ImportedSeedItem[] {
  try {
    const raw = localStorage.getItem(IMPORTED_SEEDS_KEY);
    return raw ? (JSON.parse(raw) as ImportedSeedItem[]) : [];
  } catch {
    return [];
  }
}

export function saveImportedSeeds(items: ImportedSeedItem[]): void {
  try {
    localStorage.setItem(IMPORTED_SEEDS_KEY, JSON.stringify(items.slice(0, 2000)));
  } catch {}
}

/**
 * Parses a pasted or uploaded seed list (.txt / .csv / .ndjson).
 * Supports Cubiomes Studio exported NDJSON/CSV, plain newline/comma seeds, or text seeds.
 */
export function parseSeedListText(rawText: string): ImportedSeedItem[] {
  const seen = new Set<string>();
  const out: ImportedSeedItem[] = [];
  const lines = rawText.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    // Skip CSV header
    if (/^seq,seed,kind/i.test(line) || /^seed\b/i.test(line)) continue;

    // 1. Try NDJSON object line
    if (line.startsWith('{') && line.endsWith('}')) {
      try {
        const obj = JSON.parse(line) as { seed?: string | number; label?: string; kind?: string };
        if (obj.seed !== undefined && obj.seed !== null) {
          const p = parseSeedInput(String(obj.seed));
          if (p.valid && !seen.has(p.seed)) {
            seen.add(p.seed);
            out.push({ seed: p.seed, note: obj.label || obj.kind });
            continue;
          }
        }
      } catch {
        // fall through
      }
    }

    // 2. Try CSV row (seq,seed,kind,... or seed,note)
    if (line.includes(',')) {
      const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      // Cubiomes CSV has seed in column 1 when col 0 is numeric seq
      const candidate =
        cols.length >= 3 && /^\d+$/.test(cols[0]) && /^-?\d+$/.test(cols[1])
          ? cols[1]
          : cols[0];
      const p = parseSeedInput(candidate);
      if (p.valid && !seen.has(p.seed)) {
        seen.add(p.seed);
        const note = cols.length >= 2 && candidate === cols[0] ? cols[1] : undefined;
        out.push({ seed: p.seed, note });
        continue;
      }
    }

    // 3. Plain seed or text seed (optional inline comment after whitespace/tab)
    const token = line.split(/\s+/)[0];
    const p = parseSeedInput(token);
    if (p.valid && !seen.has(p.seed)) {
      seen.add(p.seed);
      const rest = line.slice(token.length).trim();
      out.push({ seed: p.seed, note: rest || (p.wasTextHash ? token : undefined) });
    }
  }

  return out;
}

export interface WorkspaceSnapshot {
  version: 3;
  exportedAt: string;
  settings: StudioSettings;
  bookmarks: unknown[];
  importedSeeds: ImportedSeedItem[];
  waypointsByKey: Record<string, unknown[]>;
}

export function exportWorkspaceSnapshot(settings: StudioSettings): WorkspaceSnapshot {
  const waypointsByKey: Record<string, unknown[]> = {};
  let bookmarks: unknown[] = [];
  try {
    const bm = localStorage.getItem(BOOKMARKS_KEY);
    if (bm) bookmarks = JSON.parse(bm) as unknown[];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(WAYPOINTS_PREFIX)) {
        const val = localStorage.getItem(k);
        if (val) waypointsByKey[k] = JSON.parse(val) as unknown[];
      }
    }
  } catch {}

  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    settings,
    bookmarks,
    importedSeeds: loadImportedSeeds(),
    waypointsByKey,
  };
}

export function importWorkspaceSnapshot(rawJson: string): {
  settings: StudioSettings;
  bookmarksCount: number;
  waypointsCount: number;
  importedSeedsCount: number;
} {
  const data = JSON.parse(rawJson) as Partial<WorkspaceSnapshot>;
  const settings: StudioSettings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  saveSettings(settings);

  let bookmarksCount = 0;
  if (Array.isArray(data.bookmarks)) {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(data.bookmarks));
    bookmarksCount = data.bookmarks.length;
  }

  let importedSeedsCount = 0;
  if (Array.isArray(data.importedSeeds)) {
    saveImportedSeeds(data.importedSeeds);
    importedSeedsCount = data.importedSeeds.length;
  }

  let waypointsCount = 0;
  if (data.waypointsByKey && typeof data.waypointsByKey === 'object') {
    for (const [k, list] of Object.entries(data.waypointsByKey)) {
      if (k.startsWith(WAYPOINTS_PREFIX) && Array.isArray(list)) {
        localStorage.setItem(k, JSON.stringify(list));
        waypointsCount += list.length;
      }
    }
  }

  return { settings, bookmarksCount, waypointsCount, importedSeedsCount };
}
