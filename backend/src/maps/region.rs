use super::{world, World};
use crate::{
    common::*,
    engine::Profile,
    filter::{Context, Record, Scratch},
    App,
};
use axum::{
    body::Bytes,
    extract::{Path, State},
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use std::sync::atomic::AtomicBool;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    min_x: i32,
    min_z: i32,
    max_x: i32,
    max_z: i32,
    #[serde(default = "default_y")]
    y: i32,
    #[serde(default = "default_step")]
    step: i32,
    #[serde(default = "yes")]
    include_biomes: bool,
    #[serde(default)]
    include_biome_grid: bool,
    #[serde(default)]
    include_height_grid: bool,
    #[serde(default)]
    structure_types: Vec<String>,
    #[serde(default = "default_stage")]
    structure_stage: String,
    #[serde(default = "default_format")]
    format: String,
}
fn default_y() -> i32 {
    64
}
fn default_step() -> i32 {
    16
}
fn yes() -> bool {
    true
}
fn default_stage() -> String {
    "biomeViable".into()
}
fn default_format() -> String {
    "json".into()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bounds {
    min_x: i32,
    min_z: i32,
    max_x: i32,
    max_z: i32,
    y: i32,
    step: i32,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Stat {
    index: u16,
    id: String,
    color_rgb: String,
    samples: usize,
    percent: f64,
    sample_x: i32,
    sample_z: i32,
}
#[derive(Serialize)]
struct Grid {
    width: usize,
    height: usize,
    step: i32,
    indices: Vec<u16>,
}
#[derive(Serialize)]
struct HeightGrid {
    width: usize,
    height: usize,
    step: i32,
    // Widen each sampled f32 for the same JSON number representation as /samples.
    values: Vec<f64>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Structure {
    #[serde(flatten)]
    record: Record,
    distance_from_center: f64,
}
#[derive(Serialize)]
struct Spawn {
    x: i32,
    y: Option<i32>,
    z: i32,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Region {
    world_id: String,
    seed: String,
    profile_id: String,
    dimension: String,
    bounds: Bounds,
    spawn: Option<Spawn>,
    total_samples: usize,
    biome_stats: Vec<Stat>,
    structures: Vec<Structure>,
    biome_grid: Option<Grid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    height_grid: Option<HeightGrid>,
}

impl Request {
    fn validate(&mut self, p: &Profile, d: i32) -> R<()> {
        for (lo, hi) in [(self.min_x, self.max_x), (self.min_z, self.max_z)] {
            if !coord(lo) || hi > DOMAIN || !(1..=16384).contains(&(i64::from(hi) - i64::from(lo)))
            {
                return Err(invalid("bounds"));
            }
        }
        if !matches!(self.step, 4 | 8 | 16 | 32 | 64) {
            return Err(invalid("step"));
        }
        if !p.era.heights(d).contains(&self.y) {
            return Err(invalid("y"));
        }
        if self.include_height_grid && p.era != crate::engine::Era::Modern {
            return Err(unsupported("includeHeightGrid"));
        }
        if !matches!(self.format.as_str(), "json" | "csv") {
            return Err(invalid("format"));
        }
        if !matches!(
            self.structure_stage.as_str(),
            "candidate" | "biomeViable" | "terrainEstimate" | "vanillaStart"
        ) {
            return Err(invalid("structureStage"));
        }
        self.structure_types.sort();
        self.structure_types.dedup();
        if self
            .structure_types
            .iter()
            .any(|n| !p.types.get(n).is_some_and(|t| t.dim == d))
        {
            return Err(unsupported("structureTypes"));
        }
        Ok(())
    }
    fn compute(self, w: World, p: &Profile, avx: bool) -> R<Region> {
        let stop = AtomicBool::new(false);
        let mut scratch = Scratch::default();
        let mut ctx = Context::new(p, w.seed, avx, &stop, &mut scratch);
        let spawn = if w.d == 0 {
            let pos = ctx.engine(0)?.spawn();
            Some(Spawn {
                x: pos.x,
                y: None,
                z: pos.z,
            })
        } else {
            None
        };
        let width = ((self.max_x - self.min_x) as usize).div_ceil(self.step as usize);
        let height = ((self.max_z - self.min_z) as usize).div_ceil(self.step as usize);
        let grid_fits = self.format == "json" && width * height <= 262144;
        let mut grid = (self.include_biome_grid && grid_fits).then(|| Grid {
            width,
            height,
            step: self.step,
            indices: Vec::with_capacity(width * height),
        });
        let mut height_grid = (self.include_height_grid && grid_fits).then(|| HeightGrid {
            width,
            height,
            step: self.step,
            // All supported normal Nether presets generate a solid bedrock roof at Y=127.
            values: if w.d == -1 {
                vec![127.0; width * height]
            } else {
                Vec::with_capacity(width * height)
            },
        });
        let mut counts = [(0usize, 0, 0); 256];
        let mut total = 0;
        let sample_biomes = self.include_biomes || grid.is_some();
        let mut sampled_heights = height_grid.as_mut().filter(|_| w.d != -1);
        if sample_biomes || sampled_heights.is_some() {
            let g = ctx.engine(w.d)?;
            for z in (self.min_z..self.max_z).step_by(self.step as usize) {
                for col in (0..width).step_by(4) {
                    let n = 4.min(width - col);
                    let xs = std::array::from_fn(|i| self.min_x + (col + i) as i32 * self.step);
                    if let Some(h) = &mut sampled_heights {
                        let values = g.sample_lanes(8, &xs, self.y, z, n, avx);
                        h.values.extend(
                            values[..n]
                                .iter()
                                .map(|&bits| f64::from(f32::from_bits(bits as u32))),
                        );
                    }
                    if !sample_biomes {
                        continue;
                    }
                    let values = g.sample_lanes(0, &xs, self.y, z, n, avx);
                    for (&index, &x) in values[..n].iter().zip(&xs) {
                        let entry = counts
                            .get_mut(index as usize)
                            .ok_or_else(|| internal("biome index"))?;
                        if entry.0 == 0 {
                            entry.1 = x;
                            entry.2 = z;
                        }
                        entry.0 += 1;
                        if let Some(g) = &mut grid {
                            g.indices.push(index as u16);
                        }
                    }
                    total += n;
                }
            }
        }
        let mut stats = Vec::new();
        if self.include_biomes {
            for b in p.detail["biomes"].as_array().unwrap() {
                let index = b["index"].as_u64().unwrap() as u16;
                let (samples, x, z) = counts[index as usize];
                if samples > 0 {
                    stats.push(Stat {
                        index,
                        id: b["id"].as_str().unwrap().into(),
                        color_rgb: b["colorRgb"].as_str().unwrap().into(),
                        samples,
                        percent: samples as f64 * 100.0 / total as f64,
                        sample_x: x,
                        sample_z: z,
                    });
                }
            }
            stats.sort_by_key(|s| (std::cmp::Reverse(s.samples), s.index));
        }
        let mut structures = Vec::new();
        let cx = f64::from(self.min_x + self.max_x) / 2.0;
        let cz = f64::from(self.min_z + self.max_z) / 2.0;
        for name in &self.structure_types {
            let stages = &p.types[name].stages;
            let stage = if stages.contains(&self.structure_stage.as_str()) {
                self.structure_stage.as_str()
            } else {
                stages.last().unwrap()
            };
            for record in ctx.records(
                w.d,
                std::slice::from_ref(name),
                stage,
                [self.min_x, self.min_z, self.max_x, self.max_z],
            )? {
                let distance_from_center =
                    (f64::from(record.x) - cx).hypot(f64::from(record.z) - cz);
                structures.push(Structure {
                    record,
                    distance_from_center,
                });
            }
        }
        Ok(Region {
            world_id: w.id,
            profile_id: p.id.clone(),
            dimension: w.req.dimension,
            seed: w.req.seed,
            spawn,
            bounds: Bounds {
                min_x: self.min_x,
                min_z: self.min_z,
                max_x: self.max_x,
                max_z: self.max_z,
                y: self.y,
                step: self.step,
            },
            total_samples: total,
            biome_stats: stats,
            structures,
            biome_grid: grid,
            height_grid,
        })
    }
}
impl Region {
    fn csv(&self) -> String {
        let mut text = String::from("\u{feff}");
        let mut row = |fields: &[&str]| {
            for (i, field) in fields.iter().enumerate() {
                if i > 0 {
                    text.push(',');
                }
                text.push('"');
                text.push_str(&field.replace('"', "\"\""));
                text.push('"');
            }
            text.push_str("\r\n");
        };
        let b = &self.bounds;
        row(&[
            "worldId",
            "seed",
            "profileId",
            "dimension",
            "minX",
            "minZ",
            "maxX",
            "maxZ",
            "y",
            "step",
            "spawnX",
            "spawnZ",
            "totalSamples",
        ]);
        row(&[
            &self.world_id,
            &self.seed,
            &self.profile_id,
            &self.dimension,
            &b.min_x.to_string(),
            &b.min_z.to_string(),
            &b.max_x.to_string(),
            &b.max_z.to_string(),
            &b.y.to_string(),
            &b.step.to_string(),
            &self
                .spawn
                .as_ref()
                .map(|s| s.x.to_string())
                .unwrap_or_default(),
            &self
                .spawn
                .as_ref()
                .map(|s| s.z.to_string())
                .unwrap_or_default(),
            &self.total_samples.to_string(),
        ]);
        row(&[]);
        row(&[
            "index", "id", "colorRgb", "samples", "percent", "sampleX", "sampleZ",
        ]);
        for s in &self.biome_stats {
            row(&[
                &s.index.to_string(),
                &s.id,
                &s.color_rgb,
                &s.samples.to_string(),
                &s.percent.to_string(),
                &s.sample_x.to_string(),
                &s.sample_z.to_string(),
            ]);
        }
        row(&[]);
        row(&[
            "key",
            "type",
            "dimension",
            "x",
            "y",
            "z",
            "anchorKind",
            "stage",
            "proof",
            "distanceFromCenter",
            "tp",
        ]);
        for s in &self.structures {
            let r = &s.record;
            row(&[
                &r.key,
                &r.name,
                &r.dimension,
                &r.x.to_string(),
                &r.y.map(|y| y.to_string()).unwrap_or_default(),
                &r.z.to_string(),
                &r.anchor_kind,
                &r.stage,
                &r.proof,
                &s.distance_from_center.to_string(),
                &format!("/tp @s {} {} {}", r.x, r.y.unwrap_or(b.y), r.z),
            ]);
        }
        text
    }
}

pub async fn export(State(a): State<App>, Path(id): Path<String>, body: Bytes) -> R<Response> {
    let mut req: Request = parse(body)?;
    let w = world(&a, &id)?;
    let p = a.profile(&w.req.profile_id)?;
    req.validate(&p, w.d)?;
    let csv = req.format == "csv";
    let avx = a.avx;
    a.compute(move || {
        let region = req.compute(w, &p, avx)?;
        if csv {
            Ok((
                [
                    ("content-type", "text/csv; charset=utf-8".to_owned()),
                    (
                        "content-disposition",
                        format!("attachment; filename=\"region-{id}.csv\""),
                    ),
                ],
                region.csv(),
            )
                .into_response())
        } else {
            Ok(Json(region).into_response())
        }
    })
    .await
}
