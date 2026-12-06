import type { DecodedTile } from '../types/api';
import { api } from './api';

export interface TileKeyParts {
  worldId: string;
  layerId: string;
  lod: number;
  tx: number;
  tz: number;
  y: number;
}

export function makeTileKey(k: TileKeyParts): string {
  // height.estimate is Y-invariant in cache
  const effectiveY = k.layerId === 'height.estimate' ? 64 : k.y;
  return `${k.worldId}|${k.layerId}|${k.lod}|${k.tx}|${k.tz}|${effectiveY}`;
}

interface CacheEntry {
  key: string;
  parts: TileKeyParts;
  tile: DecodedTile;
  bytes: number;
  lastUsed: number;
  loadedAt: number;
}

export interface FallbackChild {
  tile: DecodedTile;
  key: string;
  lodDelta: number;
  // Sub-quadrant position inside the requested coarser tile [0..div-1]
  subX: number;
  subZ: number;
  div: number;
}

export class TileCacheManager {
  private cache = new Map<string, CacheEntry>();
  private inflight = new Map<string, { ctrl: AbortController; parts: TileKeyParts }>();
  private totalBytes = 0;
  private maxBytes: number;
  private generation = 0;
  private onTileReady: (key: string, parts: TileKeyParts, tile: DecodedTile) => void;
  private onTileEvicted?: (key: string) => void;

  constructor(
    maxBytes: number,
    onTileReady: (key: string, parts: TileKeyParts, tile: DecodedTile) => void,
    onTileEvicted?: (key: string) => void
  ) {
    this.maxBytes = maxBytes;
    this.onTileReady = onTileReady;
    this.onTileEvicted = onTileEvicted;
  }

  bumpGeneration(): number {
    this.generation += 1;
    for (const item of this.inflight.values()) {
      item.ctrl.abort();
    }
    this.inflight.clear();
    return this.generation;
  }

  clearAll(): void {
    this.bumpGeneration();
    for (const key of this.cache.keys()) {
      this.onTileEvicted?.(key);
    }
    this.cache.clear();
    this.totalBytes = 0;
  }

  getEntry(parts: TileKeyParts): { tile: DecodedTile; loadedAt: number } | undefined {
    const key = makeTileKey(parts);
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    entry.lastUsed = performance.now();
    this.cache.delete(key);
    this.cache.set(key, entry);
    return { tile: entry.tile, loadedAt: entry.loadedAt };
  }

  get(parts: TileKeyParts): DecodedTile | undefined {
    return this.getEntry(parts)?.tile;
  }

  /**
   * Finds a coarser parent tile (up to 5 LOD levels up) for flicker-free zoom-IN fallback.
   */
  findFallbackParent(parts: TileKeyParts): {
    tile: DecodedTile;
    key: string;
    lodDelta: number;
    subX: number;
    subZ: number;
  } | null {
    let tx = parts.tx;
    let tz = parts.tz;
    for (let d = 1; d <= 5; d++) {
      const parentLod = parts.lod + d;
      if (parentLod > 17) break;
      const ptx = Math.floor(tx / 2);
      const ptz = Math.floor(tz / 2);
      const candidate: TileKeyParts = {
        ...parts,
        lod: parentLod,
        tx: ptx,
        tz: ptz,
      };
      const tile = this.get(candidate);
      if (tile) {
        const scale = 1 << d;
        const subX = ((parts.tx % scale) + scale) % scale;
        const subZ = ((parts.tz % scale) + scale) % scale;
        return { tile, key: makeTileKey(candidate), lodDelta: d, subX, subZ };
      }
      tx = ptx;
      tz = ptz;
    }
    return null;
  }

