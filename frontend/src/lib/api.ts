import type {
  DecodedTile,
  Dim,
  ErrorBody,
  FilterExpr,
  Job,
  JobsListResponse,
  MetaResponse,
  ProfileDetail,
  RegionExportRequest,
  RegionExportResponse,
  ResultsDeltaEvent,
  ResultsPageResponse,
  SamplePoint,
  SamplesResponse,
  Seed,
  SpawnResponse,
  Stage,
  StructuresResponse,
  TileEncoding,
  WorldHandle,
} from '../types/api';

let authToken: string | null = null;

/**
 * Reads optional Bearer token passed in URL fragment `#token=...` by the desktop shell
 * and immediately strips it from window.location.hash so it stays memory-only.
 */
export function initAuthFromHash(): void {
  const hash = window.location.hash;
  if (!hash) return;
  const params = new URLSearchParams(hash.slice(1));
  const token = params.get('token');
  if (token) {
    authToken = token;
    params.delete('token');
    const rest = params.toString();
    const nextUrl = window.location.pathname + window.location.search + (rest ? `#${rest}` : '');
    window.history.replaceState(null, '', nextUrl);
  }
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  return headers;
}

export class ApiError extends Error {
  status: number;
  body?: ErrorBody;

  constructor(status: number, message: string, body?: ErrorBody) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...getAuthHeaders(),
    ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    ...((init?.headers as Record<string, string>) || {}),
  };

  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let body: ErrorBody | undefined;
    try {
      const parsed = await res.json();
      body = parsed?.error;
    } catch {
      // ignore non-json error bodies
    }
    throw new ApiError(res.status, body?.message || `HTTP ${res.status}`, body);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export function decodeCbt1Tile(buf: ArrayBuffer, etag?: string): DecodedTile {
  if (buf.byteLength < 16) {
    throw new Error(`CBT1 tile truncated: ${buf.byteLength} bytes`);
  }
  const view = new DataView(buf);
  const magic =
    String.fromCharCode(view.getUint8(0)) +
    String.fromCharCode(view.getUint8(1)) +
    String.fromCharCode(view.getUint8(2)) +
    String.fromCharCode(view.getUint8(3));
  if (magic !== 'CBT1') {
    throw new Error(`Invalid tile magic: ${magic}`);
  }
  const formatVersion = view.getUint8(4);
  if (formatVersion !== 1) {
    throw new Error(`Unsupported CBT1 version: ${formatVersion}`);
  }
  const encoding = view.getUint8(5) as TileEncoding;
  const flags = view.getUint16(6, true);
  const width = view.getUint16(8, true);
  const height = view.getUint16(10, true);
  const valueBytes = view.getUint32(12, true);

  const elemSize = encoding === 1 ? 2 : encoding === 2 || encoding === 3 ? 4 : 0;
  if (!elemSize) {
    throw new Error(`Unknown CBT1 encoding: ${encoding}`);
  }
  const expectedValueBytes = width * height * elemSize;
  if (valueBytes !== expectedValueBytes) {
    throw new Error(`CBT1 valueBytes mismatch: got ${valueBytes}, expected ${expectedValueBytes}`);
  }

  const hasValidity = (flags & 1) !== 0;
  const validityBytes = hasValidity ? Math.ceil((width * height) / 8) : 0;
  const expectedTotal = 16 + valueBytes + validityBytes;
  if (buf.byteLength !== expectedTotal) {
    throw new Error(`CBT1 total byte length mismatch: got ${buf.byteLength}, expected ${expectedTotal}`);
  }

  const result: DecodedTile = {
    formatVersion,
    encoding,
    flags,
    width,
    height,
    etag,
  };

  if (encoding === 1) {
    result.u16 = new Uint16Array(buf, 16, width * height);
  } else if (encoding === 2) {
    result.i32 = new Int32Array(buf, 16, width * height);
  } else {
    result.f32 = new Float32Array(buf, 16, width * height);
  }

  if (hasValidity) {
    result.validity = new Uint8Array(buf, 16 + valueBytes, validityBytes);
  }

  return result;
}

export function isTilePixelValid(tile: DecodedTile, idx: number): boolean {
  if (!tile.validity) return true;
  return ((tile.validity[idx >> 3] >> (idx & 7)) & 1) === 1;
}

