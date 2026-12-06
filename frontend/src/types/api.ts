export type Seed = string; // Canonical decimal int64 string
export type Count = string; // Canonical unsigned decimal string
export type Dim = 'minecraft:overworld' | 'minecraft:the_nether' | 'minecraft:the_end' | string;
export type Proof = 'upstreamCompared' | 'vanillaCompared' | 'estimate' | 'experimental';
export type Stage = 'candidate' | 'biomeViable' | 'terrainEstimate' | 'vanillaStart';

export interface ProfileSummary {
  profileId: string;
  javaVersion: string;
  presetId: string;
  packHash: string;
  verifiedFeatures: string[];
}

export interface MetaResponse {
  apiMajor: number;
  engineBuild: string;
  upstreamSha: string;
  simdDetected: string[];
  simdSelected: string;
  logicalCpus: number;
  schemas: {
    filter: number;
    tile: number;
    event: number;
  };
  profiles: ProfileSummary[];
}

export interface LayerSpec {
  id: string;
  encoding: string;
  unit: string;
  proof: Proof;
}

export interface StructureSpec {
  id: string;
  stages: Stage[];
  anchorKind: string;
  proof: Proof;
}

export interface DimensionSpec {
  id: Dim;
  minY: number;
  maxYExclusive: number;
  layers: LayerSpec[];
  structures: StructureSpec[];
  spawnProof: Proof | null;
}

export interface BiomeEntry {
  index: number;
  id: string;
  colorRgb: string;
}

export interface ProfileDetail {
  profileId: string;
  javaVersion: string;
  presetId: string;
  packHash: string;
  rulesHash: string;
  dimensions: DimensionSpec[];
  biomes: BiomeEntry[];
  filterVersion: number;
}

export interface WorldHandle {
  worldId: string;
  profileId: string;
  rulesHash: string;
  seed: Seed;
  dimension: Dim;
}

export interface SpawnResponse {
  x: number;
  y: number | null;
  z: number;
  proof: Proof;
  method: string;
}

export interface SamplePoint {
  x: number;
  y: number;
  z: number;
}

export interface SampleRow {
  x: number;
  y: number;
  z: number;
  values: Record<string, number | null>;
}

export interface SamplesResponse {
  worldId: string;
  rows: SampleRow[];
}

export interface StructureRecord {
  key: string;
  type: string;
  dimension: Dim;
  x: number;
  y: number | null;
  z: number;
  anchorKind: string;
  stage: Stage;
  proof: Proof;
  variant?: string | null;
}

export interface StructuresResponse {
  items: StructureRecord[];
  nextCursor: string | null;
}

// CBT1 Binary Tile
export type TileEncoding = 1 | 2 | 3; // 1=u16, 2=i32, 3=f32

export interface DecodedTile {
  formatVersion: number;
  encoding: TileEncoding;
  flags: number;
  width: number;
  height: number;
  u16?: Uint16Array;
  i32?: Int32Array;
  f32?: Float32Array;
  validity?: Uint8Array;
  etag?: string;
}

// Search Filter Expressions
export type Anchor =
  | { kind: 'point'; x: number; z: number }
  | { kind: 'spawn'; method: 'estimate' };

export type FilterExpr =
  | { op: 'all' | 'any'; args: FilterExpr[] }
  | { op: 'not'; arg: FilterExpr }
  | {
      op: 'biomeAt';
      id: string;
      dimension: Dim;
      at: { x: number; y: number; z: number };
      space: 'block' | 'quart';
      oneOf: string[];
    }
  | {
      op: 'biomeInArea';
      id: string;
      dimension: Dim;
      center: Anchor;
      radius: number;
      y: number;
      step?: number;
      space?: 'block' | 'quart';
      oneOf: string[];
    }
  | {
      op: 'structureCount';
      id: string;
      dimension: Dim;
      types: string[];
      center: Anchor;
      radius: number;
      min: number;
      stage: Stage;
    }
  | {
      op: 'structureCluster';
      id: string;
      dimension: Dim;
      type: string;
      center: Anchor;
      radius: number;
      count: number;
      maxPairDistance: number;
      stage: Stage;
    };

export interface ErrorBody {
  code: string;
  message: string;
  field: string | null;
  retryable: boolean;
}

export type JobState =
  | 'queued'
  | 'running'
  | 'pausing'
  | 'paused'
  | 'cancelling'
  | 'cancelled'
  | 'completed'
  | 'failed';

export interface Job {
  jobId: string;
  profileId: string;
  rulesHash: string;
  engineBuild: string;
  state: JobState;
  seedRange: { first: Seed; last: Seed };
  checked: Count;
  total: Count;
  matches: Count;
  unknown: Count;
  seedsPerSec: number;
  lastEventId: Count;
  error: ErrorBody | null;
}

export interface JobsListResponse {
  items: Job[];
  nextCursor: string | null;
}

export interface Witness {
  leafId: string;
  dimension: Dim;
  proof: Proof;
  stage: Stage | null;
  points: { x: number; y: number | null; z: number }[];
  structures: StructureRecord[];
  reason: string | null;
}

export interface SearchResult {
  seq: Count;
  seed: Seed;
  kind: 'match' | 'unknown';
  profileId: string;
  rulesHash: string;
  witnesses: Witness[];
}

export interface ResultsPageResponse {
  items: SearchResult[];
  nextCursor: string | null;
  snapshotSeq: Count;
}

export interface ResultsDeltaEvent {
  jobId: string;
  throughSeq: Count;
  addedMatches: Count;
  addedUnknown: Count;
}

export interface RegionExportRequest {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  y: number;
  step: 4 | 8 | 16 | 32 | 64;
  includeBiomes: boolean;
  includeBiomeGrid: boolean;
  includeHeightGrid?: boolean;
  structureTypes: string[];
  structureStage: Stage;
  format: 'json' | 'csv';
}

export interface RegionBiomeStat {
  index: number;
  id: string;
  colorRgb: string;
  samples: number;
  percent: number;
  sampleX: number;
  sampleZ: number;
}

export interface RegionStructureItem extends StructureRecord {
  distanceFromCenter: number;
}

export interface RegionExportResponse {
  worldId: string;
  seed: Seed;
  profileId: string;
  dimension: Dim;
  bounds: {
    minX: number;
    minZ: number;
    maxX: number;
    maxZ: number;
    y: number;
    step: number;
  };
  spawn: { x: number; y: number | null; z: number } | null;
  totalSamples: number;
  biomeStats: RegionBiomeStat[];
  structures: RegionStructureItem[];
  biomeGrid: {
    width: number;
    height: number;
    step: number;
    indices: number[];
  } | null;
  heightGrid?: {
    width: number;
    height: number;
    step: number;
    values: number[];
  } | null;
}

export type Lang = 'zh' | 'en';
