use crate::{
    common::*,
    engine::{
        candidate, has_ship, has_variant, Engine, Pos, Profile, StructureType, COPPER_VEIN,
        STRONGHOLD,
    },
    geometry::{self, dist, Disk},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    sync::atomic::{AtomicBool, Ordering},
};

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Anchor {
    Point { x: i32, z: i32 },
    Spawn { method: String },
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(
    tag = "op",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Expr {
    All {
        args: Vec<Expr>,
    },
    Any {
        args: Vec<Expr>,
    },
    Not {
        arg: Box<Expr>,
    },
    BiomeAt {
        id: String,
        dimension: String,
        at: Point,
        space: String,
        one_of: Vec<String>,
    },
    BiomeInArea {
        id: String,
        dimension: String,
        center: Anchor,
        radius: i32,
        y: i32,
        #[serde(default = "default_step")]
        step: i32,
        #[serde(default = "default_space")]
        space: String,
        one_of: Vec<String>,
    },
    StructureCount {
        id: String,
        dimension: String,
        types: Vec<String>,
        center: Anchor,
        radius: i32,
        min: usize,
        stage: String,
    },
    StructureCluster {
        id: String,
        dimension: String,
        r#type: String,
        center: Anchor,
        radius: i32,
        count: usize,
        max_pair_distance: i32,
        stage: String,
    },
}
fn default_space() -> String {
    "quart".into()
}
fn default_step() -> i32 {
    16
}
pub fn check_types<'a>(
    p: &'a Profile,
    d: i32,
    names: &[String],
    stage: &str,
) -> R<Vec<&'a StructureType>> {
    if names.is_empty() {
        return Err(invalid("types"));
    }
    let mut out = vec![];
    for n in names {
        let t = p
            .types
            .get(n)
            .filter(|t| t.dim == d && t.stages.contains(&stage))
            .ok_or_else(|| unsupported("types/stage"))?;
        if !out.iter().any(|x: &&StructureType| x.id == t.id) {
            out.push(t)
        }
    }
    Ok(out)
}
impl Expr {
    pub fn validate(&self, p: &Profile) -> R<()> {
        fn walk(
            e: &Expr,
            p: &Profile,
            depth: u8,
            n: &mut usize,
            ids: &mut HashSet<String>,
        ) -> R<()> {
            *n += 1;
            if *n > 64 || depth > 8 {
                return Err(invalid("filter complexity"));
            }
            let anchor = |a: &Anchor, d: i32, r: i32| -> R<()> {
                if !(0..=4096).contains(&r) {
                    return Err(invalid("radius"));
                }
                match a {
                    Anchor::Point { x, z } if coord(*x) && coord(*z) => Ok(()),
                    Anchor::Spawn { method } if method == "estimate" && d == 0 => Ok(()),
                    _ => Err(invalid("center")),
                }
            };
            let biomes = |s: &str, b: &Vec<String>| {
                if ["block", "quart"].contains(&s)
                    && !b.is_empty()
                    && b.iter().all(|i| p.biomes.contains_key(i))
                {
                    Ok(())
                } else {
                    Err(invalid("space/oneOf"))
                }
            };
            let id = match e {
                Expr::All { args } | Expr::Any { args } => {
                    if args.is_empty() {
                        return Err(invalid("args"));
                    }
                    for a in args {
                        walk(a, p, depth + 1, n, ids)?
                    }
                    return Ok(());
                }
                Expr::Not { arg } => return walk(arg, p, depth + 1, n, ids),
                Expr::BiomeAt {
                    id,
                    dimension,
                    at,
                    space,
                    one_of,
                } => {
                    at.check(p.era.heights(p.era.dimension(dimension)?))?;
                    biomes(space, one_of)?;
                    id
                }
                Expr::BiomeInArea {
                    id,
                    dimension,
                    center,
                    radius,
                    y,
                    step,
                    space,
                    one_of,
                } => {
                    let d = p.era.dimension(dimension)?;
                    anchor(center, d, *radius)?;
                    biomes(space, one_of)?;
                    if !p.era.heights(d).contains(y) || !(4..=64).contains(step) {
                        return Err(invalid("y/step"));
                    }
                    id
                }
                Expr::StructureCount {
                    id,
                    dimension,
                    types,
                    stage,
                    center,
                    radius,
                    min,
                } => {
                    let d = p.era.dimension(dimension)?;
                    anchor(center, d, *radius)?;
                    check_types(p, d, types, stage)?;
                    if !(1..=64).contains(min) {
                        return Err(invalid("min"));
                    }
                    id
                }
                Expr::StructureCluster {
                    id,
                    dimension,
                    r#type,
                    stage,
                    center,
                    radius,
                    count,
                    max_pair_distance,
                } => {
                    let d = p.era.dimension(dimension)?;
                    anchor(center, d, *radius)?;
                    check_types(p, d, std::slice::from_ref(r#type), stage)?;
                    if !(2..=8).contains(count) || !(0..=8192).contains(max_pair_distance) {
                        return Err(invalid("count/maxPairDistance"));
                    }
                    id
                }
            };
            if id.is_empty() || !ids.insert(id.clone()) {
                return Err(invalid("leaf.id"));
            }
            Ok(())
        }
        walk(self, p, 1, &mut 0, &mut HashSet::new())
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub key: String,
    #[serde(rename = "type")]
    pub name: String,
    pub dimension: String,
    pub x: i32,
    pub y: Option<i32>,
    pub z: i32,
    pub anchor_kind: String,
    pub stage: String,
    pub proof: String,
    // Omit for legacy types without variants. A checked ordinary city/igloo/portal is null.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variant: Option<Option<&'static str>>,
}
impl Record {
    fn new(p: Pos, t: &StructureType, stage: &str, proof: &str) -> Self {
        let dimension = DIMS[(t.dim + 1) as usize];
        Self {
            key: format!("{dimension}:{}:{}:{}", t.id, p.x, p.z),
            name: t.id.clone(),
            dimension: dimension.into(),
            x: p.x,
            y: None,
            z: p.z,
            anchor_kind: t.anchor.into(),
            stage: stage.into(),
            variant: None,
            proof: if stage == "terrainEstimate" {
                "estimate"
            } else {
                t.proof(proof)
            }
            .into(),
        }
    }
}

#[derive(Default)]
pub struct Scratch {
    generator_key: Option<(i32, bool, bool)>,
    generators: [Option<Engine>; 3],
    points: Vec<Pos>,
    members: Vec<Pos>,
    neighbors: Vec<usize>,
    placements: Vec<(usize, Pos)>,
}
pub struct Context<'a> {
    pub profile: &'a Profile,
    pub seed: i64,
    scratch: &'a mut Scratch,
    ready: [bool; 3],
    spawn: Option<Pos>,
    tested_base: bool,
    avx: bool,
    stop: &'a AtomicBool,
    optimized: bool,
}
impl<'a> Context<'a> {
    pub fn new(
        profile: &'a Profile,
        seed: i64,
        avx: bool,
        stop: &'a AtomicBool,
        scratch: &'a mut Scratch,
    ) -> Self {
        let key = (profile.mc, profile.large, profile.exact_end);
        if scratch.generator_key != Some(key) {
            scratch.generators = Default::default();
            scratch.generator_key = Some(key);
        }
        Self {
            profile,
            seed,
            scratch,
            ready: [false; 3],
            spawn: None,
            tested_base: false,
            avx,
            stop,
            optimized: false,
        }
    }
    fn poll(&self) -> R<()> {
        if self.stop.load(Ordering::Relaxed) {
            Err(conflict("STATE_CONFLICT"))
        } else {
            Ok(())
        }
    }
    pub fn engine(&mut self, d: i32) -> R<&mut Engine> {
        self.poll()?;
        let i = (d + 1) as usize;
        let slot = &mut self.scratch.generators[i];
        if !self.ready[i] {
            if let Some(g) = slot {
                g.reseed(d, self.seed);
            } else {
                *slot = Some(Engine::new(self.profile, d, self.seed)?);
            }
            self.ready[i] = true;
        }
        Ok(slot.as_mut().unwrap())
    }
    fn center(&mut self, a: &Anchor) -> R<Pos> {
        match a {
            Anchor::Point { x, z } => Ok(Pos { x: *x, z: *z }),
            Anchor::Spawn { .. } => {
                if self.spawn.is_none() {
                    self.spawn = Some(self.engine(0)?.spawn())
                }
                Ok(self.spawn.unwrap())
            }
        }
    }
    pub fn records(
        &mut self,
        d: i32,
        names: &[String],
        stage: &str,
        b: [i32; 4],
    ) -> R<Vec<Record>> {
        let mut records = vec![];
        for t in check_types(self.profile, d, names, stage)? {
            if t.code == STRONGHOLD {
                for p in self.engine(d)?.rings(b) {
                    records.push(Record::new(p, t, stage, &self.profile.proof));
                }
                continue;
            }
            for rz in b[1].div_euclid(t.span)..=(b[3] - 1).div_euclid(t.span) {
                self.poll()?;
                for rx in b[0].div_euclid(t.span)..=(b[2] - 1).div_euclid(t.span) {
                    if rx & 63 == 0 {
                        self.poll()?;
                    }
                    let placement = if t.is_vein() {
                        self.engine(d)?
                            .vein_peak(t.code == COPPER_VEIN, rx, rz)
                            .map(|(p, y)| (p, Some(y)))
                    } else {
                        candidate(self.profile.mc, t.code, self.seed as u64, rx, rz)
                            .map(|p| (p, None))
                    };
                    let Some((p, y)) = placement else { continue };
                    if p.x >= b[0] && p.z >= b[1] && p.x < b[2] && p.z < b[3] {
                        if let Some(mut row) = self.structure_record(t, stage, p)? {
                            row.y = y;
                            records.push(row);
                        }
                    }
                }
            }
        }
        records.sort_by(|a, b| (&a.name, a.x, a.z, &a.key).cmp(&(&b.name, b.x, b.z, &b.key)));
        Ok(records)
    }
    fn structure_record(&mut self, t: &StructureType, stage: &str, p: Pos) -> R<Option<Record>> {
        if t.code >= 0
            && stage != "candidate"
            && !self
                .engine(t.dim)?
                .viable(t.code, if stage == "biomeViable" { 1 } else { 2 }, p)
        {
            return Ok(None);
        }
        let variant = match t.code {
            20 => Some(has_ship(self.seed, p).then_some("ship")),
            4 => Some(has_variant(self.profile.mc, t.code, self.seed, p, -1).then_some("basement")),
            11 | 12 => {
                // Portal RNG consumption depends on the surface biome category.
                // Use the upper quart column at chunk center to exclude cave biomes.
                let biome = if t.dim == 0 {
                    let top = self.profile.era.heights(0).end - 1;
                    self.engine(0)?
                        .sample_lanes(1, &[p.x + 8; 4], top, p.z + 8, 1, false)[0]
                } else {
                    8 // nether_wastes: all Nether portals use the same category.
                };
                Some(has_variant(self.profile.mc, t.code, self.seed, p, biome).then_some("giant"))
            }
            _ => None,
        };
        if t.required_variant.is_some() && t.required_variant != variant.flatten() {
            return Ok(None);
        }
        let mut record = Record::new(p, t, stage, &self.profile.proof);
        record.variant = variant;
        Ok(Some(record))
    }
    // A false upper bound is conclusive. For disjunction every alternative must
    // be impossible. Negated and stronghold predicates stay undecided.
    fn impossible(&mut self, e: &Expr, exact_spawn: bool) -> R<bool> {
        let (a, r, names, min) = match e {
            Expr::All { args } => {
                for a in args {
                    if self.impossible(a, exact_spawn)? {
                        return Ok(true);
                    }
                }
                return Ok(false);
            }
            Expr::Any { args } => {
                for a in args {
                    if !self.impossible(a, exact_spawn)? {
                        return Ok(false);
                    }
                }
                return Ok(true);
            }
            Expr::StructureCount {
                center,
                radius,
                types,
                min,
                ..
            } => (center, *radius, types.as_slice(), *min),
            Expr::StructureCluster {
                center,
                radius,
                r#type,
                count,
                ..
            } => (center, *radius, std::slice::from_ref(r#type), *count),
            _ => return Ok(false),
        };
        let (c, radius) = match a {
            Anchor::Point { x, z } => (Pos { x: *x, z: *z }, r),
            // Modern getSpawn: two radial passes (2048 + 512), then chunk
            // rounding and at most five chunks plus an intra-chunk offset.
            // Each axis is within 2672, hence radial distance < 3780.
            Anchor::Spawn { .. }
                if exact_spawn || self.profile.era != crate::engine::Era::Modern =>
            {
                (self.center(a)?, r)
            }
            Anchor::Spawn { .. } => (Pos::default(), r + 3780),
        };
        if clipped(c, radius) {
            return Ok(false);
        }
        let disk = Disk { center: c, radius };
        let low = (self.seed as u64) & 0xffff_ffff_ffff;
        let mut found = 0;
        for name in names {
            let t = &self.profile.types[name];
            if !t.lower48_placement() {
                return Ok(false);
            }
            self.tested_base = true;
            if let Expr::StructureCluster {
                max_pair_distance: pair,
                ..
            } = e
            {
                if geometry::corner_quad(t, min, *pair) && geometry::bounded_quad(disk, t) {
                    return Ok(!geometry::visit_quads(
                        disk,
                        self.profile.mc,
                        low,
                        t,
                        *pair,
                        self.stop,
                        |_| true,
                    )?);
                }
                // Once the exhaustive budget bound is exceeded, the reference
                // may return unknown. Defer to its exact evaluation.
                let pts = &mut self.scratch.points;
                pts.clear();
                let too_many = disk.visit(self.profile.mc, low, t, self.stop, |p| {
                    pts.push(p);
                    pts.len() > 1414
                })?;
                if too_many || !geometry::bounded_geometry(pts, min, *pair, self.stop)? {
                    return Ok(false);
                }
                return Ok(!geometry::members(
                    pts,
                    min,
                    *pair,
                    self.stop,
                    &mut self.scratch.neighbors,
                    &mut self.scratch.members,
                    true,
                )?);
            }
            if disk.visit(self.profile.mc, low, t, self.stop, |_| {
                found += 1;
                found >= min
            })? {
                return Ok(false);
            }
        }
        Ok(true)
    }
    fn eval(&mut self, e: &Expr) -> R<Decision> {
        self.eval_with_gates(e, usize::MAX, &[])
    }
    fn eval_with_gates(&mut self, e: &Expr, gate_at: usize, gates: &[Expr]) -> R<Decision> {
        self.poll()?;
        match e {
            Expr::Not { arg } => {
                let mut d = self.eval(arg)?;
                d.truth = d.truth.map(|v| !v);
                Ok(d)
            }
            Expr::Any { args } | Expr::All { args } => {
                let all = matches!(e, Expr::All { .. });
                let mut acc = Decision {
                    truth: Some(all),
                    w: vec![],
                };
                for (i, a) in args.iter().enumerate() {
                    if i == gate_at {
                        for gate in gates {
                            if self.impossible(gate, true)? {
                                return Ok(Decision {
                                    truth: Some(false),
                                    w: Vec::new(),
                                });
                            }
                        }
                    }
                    let mut v = self.eval(a)?;
                    if v.truth == Some(!all) {
                        return Ok(v);
                    }
                    if v.truth.is_none() {
                        acc.truth = None
                    }
                    acc.w.append(&mut v.w)
                }
                Ok(acc)
            }
            Expr::BiomeAt {
                id,
                dimension,
                at,
                space,
                one_of,
            } => {
                let avx = self.avx;
                let value = self.engine(dim(dimension)?)?.sample_lanes(
                    (space == "quart") as usize,
                    &[at.x; 4],
                    at.y,
                    at.z,
                    1,
                    avx,
                )[0];
                let hit = one_of.iter().any(|s| self.profile.biomes[s] == value);
                Ok(leaf(
                    id,
                    dimension,
                    &self.profile.proof,
                    None,
                    Some(hit),
                    json!([at]),
                    vec![],
                    None,
                ))
            }
            Expr::BiomeInArea {
                id,
                dimension,
                center,
                radius,
                y,
                step,
                space,
                one_of,
            } => {
                let c = self.center(center)?;
                let d = dim(dimension)?;
                let avx = self.avx;
                let mut wanted = [false; 256];
                for name in one_of {
                    wanted[self.profile.biomes[name] as usize] = true;
                }
                let n = radius / step;
                let r2 = i64::from(*radius).pow(2);
                let layer = (space == "quart") as usize;
                // Four lanes are one AVX2 operation. Keep the first witness in
                // scan order and never start another vector after a hit.
                let lanes = if avx && d == 0 { 4 } else { 1 };
                for j in -n..=n {
                    self.poll()?;
                    let dz = j * step;
                    let z = c.z + dz;
                    if !coord(z) {
                        continue;
                    }
                    let width = if self.optimized {
                        (r2 - i64::from(dz).pow(2)).isqrt() as i32 / step
                    } else {
                        n
                    };
                    let mut i = -width;
                    while i <= width {
                        let mut xs = [0; 4];
                        let mut len = 0;
                        while len < lanes && i <= width {
                            let x = c.x + i * step;
                            i += 1;
                            if coord(x) && (self.optimized || dist(c, Pos { x, z }) <= r2) {
                                xs[len] = x;
                                len += 1;
                            }
                        }
                        let vs = self.engine(d)?.sample_lanes(layer, &xs, *y, z, len, avx);
                        if let Some(k) = vs[..len].iter().position(|&v| wanted[v as usize]) {
                            return Ok(leaf(
                                id,
                                dimension,
                                &self.profile.proof,
                                None,
                                Some(true),
                                json!([Point { x: xs[k], y: *y, z }]),
                                vec![],
                                anchor_reason(center),
                            ));
                        }
                    }
                }
                let outside = clipped(c, *radius);
                Ok(leaf(
                    id,
                    dimension,
                    &self.profile.proof,
                    None,
                    if outside { None } else { Some(false) },
                    json!([]),
                    vec![],
                    if outside {
                        Some("area crosses service domain")
                    } else {
                        anchor_reason(center)
                    },
                ))
            }
            Expr::StructureCount {
                id,
                dimension,
                types,
                center,
                radius,
                min,
                stage,
            } => self.struct_leaf(id, dimension, types, center, *radius, *min, None, stage),
            Expr::StructureCluster {
                id,
                dimension,
                r#type,
                center,
                radius,
                count,
                max_pair_distance,
                stage,
            } => self.struct_leaf(
                id,
                dimension,
                std::slice::from_ref(r#type),
                center,
                *radius,
                *count,
                Some(*max_pair_distance),
                stage,
            ),
        }
    }
    fn struct_leaf(
        &mut self,
        id: &str,
        d: &str,
        types: &[String],
        a: &Anchor,
        r: i32,
        min: usize,
        pair: Option<i32>,
        stage: &str,
    ) -> R<Decision> {
        let c = self.center(a)?;
        let disk = Disk {
            center: c,
            radius: r,
        };
        let mut rows = if self.optimized
            && types.iter().all(|n| {
                let t = &self.profile.types[n];
                t.lower48_placement() || t.code == STRONGHOLD
            }) {
            self.search_records(types, stage, disk, min, pair)?
        } else {
            let mut rows = self.records(dim(d)?, types, stage, bounds(c, r))?;
            rows.retain(|p| dist(c, Pos { x: p.x, z: p.z }) <= i64::from(r).pow(2));
            rows.sort_by(|a, b| a.key.cmp(&b.key));
            rows
        };
        let mut chosen = vec![];
        let mut reason = anchor_reason(a);
        let mut truth = if let Some(m) = pair {
            clique(
                &rows,
                min,
                i64::from(m).pow(2),
                0,
                &mut chosen,
                &mut 1_000_000,
                self.stop,
            )?
        } else {
            chosen.extend(0..min.min(rows.len()));
            Some(rows.len() >= min)
        };
        if truth.is_none() {
            reason = Some("cluster comparison budget exhausted")
        }
        if truth == Some(false) && clipped(c, r) {
            truth = None;
            reason = Some("area crosses service domain")
        }
        let witness: Vec<_> = if pair.is_none() {
            rows.truncate(min);
            rows
        } else {
            chosen.into_iter().map(|i| rows[i].clone()).collect()
        };
        let distances = witness
            .iter()
            .map(|p| (dist(c, Pos { x: p.x, z: p.z }) as f64).sqrt())
            .collect::<Vec<_>>();
        let details = (!distances.is_empty()).then(|| {
            format!(
                "{}distancesBlocks={}",
                reason.map(|s| format!("{s}, ")).unwrap_or_default(),
                json!(distances)
            )
        });
        let proof = if stage == "terrainEstimate"
            || types.iter().any(|n| self.profile.types[n].is_vein())
        {
            "estimate"
        } else {
            &self.profile.proof
        };
        Ok(leaf(
            id,
            d,
            proof,
            Some(stage),
            truth,
            json!([{"x":c.x,"y":null,"z":c.z}]),
            witness,
            details.as_deref().or(reason),
        ))
    }
    fn search_records(
        &mut self,
        names: &[String],
        stage: &str,
        disk: Disk,
        min: usize,
        pair: Option<i32>,
    ) -> R<Vec<Record>> {
        let mc = self.profile.mc;
        let low = (self.seed as u64) & 0xffff_ffff_ffff;
        let mut placements = std::mem::take(&mut self.scratch.placements);
        placements.clear();
        for (idx, name) in names.iter().enumerate() {
            if names[..idx].contains(name) {
                continue;
            }
            let t = &self.profile.types[name];
            if t.code == STRONGHOLD {
                let rings = self.engine(t.dim)?.rings(bounds(disk.center, disk.radius));
                placements.extend(
                    rings
                        .into_iter()
                        .filter(|&p| dist(p, disk.center) <= i64::from(disk.radius).pow(2))
                        .map(|p| (idx, p)),
                );
                continue;
            }
            let pts = &mut self.scratch.points;
            pts.clear();
            if let Some(d) = pair
                .filter(|&d| geometry::corner_quad(t, min, d) && geometry::bounded_quad(disk, t))
            {
                geometry::visit_quads(disk, mc, low, t, d, self.stop, |group| {
                    pts.extend(group);
                    false
                })?;
                pts.sort_unstable();
                pts.dedup();
            } else {
                disk.visit(mc, low, t, self.stop, |p| {
                    pts.push(p);
                    false
                })?;
                if let Some(d) = pair {
                    if geometry::bounded_geometry(pts, min, d, self.stop)? {
                        geometry::members(
                            pts,
                            min,
                            d,
                            self.stop,
                            &mut self.scratch.neighbors,
                            &mut self.scratch.members,
                            false,
                        )?;
                        std::mem::swap(pts, &mut self.scratch.members);
                    }
                }
            }
            placements.extend(pts.iter().map(|&p| (idx, p)));
        }
        let mut rows = Vec::new();
        if placements.len() >= min || pair.is_none() {
            // Record keys contain a colon after X. For prefix numbers that
            // separator sorts after every digit; Z is the final component.
            placements.sort_unstable_by(|&(i, a), &(j, b)| {
                names[i]
                    .cmp(&names[j])
                    .then_with(|| coordinate_key(a.x, b.x, true))
                    .then_with(|| coordinate_key(a.z, b.z, false))
            });
            for &(i, p) in &placements {
                self.poll()?;
                let t = &self.profile.types[&names[i]];
                if let Some(record) = self.structure_record(t, stage, p)? {
                    rows.push(record);
                    if pair.is_none() && rows.len() == min {
                        break;
                    }
                }
            }
        }
        self.scratch.placements = placements;
        Ok(rows)
    }
}
fn coordinate_key(a: i32, b: i32, separator: bool) -> std::cmp::Ordering {
    let (mut aa, mut bb) = (itoa::Buffer::new(), itoa::Buffer::new());
    let (a, b) = (aa.format(a).as_bytes(), bb.format(b).as_bytes());
    let common = a.len().min(b.len());
    a[..common].cmp(&b[..common]).then_with(|| {
        if separator {
            b.len().cmp(&a.len())
        } else {
            a.len().cmp(&b.len())
        }
    })
}
fn anchor_reason(a: &Anchor) -> Option<&'static str> {
    matches!(a, Anchor::Spawn { .. }).then_some("center=getSpawn (estimate)")
}
fn clipped(c: Pos, r: i32) -> bool {
    !coord(c.x - r) || !coord(c.x + r) || !coord(c.z - r) || !coord(c.z + r)
}
fn bounds(c: Pos, r: i32) -> [i32; 4] {
    [
        (c.x - r).max(-DOMAIN),
        (c.z - r).max(-DOMAIN),
        (c.x + r + 1).min(DOMAIN),
        (c.z + r + 1).min(DOMAIN),
    ]
}
fn clique(
    rows: &[Record],
    n: usize,
    d2: i64,
    start: usize,
    chosen: &mut Vec<usize>,
    budget: &mut usize,
    stop: &AtomicBool,
) -> R<Option<bool>> {
    if chosen.len() == n {
        return Ok(Some(true));
    }
    for i in start..rows.len() {
        if rows.len() - i < n - chosen.len() {
            break;
        }
        if *budget == 0 {
            return Ok(None);
        }
        *budget -= 1;
        if stop.load(Ordering::Relaxed) {
            return Err(conflict("STATE_CONFLICT"));
        }
        let point = |i: usize| Pos {
            x: rows[i].x,
            z: rows[i].z,
        };
        if chosen.iter().all(|&j| dist(point(i), point(j)) <= d2) {
            chosen.push(i);
            let v = clique(rows, n, d2, i + 1, chosen, budget, stop)?;
            if v != Some(false) {
                return Ok(v);
            }
            chosen.pop();
        }
    }
    Ok(Some(false))
}
pub struct Decision {
    pub truth: Option<bool>,
    pub w: Vec<Value>,
}
fn leaf(
    id: &str,
    d: &str,
    proof: &str,
    stage: Option<&str>,
    truth: Option<bool>,
    points: Value,
    structures: Vec<Record>,
    reason: Option<&str>,
) -> Decision {
    Decision {
        truth,
        w: vec![
            json!({"leafId":id,"dimension":d,"proof":proof,"stage":stage,"points":points,"structures":structures,"reason":reason}),
        ],
    }
}
pub struct SearchPlan {
    expr: Expr,
    order: BTreeMap<String, usize>,
    spawn_gates: Vec<Expr>,
    gate_at: usize,
}
impl SearchPlan {
    pub fn new(mut expr: Expr, p: &Profile, naive: bool) -> Self {
        fn prepare(
            e: &mut Expr,
            p: &Profile,
            sort: bool,
            order: &mut BTreeMap<String, usize>,
        ) -> (u8, i32) {
            // An unknown disjunction exposes witnesses from false alternatives,
            // including the first failing child of each nested conjunction.
            let reorder_children = sort && matches!(e, Expr::All { .. });
            match e {
                Expr::Not { arg } => prepare(arg, p, false, order),
                Expr::All { args } | Expr::Any { args } => {
                    let mut keys = Vec::with_capacity(args.len());
                    for a in args.iter_mut() {
                        keys.push(prepare(a, p, reorder_children, order));
                    }
                    let key = *keys.iter().min().unwrap();
                    if reorder_children {
                        if let Expr::All { args } = e {
                            let mut costed: Vec<_> =
                                keys.into_iter().zip(std::mem::take(args)).collect();
                            costed.sort_by_key(|v| v.0);
                            *args = costed.into_iter().map(|v| v.1).collect();
                        }
                    }
                    key
                }
                _ => {
                    let (id, key) = match e {
                        Expr::BiomeAt { id, .. } => (id, (1, 0)),
                        Expr::BiomeInArea { id, .. } => (id, (5, 0)),
                        Expr::StructureCount {
                            id,
                            types,
                            center,
                            stage,
                            radius,
                            ..
                        } => {
                            // A union counts a physical structure once even when its
                            // base and filtered alias were both selected.
                            let parents: Vec<_> = types
                                .iter()
                                .map(|s| &p.types[s])
                                .filter(|t| t.required_variant.is_none())
                                .map(|t| t.code)
                                .collect();
                            types.retain(|s| {
                                p.types[s].required_variant.is_none()
                                    || !parents.contains(&p.types[s].code)
                            });
                            let span = types.iter().map(|s| p.types[s].span).max().unwrap();
                            (
                                id,
                                (structure_cost(center, stage), *radius * 1024 / span.max(1)),
                            )
                        }
                        Expr::StructureCluster {
                            id, center, stage, ..
                        } => (id, (structure_cost(center, stage), 0)),
                        _ => unreachable!(),
                    };
                    order.insert(id.clone(), order.len());
                    key
                }
            }
        }
        fn structure_cost(center: &Anchor, stage: &str) -> u8 {
            match (center, stage) {
                (Anchor::Point { .. }, "candidate") => 0,
                (Anchor::Spawn { .. }, "candidate") => 2,
                _ => 3,
            }
        }
        let mut order = BTreeMap::new();
        prepare(&mut expr, p, !naive, &mut order);
        let mut spawn_gates = Vec::new();
        let mut gate_at = usize::MAX;
        if !naive {
            if let Expr::All { args } = &expr {
                for (i, a) in args.iter().enumerate() {
                    match a {
                        Expr::StructureCount {
                            center: Anchor::Spawn { .. },
                            types,
                            ..
                        } if types.iter().all(|t| p.types[t].lower48_placement()) => {
                            spawn_gates.push(a.clone())
                        }
                        Expr::StructureCluster {
                            center: Anchor::Spawn { .. },
                            r#type,
                            ..
                        } if p.types[r#type].lower48_placement() => spawn_gates.push(a.clone()),
                        _ => (),
                    }
                    if !(matches!(a, Expr::BiomeAt { .. })
                        || matches!(a,Expr::StructureCount{center:Anchor::Point{..},stage,..} | Expr::StructureCluster{center:Anchor::Point{..},stage,..} if stage=="candidate"))
                    {
                        gate_at = gate_at.min(i);
                    }
                }
            }
        }
        Self {
            expr,
            order,
            gate_at,
            spawn_gates,
        }
    }
}
pub fn evaluate(
    p: &Profile,
    seed: i64,
    plan: &SearchPlan,
    avx: bool,
    naive: bool,
    stop: &AtomicBool,
    scratch: &mut Scratch,
) -> R<(Decision, bool, bool)> {
    let mut ctx = Context::new(p, seed, avx, stop, scratch);
    ctx.optimized = !naive;
    if !naive && ctx.impossible(&plan.expr, false)? {
        Ok((
            Decision {
                truth: Some(false),
                w: vec![],
            },
            ctx.tested_base,
            false,
        ))
    } else {
        let mut d = ctx.eval_with_gates(&plan.expr, plan.gate_at, &plan.spawn_gates)?;
        if !naive && d.w.len() > 1 && d.truth != Some(false) {
            d.w.sort_by_key(|v| plan.order[v["leafId"].as_str().unwrap()]);
        }
        Ok((d, ctx.tested_base, true))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placement_rejections_and_candidate_hits_never_initialize_noise() {
        let profiles = Profile::load(None).unwrap();
        let p = &profiles["java-1.21.4"];
        let stop = AtomicBool::new(false);
        let mut scratch = Scratch::default();
        for t in p.types.values().filter(|t| t.lower48_placement()) {
            let expr = Expr::StructureCount {
                id: "s".into(),
                dimension: DIMS[(t.dim + 1) as usize].into(),
                types: vec![t.id.clone()],
                center: Anchor::Point { x: 1, z: 1 },
                radius: 0,
                min: 1,
                stage: "biomeViable".into(),
            };
            let plan = SearchPlan::new(expr, p, false);
            let (d, base, full) =
                evaluate(p, i64::MIN, &plan, false, false, &stop, &mut scratch).unwrap();
            assert_eq!(
                (d.truth, base, full),
                (Some(false), true, false),
                "{}",
                t.id
            );
            assert!(scratch.generators.iter().all(Option::is_none));
        }
        for (seed, stage, want) in [(0, "biomeViable", false), (309041, "candidate", true)] {
            let plan = SearchPlan::new(
                Expr::StructureCluster {
                    id: "huts".into(),
                    dimension: DIMS[1].into(),
                    r#type: "minecraft:swamp_hut".into(),
                    center: Anchor::Point { x: 0, z: 0 },
                    radius: 2048,
                    count: 4,
                    max_pair_distance: 256,
                    stage: stage.into(),
                },
                p,
                false,
            );
            let (d, _, _) = evaluate(p, seed, &plan, false, false, &stop, &mut scratch).unwrap();
            assert_eq!(d.truth, Some(want));
            assert!(scratch.generators.iter().all(Option::is_none));
        }
    }
}