export const api = {
  getMeta(): Promise<MetaResponse> {
    return requestJson<MetaResponse>('/v1/meta');
  },

  getProfile(profileId: string): Promise<ProfileDetail> {
    return requestJson<ProfileDetail>(`/v1/profiles/${encodeURIComponent(profileId)}`);
  },

  createWorld(profileId: string, seed: Seed, dimension: Dim): Promise<WorldHandle> {
    return requestJson<WorldHandle>('/v1/worlds', {
      method: 'POST',
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        profileId,
        seed,
        dimension,
      }),
    });
  },

  deleteWorld(worldId: string): Promise<void> {
    return requestJson<void>(`/v1/worlds/${encodeURIComponent(worldId)}`, {
      method: 'DELETE',
    });
  },

  getSpawn(worldId: string, signal?: AbortSignal): Promise<SpawnResponse> {
    return requestJson<SpawnResponse>(`/v1/worlds/${encodeURIComponent(worldId)}/spawn`, {
      signal,
    });
  },

  samplePoints(
    worldId: string,
    points: SamplePoint[],
    layers: string[],
    signal?: AbortSignal
  ): Promise<SamplesResponse> {
    return requestJson<SamplesResponse>(`/v1/worlds/${encodeURIComponent(worldId)}/samples`, {
      method: 'POST',
      body: JSON.stringify({ points, layers }),
      signal,
    });
  },

  getStructures(
    worldId: string,
    params: {
      minX: number;
      minZ: number;
      maxX: number;
      maxZ: number;
      types: string[];
      stage: Stage;
      limit?: number;
      cursor?: string;
    },
    signal?: AbortSignal
  ): Promise<StructuresResponse> {
    const qs = new URLSearchParams({
      minX: String(Math.floor(params.minX)),
      minZ: String(Math.floor(params.minZ)),
      maxX: String(Math.ceil(params.maxX)),
      maxZ: String(Math.ceil(params.maxZ)),
      types: params.types.join(','),
      stage: params.stage,
      limit: String(params.limit ?? 500),
    });
    if (params.cursor) qs.set('cursor', params.cursor);
    return requestJson<StructuresResponse>(
      `/v1/worlds/${encodeURIComponent(worldId)}/structures?${qs.toString()}`,
      { signal }
    );
  },

  async fetchTile(
    worldId: string,
    layerId: string,
    lod: number,
    tx: number,
    tz: number,
    y: number,
    signal?: AbortSignal
  ): Promise<DecodedTile> {
    const url = `/v1/worlds/${encodeURIComponent(worldId)}/tiles/${encodeURIComponent(layerId)}/${lod}/${tx}/${tz}?y=${Math.trunc(y)}`;
    const res = await fetch(url, {
      headers: getAuthHeaders(),
      signal,
    });
    if (!res.ok) {
      throw new ApiError(res.status, `Tile HTTP ${res.status}`);
    }
    const buf = await res.arrayBuffer();
    const etag = res.headers.get('ETag') || undefined;
    return decodeCbt1Tile(buf, etag);
  },

  async exportRegionJson(
    worldId: string,
    payload: Omit<RegionExportRequest, 'format'>
  ): Promise<RegionExportResponse> {
    return requestJson<RegionExportResponse>(
      `/v1/worlds/${encodeURIComponent(worldId)}/region-export`,
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, format: 'json' }),
      }
    );
  },

  async exportRegionCsv(
    worldId: string,
    payload: Omit<RegionExportRequest, 'format'>
  ): Promise<Blob> {
    const res = await fetch(
      `/v1/worlds/${encodeURIComponent(worldId)}/region-export`,
      {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...payload, format: 'csv' }),
      }
    );
    if (!res.ok) {
      throw new ApiError(res.status, `Region Export CSV HTTP ${res.status}`);
    }
    return await res.blob();
  },

  // Jobs API
  createJob(payload: {
    profileId: string;
    seedRange: { first: Seed; last: Seed };
    filter: FilterExpr;
    workers?: number;
  }): Promise<Job> {
    return requestJson<Job>('/v1/jobs', {
      method: 'POST',
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        profileId: payload.profileId,
        seedRange: payload.seedRange,
        filterVersion: 1,
        filter: payload.filter,
        ...(payload.workers ? { workers: payload.workers } : {}),
      }),
    });
  },

  listJobs(limit = 20): Promise<JobsListResponse> {
    return requestJson<JobsListResponse>(`/v1/jobs?limit=${limit}`);
  },

  getJob(jobId: string): Promise<Job> {
    return requestJson<Job>(`/v1/jobs/${encodeURIComponent(jobId)}`);
  },

  jobAction(jobId: string, action: 'pause' | 'resume' | 'cancel'): Promise<Job> {
    return requestJson<Job>(`/v1/jobs/${encodeURIComponent(jobId)}/actions`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  },

  getJobResults(
    jobId: string,
    kind: 'match' | 'unknown' = 'match',
    limit = 100,
    cursor?: string
  ): Promise<ResultsPageResponse> {
    const qs = new URLSearchParams({ kind, limit: String(limit) });
    if (cursor) qs.set('cursor', cursor);
    return requestJson<ResultsPageResponse>(
      `/v1/jobs/${encodeURIComponent(jobId)}/results?${qs.toString()}`
    );
  },

  async exportJobResults(
    jobId: string,
    format: 'ndjson' | 'csv',
    kind: 'match' | 'unknown',
    snapshotSeq: string
  ): Promise<Blob> {
    const qs = new URLSearchParams({ format, kind, snapshotSeq });
    const res = await fetch(
      `/v1/jobs/${encodeURIComponent(jobId)}/export?${qs.toString()}`,
      { headers: getAuthHeaders() }
    );
    if (!res.ok) {
      throw new ApiError(res.status, `Export HTTP ${res.status}`);
    }
    return await res.blob();
  },

  /**
   * Subscribes to Job SSE via authenticated fetch stream, handling Last-Event-ID and 410 cursor recovery.
   */
  subscribeJobEvents(
    jobId: string,
    handlers: {
      onJob: (job: Job) => void;
      onResults: (delta: ResultsDeltaEvent) => void;
      onError?: (err: unknown) => void;
      onOpen?: () => void;
    },
    initialLastEventId?: string
  ): () => void {
    const controller = new AbortController();
    let lastId = initialLastEventId && initialLastEventId !== '0' ? initialLastEventId : undefined;
    let active = true;

    const run = async () => {
      let backoffMs = 500;
      while (active && !controller.signal.aborted) {
        try {
          const headers: Record<string, string> = {
            ...getAuthHeaders(),
            Accept: 'text/event-stream',
          };
          if (lastId) {
            headers['Last-Event-ID'] = lastId;
          }

          const res = await fetch(`/v1/jobs/${encodeURIComponent(jobId)}/events`, {
            headers,
            signal: controller.signal,
          });

          if (res.status === 410) {
            // Cursor expired: resync snapshot & reconnect from latest event ID
            const snap = await api.getJob(jobId);
            handlers.onJob(snap);
            lastId = snap.lastEventId !== '0' ? snap.lastEventId : undefined;
            continue;
          }

          if (!res.ok || !res.body) {
            throw new ApiError(res.status, `SSE HTTP ${res.status}`);
          }

          backoffMs = 500;
          handlers.onOpen?.();

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let eventType = 'message';
          let eventId = '';
          let dataLines: string[] = [];

          while (active && !controller.signal.aborted) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? '';

            for (const line of lines) {
              if (line === '') {
                if (dataLines.length > 0) {
                  const rawData = dataLines.join('\n');
                  if (eventId) {
                    lastId = eventId;
                  }
                  try {
                    const parsed = JSON.parse(rawData);
                    if (eventType === 'progress' || eventType === 'state') {
                      handlers.onJob(parsed as Job);
                    } else if (eventType === 'results') {
                      handlers.onResults(parsed as ResultsDeltaEvent);
                    }
                  } catch {
                    // ignore malformed data chunk
                  }
                }
                eventType = 'message';
                eventId = '';
                dataLines = [];
              } else if (line.startsWith(':')) {
                // heartbeat comment
              } else if (line.startsWith('event:')) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith('id:')) {
                eventId = line.slice(3).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trimStart());
              }
            }
          }
        } catch (err) {
          if (controller.signal.aborted || !active) break;
          handlers.onError?.(err);
          await new Promise((r) => setTimeout(r, backoffMs));
          backoffMs = Math.min(backoffMs * 2, 5000);
        }
      }
    };

    void run();

    return () => {
      active = false;
      controller.abort();
    };
  },
};