  /**
   * Finds finer cached child tiles (1 or 2 LOD levels deeper) for flicker-free zoom-OUT fallback!
   */
  findFallbackChildren(parts: TileKeyParts): FallbackChild[] {
    for (const d of [1, 2]) {
      const childLod = parts.lod - d;
      if (childLod < 0) break;
      const div = 1 << d;
      const found: FallbackChild[] = [];
      for (let dz = 0; dz < div; dz++) {
        for (let dx = 0; dx < div; dx++) {
          const childParts: TileKeyParts = {
            ...parts,
            lod: childLod,
            tx: parts.tx * div + dx,
            tz: parts.tz * div + dz,
          };
          const tile = this.get(childParts);
          if (tile) {
            found.push({
              tile,
              key: makeTileKey(childParts),
              lodDelta: d,
              subX: dx,
              subZ: dz,
              div,
            });
          }
        }
      }
      if (found.length > 0) {
        return found;
      }
    }
    return [];
  }

  request(parts: TileKeyParts): void {
    const key = makeTileKey(parts);
    if (this.cache.has(key) || this.inflight.has(key)) return;

    const gen = this.generation;
    const ctrl = new AbortController();
    this.inflight.set(key, { ctrl, parts });

    api
      .fetchTile(parts.worldId, parts.layerId, parts.lod, parts.tx, parts.tz, parts.y, ctrl.signal)
      .then((tile) => {
        this.inflight.delete(key);
        if (gen !== this.generation) return;

        const now = performance.now();
        const elemBytes = tile.encoding === 1 ? 2 : 4;
        const bytes = tile.width * tile.height * elemBytes + (tile.validity?.byteLength ?? 0);
        this.cache.set(key, {
          key,
          parts,
          tile,
          bytes,
          lastUsed: now,
          loadedAt: now,
        });
        this.totalBytes += bytes;
        this.evictIfNeeded();
        this.onTileReady(key, parts, tile);
      })
      .catch((err) => {
        this.inflight.delete(key);
        if ((err as Error)?.name === 'AbortError') return;
      });
  }

  /**
   * Gentle inflight pruning: keeps adjacent LOD tiles that are already nearly finished
   * when zooming smoothly, only aborting far-off or excess inflight requests.
   */
  pruneInflight(keepKeys: Set<string>, currentLod: number): void {
    if (this.inflight.size <= 16) {
      // Allow nearby LOD tiles to complete so cache warms smoothly without flicker
      for (const [key, item] of this.inflight.entries()) {
        if (!keepKeys.has(key) && Math.abs(item.parts.lod - currentLod) > 1) {
          item.ctrl.abort();
          this.inflight.delete(key);
        }
      }
      return;
    }
    for (const [key, item] of this.inflight.entries()) {
      if (!keepKeys.has(key)) {
        item.ctrl.abort();
        this.inflight.delete(key);
      }
    }
  }

  public setMaxBytes(nextMaxBytes: number): void {
    this.maxBytes = Math.max(32 * 1024 * 1024, nextMaxBytes);
    this.evictIfNeeded();
  }

  getStats(): { count: number; bytes: number; inflight: number } {
    return {
      count: this.cache.size,
      bytes: this.totalBytes,
      inflight: this.inflight.size,
    };
  }

  private evictIfNeeded(): void {
    const now = performance.now();
    while (this.totalBytes > this.maxBytes && this.cache.size > 32) {
      let evicted = false;
      for (const [key, entry] of this.cache.entries()) {
        // Protect tiles touched within the last 3s during active zoom/pan
        if (now - entry.lastUsed < 3000 && this.totalBytes < this.maxBytes * 1.25) {
          continue;
        }
        this.totalBytes -= entry.bytes;
        this.cache.delete(key);
        this.onTileEvicted?.(key);
        evicted = true;
        break;
      }
      if (!evicted) {
        const oldestKey = this.cache.keys().next().value;
        if (!oldestKey) break;
        const entry = this.cache.get(oldestKey);
        if (entry) {
          this.totalBytes -= entry.bytes;
          this.cache.delete(oldestKey);
          this.onTileEvicted?.(oldestKey);
        }
      }
    }
  }
}
