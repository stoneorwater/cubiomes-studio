use crate::common::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    ffi::{c_char, c_void, CStr, CString},
    path::Path,
    ptr::NonNull,
    sync::Arc,
};
#[derive(Default, Copy, Clone, Debug, Eq, PartialEq, Ord, PartialOrd)]
#[repr(C)]
pub struct Pos {
    pub x: i32,
    pub z: i32,
}
extern "C" {
    fn engine_new(mc: i32, dim: i32, seed: u64, large: i32, exact_end: i32) -> *mut c_void;
    fn engine_free(g: *mut c_void);
    fn engine_reseed(g: *mut c_void, dim: i32, seed: u64);
    fn engine_set_stop(token: *const std::sync::atomic::AtomicBool);
    fn engine_version(v: *const c_char) -> i32;
    fn engine_biome(mc: i32, id: i32, rgb: *mut u32) -> *const c_char;
    fn engine_batch(
        g: *mut c_void,
        l: i32,
        x: *const i32,
        y: *const i32,
        z: *const i32,
        n: i32,
        avx: i32,
        out: *mut i32,
    );
    fn engine_biome_rect(
        g: *mut c_void,
        scale: i32,
        x: i32,
        y: i32,
        z: i32,
        sx: i32,
        sz: i32,
        out: *mut i32,
    ) -> i32;
    fn engine_spawn(g: *mut c_void) -> Pos;
    fn engine_span(mc: i32, t: i32) -> i32;
    fn engine_extent(mc: i32, t: i32) -> i32;
    fn engine_candidate(mc: i32, t: i32, seed: u64, rx: i32, rz: i32, out: *mut Pos) -> i32;
    fn engine_candidate48(mc: i32, t: i32, seed: u64, rx: i32, rz: i32, out: *mut Pos) -> i32;
    fn engine_viable(g: *mut c_void, t: i32, stage: i32, p: Pos) -> i32;
    fn engine_has_ship(seed: u64, p: Pos) -> i32;
    fn engine_has_variant(mc: i32, t: i32, seed: u64, p: Pos, biome: i32) -> i32;
    fn engine_vein_peak(
        g: *mut c_void,
        copper: i32,
        rx: i32,
        rz: i32,
        p: *mut Pos,
        y: *mut i32,
    ) -> i32;
    fn engine_rings(g: *mut c_void, out: *mut Pos, x0: i32, z0: i32, x1: i32, z1: i32) -> i32;
}
pub struct Engine(NonNull<c_void>);
// The native adapter consults this thread's token only inside this call.
pub fn interruptible<T>(stop: &std::sync::atomic::AtomicBool, work: impl FnOnce() -> T) -> T {
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            unsafe { engine_set_stop(std::ptr::null()) };
        }
    }
    unsafe { engine_set_stop(stop) };
    let _reset = Reset;
    work()
}
#[no_mangle]
unsafe extern "C" fn search_stopped(token: *const std::sync::atomic::AtomicBool) -> i32 {
    (*token).load(std::sync::atomic::Ordering::Relaxed) as i32
}
impl Drop for Engine {
    fn drop(&mut self) {
        unsafe { engine_free(self.0.as_ptr()) }
    }
}
impl Engine {
    pub fn reseed(&mut self, d: i32, seed: i64) {
        unsafe { engine_reseed(self.0.as_ptr(), d, seed as u64) };
    }
    pub fn sample_lanes(
        &mut self,
        l: usize,
        x: &[i32; 4],
        y: i32,
        z: i32,
        n: usize,
        avx: bool,
    ) -> [i32; 4] {
        assert!(n <= 4);
        let mut out = [0; 4];
        unsafe {
            engine_batch(
                self.0.as_ptr(),
                l as i32,
                x.as_ptr(),
                [y; 4].as_ptr(),
                [z; 4].as_ptr(),
                n as i32,
                avx as i32,
                out.as_mut_ptr(),
            )
        };
        out
    }
    pub fn new(p: &Profile, d: i32, seed: i64) -> R<Self> {
        NonNull::new(unsafe {
            engine_new(p.mc, d, seed as u64, p.large as i32, p.exact_end as i32)
        })
        .map(Self)
        .ok_or_else(|| internal("Generator allocation failed"))
    }
    pub fn batch(&mut self, l: usize, pts: &[Point], avx: bool) -> Vec<i32> {
        let x: Vec<_> = pts.iter().map(|p| p.x).collect();
        let y: Vec<_> = pts.iter().map(|p| p.y).collect();
        let z: Vec<_> = pts.iter().map(|p| p.z).collect();
        let mut out = vec![0; pts.len()];
        unsafe {
            engine_batch(
                self.0.as_ptr(),
                l as i32,
                x.as_ptr(),
                y.as_ptr(),
                z.as_ptr(),
                pts.len() as i32,
                avx as i32,
                out.as_mut_ptr(),
            )
        };
        out
    }
    pub fn rect(&mut self, scale: i32, x: i32, y: i32, z: i32, w: usize, h: usize) -> R<Vec<i32>> {
        let mut v = vec![0; w * h];
        if unsafe {
            engine_biome_rect(
                self.0.as_ptr(),
                scale,
                x,
                y,
                z,
                w as i32,
                h as i32,
                v.as_mut_ptr(),
            )
        } != 0
        {
            return Err(internal("genBiomes"));
        }
        Ok(v)
    }
    pub fn spawn(&mut self) -> Pos {
        unsafe { engine_spawn(self.0.as_ptr()) }
    }
    pub fn viable(&mut self, t: i32, stage: i32, p: Pos) -> bool {
        unsafe { engine_viable(self.0.as_ptr(), t, stage, p) != 0 }
    }
    pub fn rings(&mut self, b: [i32; 4]) -> Vec<Pos> {
        let mut v = vec![Pos::default(); 128];
        let n = unsafe { engine_rings(self.0.as_ptr(), v.as_mut_ptr(), b[0], b[1], b[2], b[3]) };
        v.truncate(n as usize);
        v
    }
    pub fn vein_peak(&mut self, copper: bool, rx: i32, rz: i32) -> Option<(Pos, i32)> {
        let mut pos = Pos::default();
        let mut y = 0;
        (unsafe { engine_vein_peak(self.0.as_ptr(), copper as i32, rx, rz, &mut pos, &mut y) } != 0)
            .then_some((pos, y))
    }
}
pub fn has_ship(seed: i64, p: Pos) -> bool {
    unsafe { engine_has_ship(seed as u64, p) != 0 }
}
pub fn has_variant(mc: i32, t: i32, seed: i64, p: Pos, biome: i32) -> bool {
    unsafe { engine_has_variant(mc, t, seed as u64, p, biome) != 0 }
}
pub fn candidate(mc: i32, t: i32, seed: u64, rx: i32, rz: i32) -> Option<Pos> {
    let mut p = Pos::default();
    (unsafe { engine_candidate(mc, t, seed, rx, rz, &mut p) != 0 }).then_some(p)
}
pub fn candidate48(mc: i32, t: i32, seed: u64, rx: i32, rz: i32) -> Option<Pos> {
    let mut p = Pos::default();
    (unsafe { engine_candidate48(mc, t, seed, rx, rz, &mut p) } != 0).then_some(p)
}
pub const STRONGHOLD: i32 = -1;
pub const IRON_VEIN: i32 = -2;
pub const COPPER_VEIN: i32 = -3;
// Nonnegative values correspond to StructureType in the pinned finders.h.
const TYPES: &[(i32, &str, i32)] = &[
    (1, "desert_pyramid", 0),
    (2, "jungle_pyramid", 0),
    (3, "swamp_hut", 0),
    (4, "igloo", 0),
    (5, "village", 0),
    (6, "ocean_ruin", 0),
    (7, "shipwreck", 0),
    (8, "monument", 0),
    (9, "mansion", 0),
    (10, "pillager_outpost", 0),
    (11, "ruined_portal", 0),
    (12, "ruined_portal_nether", -1),
    (13, "ancient_city", 0),
    (14, "buried_treasure", 0),
    (15, "mineshaft", 0),
    (16, "desert_well", 0),
    (17, "amethyst_geode", 0),
    (18, "fortress", -1),
    (19, "bastion_remnant", -1),
    (20, "end_city", 1),
    (21, "end_gateway", 1),
    (22, "end_island", 1),
    (23, "trail_ruins", 0),
    (24, "trial_chambers", 0),
    (STRONGHOLD, "stronghold", 0),
    (IRON_VEIN, "iron_vein", 0),
    (COPPER_VEIN, "copper_vein", 0),
];
#[derive(Clone)]
pub struct StructureType {
    pub id: String,
    pub code: i32,
    pub dim: i32,
    pub span: i32,
    pub extent: i32,
    pub stages: Vec<&'static str>,
    pub anchor: &'static str,
    pub required_variant: Option<&'static str>,
}
impl StructureType {
    pub fn is_vein(&self) -> bool {
        matches!(self.code, IRON_VEIN | COPPER_VEIN)
    }
    pub fn lower48_placement(&self) -> bool {
        self.code >= 0 && self.code != 21
    }
    pub fn proof<'a>(&self, profile_proof: &'a str) -> &'a str {
        if self.is_vein() {
            "estimate"
        } else {
            profile_proof
        }
    }
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    profile_id: String,
    java_version: String,
    adapter: String,
    upstream_version: String,
    upstream_sha: String,
    preset_id: String,
    packs: Vec<String>,
    proof: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    official_server_sha1: Option<String>,
}
pub struct Profile {
    pub id: String,
    pub mc: i32,
    pub large: bool,
    pub exact_end: bool,
    pub era: Era,
    pub rules: String,
    pub proof: String,
    pub biomes: BTreeMap<String, i32>,
    pub types: BTreeMap<String, StructureType>,
    pub detail: Value,
    pub summary: Value,
}
#[derive(Clone, Copy, PartialEq)]
pub enum Era {
    Beta,
    Release100,
    Classic,
    Modern,
}
impl Era {
    pub fn heights(self, d: i32) -> std::ops::Range<i32> {
        match self {
            Self::Beta | Self::Release100 => 0..128,
            Self::Modern if d == 0 => -64..320,
            _ => 0..256,
        }
    }
    pub fn dimension(self, name: &str) -> R<i32> {
        let d = dim(name)?;
        if d == 1 && self == Self::Beta {
            Err(unsupported("dimension"))
        } else {
            Ok(d)
        }
    }
    pub fn layer(self, name: &str, d: i32) -> R<usize> {
        let i = layer(name, d)?;
        if self != Self::Modern && i >= 2 {
            Err(unsupported("layers"))
        } else {
            Ok(i)
        }
    }
}
impl Profile {
    pub fn load(dir: Option<&Path>) -> anyhow::Result<BTreeMap<String, Arc<Profile>>> {
        let audit: Value = serde_json::from_str(include_str!("../../fixtures/version-audit.json"))?;
        let mut registry = BTreeMap::new();
        let mut manifests: Vec<(std::path::PathBuf, Manifest)> = Vec::new();
        if let Some(dir) = dir {
            for file in std::fs::read_dir(dir)? {
                let path = file?.path();
                if path.extension().and_then(|s| s.to_str()) == Some("json") {
                    let manifest = serde_json::from_slice(&std::fs::read(&path)?)?;
                    manifests.push((path, manifest));
                }
            }
        } else {
            for &(name, bytes) in crate::assets::PROFILES {
                manifests.push((name.into(), serde_json::from_slice(bytes)?));
            }
        }
        for (path, m) in manifests {
            let id = m.java_version.as_str();
            let (version, era) = match id {
                "b1.7.3" => ("Beta 1.7", Era::Beta),
                "b1.8.1" => ("Beta 1.8", Era::Beta),
                "1.0.0" => (id, Era::Release100),
                "1.2.5" | "1.4.7" | "1.6.4" | "1.7.10" | "1.8.9" | "1.9.4" | "1.10.2"
                | "1.11.2" | "1.12.2" | "1.13.2" | "1.14.4" | "1.15.2" | "1.16.1" | "1.16.5"
                | "1.17.1" => (id, Era::Classic),
                "1.18.2" | "1.19.2" | "1.19.4" | "1.20.6" | "1.21.1" | "1.21.3" => {
                    (id, Era::Modern)
                }
                "1.21.4" => ("1.21 WD", Era::Modern),
                "1.20.1" | "1.20.4" => ("1.20.6", Era::Modern),
                "1.21.5" | "1.21.6" | "1.21.7" | "1.21.8" | "1.21.9" | "1.21.10" | "1.21.11"
                | "26.1" | "26.1.1" | "26.1.2" => ("1.21 Spring", Era::Modern),
                _ => anyhow::bail!("Unvalidated version: {id}"),
            };
            let large = m.preset_id == "minecraft:large_biomes";
            let legacy = era != Era::Modern;
            let spring = version == "1.21 Spring";
            let upstream = if spring { "1.21 WD" } else { version };
            let audited = spring || matches!(id, "1.20.1" | "1.20.4");
            anyhow::ensure!(
                audited == m.official_server_sha1.is_some()
                    && (!audited
                        || m.official_server_sha1.as_deref()
                            == audit["versions"][id]["serverSha1"].as_str()),
                "Invalid official server reference"
            );
            let adapter = if legacy {
                "cubiomes-legacy"
            } else if spring {
                "cubiomes-spring"
            } else {
                "cubiomes-modern"
            };
            anyhow::ensure!(
                m.upstream_sha == SHA
                    && m.adapter == adapter
                    && m.packs == ["minecraft:vanilla"]
                    && (m.preset_id == "minecraft:normal"
                        || (large
                            && matches!(
                                id,
                                "1.12.2"
                                    | "1.16.5"
                                    | "1.18.2"
                                    | "1.19.4"
                                    | "1.20.6"
                                    | "1.21.1"
                                    | "1.21.4"
                            )))
                    && upstream == m.upstream_version
                    && ["experimental", "upstreamCompared"].contains(&m.proof.as_str())
                    && (!(matches!(version, "1.21 WD" | "1.21 Spring")
                        || matches!(era, Era::Beta | Era::Release100))
                        || m.proof == "experimental"),
                "Unvalidated adapter, preset or proof in {:?}",
                path
            );
            let mc = unsafe { engine_version(CString::new(version)?.as_ptr()) };
            anyhow::ensure!(mc > 0);
            let mut biomes = BTreeMap::new();
            let mut entries = vec![];
            for i in 0..256 {
                let mut rgb = 0;
                let name = unsafe { engine_biome(mc, i, &mut rgb) };
                if !name.is_null() {
                    let id = format!("minecraft:{}", unsafe { CStr::from_ptr(name) }.to_str()?);
                    biomes.insert(id.clone(), i);
                    entries.push(json!({"index":i,"id":id,"colorRgb":format!("#{rgb:06X}")}));
                }
            }
            let mut types = BTreeMap::new();
            for &(code, name, d) in TYPES {
                if (legacy && matches!(code, IRON_VEIN | COPPER_VEIN))
                    || (!legacy && matches!(code, 16 | 17 | 22))
                    || (code == STRONGHOLD && id == "b1.7.3")
                {
                    continue;
                }
                let span = match code {
                    STRONGHOLD => 0,
                    IRON_VEIN | COPPER_VEIN => 32,
                    _ => unsafe { engine_span(mc, code) },
                };
                if code >= 0 && span == 0 {
                    continue;
                }
                let id = format!("minecraft:{name}");
                let stages = match code {
                    STRONGHOLD => vec!["biomeViable"],
                    22 => vec!["candidate"],
                    1 | 2 | 9 if legacy => vec!["candidate", "biomeViable"],
                    1 | 2 | 9 | 20 | IRON_VEIN | COPPER_VEIN => {
                        vec!["candidate", "biomeViable", "terrainEstimate"]
                    }
                    _ => vec!["candidate", "biomeViable"],
                };
                types.insert(
                    id.clone(),
                    StructureType {
                        id,
                        code,
                        dim: d,
                        span,
                        extent: if code >= 0 {
                            unsafe { engine_extent(mc, code) }
                        } else {
                            0
                        },
                        stages,
                        required_variant: None,
                        anchor: match code {
                            STRONGHOLD => "staircase",
                            IRON_VEIN | COPPER_VEIN => "veinPeak",
                            14 => "treasureAnchor",
                            16 | 17 | 21 | 22 => "featurePosition",
                            _ => "chunkOrigin",
                        },
                    },
                );
            }
            for (base, variant) in [("end_city", "ship"), ("igloo", "basement")] {
                let Some(mut alias) = types.get(&format!("minecraft:{base}")).cloned() else {
                    continue;
                };
                alias.id = format!("minecraft:{base}_{variant}");
                alias.required_variant = Some(variant);
                types.insert(alias.id.clone(), alias);
            }
            let mut pack_data = json!([
                m.adapter,
                m.upstream_sha,
                m.upstream_version,
                m.preset_id,
                m.packs
            ]);
            if let Some(sha1) = &m.official_server_sha1 {
                pack_data.as_array_mut().unwrap().push(json!(sha1));
            }
            let pack = hash(serde_json::to_vec(&pack_data)?);
            let dimensions:Vec<_>=(-1..=1).filter(|&d| d != 1 || era != Era::Beta).map(|d|{
                let layers = LAYERS.iter().enumerate()
                    .filter(|(_, name)| era.layer(name, d).is_ok())
                    .map(|(i, name)| {
                        let (encoding, unit, proof) = match i {
                            0 | 1 => ("u16", "biomeIndex", m.proof.as_str()),
                            8 => ("f32", "blocks", "estimate"),
                            _ => ("i32", "q10000", m.proof.as_str()),
                        };
                        json!({"id":name, "encoding":encoding, "unit":unit, "proof":proof})
                    }).collect::<Vec<_>>();
                let structures=types.values().filter(|t|t.dim==d).map(|t|json!({"id":t.id,"stages":t.stages,"anchorKind":t.anchor,"proof":t.proof(&m.proof)})).collect::<Vec<_>>();
                let bounds = era.heights(d);
                json!({"id":DIMS[(d+1)as usize],"minY":bounds.start,"maxYExclusive":bounds.end,"layers":layers,"structures":structures,"spawnProof":if d==0{Some("estimate")}else{None}})
            }).collect();
            let rules = hash(serde_json::to_vec(&json!([
                "rules-v1.1",
                m,
                entries,
                dimensions
            ]))?);
            let detail = json!({"profileId":m.profile_id,"javaVersion":m.java_version,"presetId":m.preset_id,"packHash":pack,"rulesHash":rules,"dimensions":dimensions,"biomes":entries,"filterVersion":1});
            let features = if legacy {
                if types.is_empty() {
                    vec!["biomes"]
                } else {
                    vec!["biomes", "structurePlacement"]
                }
            } else if audited {
                vec![
                    "vanillaBiomeParameters",
                    "sampledDimensionBiomes",
                    "vanillaStructureSets",
                    "oracleCompared",
                ]
            } else if m.proof == "experimental" {
                vec!["upstreamWinterDrop"]
            } else {
                vec!["biomes", "climate", "structurePlacement"]
            };
            let summary = json!({"profileId":m.profile_id,"javaVersion":m.java_version,"presetId":m.preset_id,"packHash":pack,"verifiedFeatures":features});
            let p = Profile {
                id: m.profile_id,
                mc,
                large,
                exact_end: legacy || large || audited,
                era,
                rules,
                proof: m.proof,
                biomes,
                types,
                detail,
                summary,
            };
            anyhow::ensure!(
                registry.insert(p.id.clone(), Arc::new(p)).is_none(),
                "Duplicate profileId"
            );
        }
        anyhow::ensure!(!registry.is_empty(), "No profiles loaded");
        Ok(registry)
    }
}
