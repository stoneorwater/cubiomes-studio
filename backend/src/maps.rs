use crate::{
    common::*,
    engine::{Engine, Era, Profile},
    filter::{check_types, Context},
    App,
};
use axum::{
    body::Bytes,
    extract::{Path, RawQuery, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{atomic::AtomicBool, Arc},
};
use tokio::sync::watch;
use uuid::Uuid;
pub mod region;

#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Create {
    request_id: Uuid,
    profile_id: String,
    seed: String,
    dimension: String,
}
#[derive(Clone)]
pub struct World {
    req: Create,
    id: String,
    seed: i64,
    d: i32,
}
impl World {
    fn info(&self, p: &crate::engine::Profile) -> Value {
        json!({"worldId":self.id,"profileId":p.id,"rulesHash":p.rules,"seed":self.req.seed,"dimension":self.req.dimension})
    }
}
#[derive(Default)]
pub struct Worlds {
    by_id: HashMap<String, World>,
    by_request: HashMap<Uuid, String>,
}
pub async fn create(State(a): State<App>, b: Bytes) -> R<impl IntoResponse> {
    let req: Create = parse(b)?;
    let p = a.profile(&req.profile_id)?;
    let n = seed(&req.seed)?;
    let d = p.era.dimension(&req.dimension)?;
    let mut worlds = a.worlds.lock().unwrap();
    if let Some(id) = worlds.by_request.get(&req.request_id) {
        let w = &worlds.by_id[id];
        if w.req != req {
            return Err(conflict("REQUEST_ID_CONFLICT"));
        }
        return Ok((StatusCode::CREATED, Json(w.info(&p))));
    }
    let id = Uuid::new_v4().to_string();
    worlds.by_request.insert(req.request_id, id.clone());
    let w = World {
        req,
        id: id.clone(),
        seed: n,
        d,
    };
    let info = w.info(&p);
    worlds.by_id.insert(id, w);
    Ok((StatusCode::CREATED, Json(info)))
}
pub async fn delete(State(a): State<App>, Path(id): Path<String>) -> R<StatusCode> {
    Uuid::parse_str(&id).map_err(|_| invalid("worldId"))?;
    let mut worlds = a.worlds.lock().unwrap();
    if let Some(w) = worlds.by_id.remove(&id) {
        worlds.by_request.remove(&w.req.request_id);
    }
    Ok(StatusCode::NO_CONTENT)
}
fn world(a: &App, id: &str) -> R<World> {
    a.worlds
        .lock()
        .unwrap()
        .by_id
        .get(id)
        .cloned()
        .ok_or_else(|| missing("worldId"))
}
pub async fn spawn(State(a): State<App>, Path(id): Path<String>) -> R<Json<Value>> {
    let w = world(&a, &id)?;
    if w.d != 0 {
        return Err(unsupported("spawn"));
    }
    let p = a.profile(&w.req.profile_id)?;
    let pos = a
        .compute(move || Ok(Engine::new(&p, 0, w.seed)?.spawn()))
        .await?;
    Ok(Json(
        json!({"x":pos.x,"z":pos.z,"y":null,"method":"estimate","proof":"estimate"}),
    ))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Samples {
    points: Vec<Point>,
    layers: Vec<String>,
}
pub async fn samples(State(a): State<App>, Path(id): Path<String>, b: Bytes) -> R<Json<Value>> {
    let req: Samples = parse(b)?;
    let w = world(&a, &id)?;
    let profile = a.profile(&w.req.profile_id)?;
    let avx = a.avx;
    if !(1..=256).contains(&req.points.len()) || !(1..=16).contains(&req.layers.len()) {
        return Err(invalid("points/layers"));
    }
    for p in &req.points {
        p.check(profile.era.heights(w.d))?
    }
    let ls = req
        .layers
        .iter()
        .map(|l| profile.era.layer(l, w.d))
        .collect::<R<Vec<_>>>()?;
    let rows = a
        .compute(move || {
            let mut g = Engine::new(&profile, w.d, w.seed)?;
            let mut rows: Vec<_> = req
                .points
                .iter()
                .map(|p| json!({"x":p.x,"y":p.y,"z":p.z,"values":{}}))
                .collect();
            for (l, name) in ls.into_iter().zip(req.layers) {
                for (r, v) in rows.iter_mut().zip(g.batch(l, &req.points, avx)) {
                    r["values"][&name] = if l == 8 {
                        json!(f32::from_bits(v as u32) as f64)
                    } else {
                        json!(v)
                    }
                }
            }
            Ok(rows)
        })
        .await?;
    Ok(Json(json!({"worldId":id,"rows":rows})))
}
pub async fn structures(
    State(a): State<App>,
    Path(id): Path<String>,
    RawQuery(raw): RawQuery,
) -> R<Json<Value>> {
    let q = Query::new(
        raw,
        &[
            "minX", "minZ", "maxX", "maxZ", "stage", "types", "limit", "cursor",
        ],
    )?;
    let w = world(&a, &id)?;
    let p = a.profile(&w.req.profile_id)?;
    let b = [
        q.int("minX")?,
        q.int("minZ")?,
        q.int("maxX")?,
        q.int("maxZ")?,
    ];
    for i in 0..2 {
        if !coord(b[i])
            || b[i + 2] > DOMAIN
            || !(1..=8192).contains(&(i64::from(b[i + 2]) - i64::from(b[i])))
        {
            return Err(invalid("bbox"));
        }
    }
    let mut names = q
        .get("types")?
        .split(',')
        .map(str::to_string)
        .collect::<Vec<_>>();
    names.sort();
    names.dedup();
    let stage = q.get("stage")?.to_owned();
    check_types(&p, w.d, &names, &stage)?;
    let scope = json!([id, b, names, stage]).to_string();
    let start = if let Some(c) = q.0.get("cursor") {
        usize::try_from(decode_cursor(c, &scope, 1)?[0]).map_err(|_| invalid("cursor"))?
    } else {
        0
    };
    let limit = q.limit()?;
    let avx = a.avx;
    let (items, more) = a
        .compute(move || {
            let stop = AtomicBool::new(false);
            let mut scratch = Default::default();
            let mut ctx = Context::new(&p, w.seed, avx, &stop, &mut scratch);
            let mut items = Vec::with_capacity(limit);
            let mut skip = start;
            // Names and each X strip are in the existing (type, x, z, key) order.
            // Stop at the first lookahead record, even on a maximum-size ore map.
            for name in &names {
                let span = p.types[name].span;
                let width = if (1..=32).contains(&span) {
                    8 * span
                } else {
                    b[2] - b[0]
                };
                for x in (b[0]..b[2]).step_by(width as usize) {
                    let strip = [x, b[1], (x + width).min(b[2]), b[3]];
                    let records = ctx.records(w.d, std::slice::from_ref(name), &stage, strip)?;
                    let skipped = skip.min(records.len());
                    skip -= skipped;
                    for row in records.into_iter().skip(skipped) {
                        if items.len() == limit {
                            return Ok((items, true));
                        }
                        items.push(row);
                    }
                }
            }
            if skip != 0 {
                return Err(invalid("cursor"));
            }
            Ok((items, false))
        })
        .await?;
    Ok(Json(
        json!({"items":items,"nextCursor":more.then(||cursor(&scope,&[(start + limit) as u128]))}),
    ))
}

#[derive(Clone)]
pub struct Tile {
    bytes: Bytes,
    tag: String,
}
type Shared = watch::Sender<Option<R<Tile>>>;
pub struct Tiles {
    cache: lru::LruCache<String, Tile>,
    cached_bytes: usize,
    budget: usize,
    pending: HashMap<String, Shared>,
}
impl Tiles {
    pub fn new(budget: usize) -> Self {
        Self {
            cache: lru::LruCache::unbounded(),
            cached_bytes: 0,
            budget,
            pending: HashMap::new(),
        }
    }
}
struct Grid {
    profile: Arc<Profile>,
    seed: i64,
    dim: i32,
    l: usize,
    step: i64,
    tx: i64,
    tz: i64,
    y: i32,
    avx: bool,
}
impl Grid {
    fn render(&self, watch: &Shared) -> R<Tile> {
        let mut vals = vec![0i32; 65536];
        let mut mask = vec![0u8; 8192];
        let mut valid = 0usize;
        let origin = |t: i64| i128::from(t) * 256 * i128::from(self.step);
        let xs = (0..256)
            .map(|i| origin(self.tx) + i * i128::from(self.step))
            .collect::<Vec<_>>();
        let zs = (0..256)
            .map(|j| origin(self.tz) + j * i128::from(self.step))
            .collect::<Vec<_>>();
        let range = |v: &[i128]| {
            v.partition_point(|i| *i < i128::from(-DOMAIN))
                ..v.partition_point(|i| *i < i128::from(DOMAIN))
        };
        let xr = range(&xs);
        let zr = range(&zs);
        if !xr.is_empty() && !zr.is_empty() {
            let mut g = Engine::new(&self.profile, self.dim, self.seed)?;
            let scale = if self.l == 1 { 4 } else { 1 };
            let legacy_rect = self.profile.era != Era::Modern && self.step <= scale * 4;
            if legacy_rect {
                // Generate the bounded source plane once. Several screen pixels
                // may share a quart, and higher LODs subsample this rectangle.
                let cell = |p: i128| (p as i32).div_euclid(scale as i32);
                let (x, z) = (cell(xs[xr.start]), cell(zs[zr.start]));
                let w = (cell(xs[xr.end - 1]) - x + 1) as usize;
                let h = (cell(zs[zr.end - 1]) - z + 1) as usize;
                let rect = g.rect(scale as i32, x, self.y.div_euclid(scale as i32), z, w, h)?;
                for j in zr.clone() {
                    for i in xr.clone() {
                        vals[j * 256 + i] =
                            rect[(cell(zs[j]) - z) as usize * w + (cell(xs[i]) - x) as usize];
                    }
                }
            }
            for j in zr.clone() {
                if watch.receiver_count() == 0 {
                    return Err(busy());
                }
                let base = j * 256 + xr.start;
                let w = xr.len();
                valid += w;
                for i in base..base + w {
                    mask[i >> 3] |= 1 << (i & 7);
                }
                if legacy_rect {
                    continue;
                }
                // Use upstream's exact block rectangle (including Voronoi halo) at LOD 0.
                // Small strips allow cancellation before finishing a whole tile.
                if self.l == 0 && self.step == 1 && self.dim == 0 {
                    let off = j - zr.start;
                    if off % 16 == 0 {
                        let h = (zr.end - j).min(16);
                        let rect = g.rect(1, xs[xr.start] as i32, self.y, zs[j] as i32, w, h)?;
                        for k in 0..h {
                            vals[base + k * 256..base + k * 256 + w]
                                .copy_from_slice(&rect[k * w..(k + 1) * w]);
                        }
                    }
                    continue;
                }
                if self.l > 0 && j > zr.start && (zs[j] >> 2) == (zs[j - 1] >> 2) {
                    vals.copy_within(base - 256..base - 256 + w, base);
                    continue;
                }
                let mut pts = vec![];
                let mut indexes = Vec::with_capacity(w);
                for i in xr.clone() {
                    if self.l == 0 || i == xr.start || xs[i] >> 2 != xs[i - 1] >> 2 {
                        pts.push(Point {
                            x: xs[i] as i32,
                            y: self.y,
                            z: zs[j] as i32,
                        })
                    }
                    indexes.push(pts.len() - 1);
                }
                let v = g.batch(self.l, &pts, self.avx);
                for (i, k) in indexes.into_iter().enumerate() {
                    vals[base + i] = v[k]
                }
            }
        }
        let size = if self.l < 2 { 2 } else { 4 };
        let mut raw = Vec::with_capacity(16 + size * 65536 + 8192);
        raw.extend_from_slice(b"CBT1");
        raw.extend([
            1,
            if size == 2 {
                1
            } else if self.l == 8 {
                3
            } else {
                2
            },
        ]);
        raw.extend(((valid < 65536) as u16).to_le_bytes());
        raw.extend(256u16.to_le_bytes());
        raw.extend(256u16.to_le_bytes());
        raw.extend(((size * 65536) as u32).to_le_bytes());
        for v in vals {
            raw.extend_from_slice(&v.to_le_bytes()[..size]);
        }
        if valid < 65536 {
            raw.extend(mask)
        }
        Ok(Tile {
            tag: format!("\"{}\"", hash(&raw)),
            bytes: raw.into(),
        })
    }
}
pub async fn tile(
    State(a): State<App>,
    Path((id, name, lod, tx, tz)): Path<(String, String, String, String, String)>,
    RawQuery(raw): RawQuery,
    headers: HeaderMap,
) -> R<Response> {
    let q = Query::new(raw, &["y"])?;
    let y = q.int("y")?;
    let w = world(&a, &id)?;
    let p = a.profile(&w.req.profile_id)?;
    let l = p.era.layer(&name, w.d)?;
    let lod = lod.parse::<u32>().map_err(|_| invalid("lod"))?;
    if lod > 17 || !p.era.heights(w.d).contains(&y) {
        return Err(invalid("lod/y"));
    }
    let tx: i64 = tx.parse().map_err(|_| invalid("tx"))?;
    let tz: i64 = tz.parse().map_err(|_| invalid("tz"))?;
    let key = json!([p.rules, w.seed, w.d, l, lod, tx, tz, y]).to_string();
    let response = |t: Tile| {
        let hit = headers
            .get("if-none-match")
            .and_then(|h| h.to_str().ok())
            .is_some_and(|h| {
                h.split(',')
                    .any(|v| v.trim() == "*" || v.trim().trim_start_matches("W/") == t.tag)
            });
        (
            if hit {
                StatusCode::NOT_MODIFIED
            } else {
                StatusCode::OK
            },
            [
                ("content-type", "application/octet-stream"),
                ("etag", &t.tag),
            ],
            if hit { Bytes::new() } else { t.bytes },
        )
            .into_response()
    };
    let mut rx = {
        let mut state = a.tiles.lock().unwrap();
        if let Some(t) = state.cache.get(&key) {
            return Ok(response(t.clone()));
        }
        if let Some(ch) = state.pending.get(&key) {
            ch.subscribe()
        } else {
            let permit = a.capacity.clone().try_acquire_owned().map_err(|_| busy())?;
            let (ch, rx) = watch::channel(None);
            state.pending.insert(key.clone(), ch.clone());
            let grid = Grid {
                profile: p,
                seed: w.seed,
                dim: w.d,
                l,
                step: 1 << lod,
                tx,
                tz,
                y,
                avx: a.avx,
            };
            let shared = Arc::clone(&a);
            a.front.spawn(move || {
                let _permit = permit;
                let result = grid.render(&ch);
                let mut state = shared.tiles.lock().unwrap();
                state.pending.remove(&key);
                if let Ok(t) = &result {
                    let charge =
                        |k: &str, tile: &Tile| tile.bytes.len() + k.len() + tile.tag.len() + 192;
                    let size = charge(&key, t);
                    while state.cached_bytes + size > state.budget {
                        if let Some((old_key, old_tile)) = state.cache.pop_lru() {
                            state.cached_bytes -= charge(&old_key, &old_tile);
                        } else {
                            break;
                        }
                    }
                    state.cached_bytes += size;
                    state.cache.put(key, t.clone());
                }
                ch.send_replace(Some(result));
            });
            rx
        }
    };
    rx.changed().await.map_err(internal)?;
    let tile = rx
        .borrow()
        .clone()
        .ok_or_else(|| internal("tile worker"))??;
    Ok(response(tile))
}
