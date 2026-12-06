use axum::{
    body::Bytes,
    http::{HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

pub const SHA: &str = "e61f90580cbdd883214a8054670dacae655e59c0";
pub const BUILD: &str = env!("ENGINE_BUILD");
pub const DOMAIN: i32 = 30_000_000;
pub const DIMS: [&str; 3] = [
    "minecraft:the_nether",
    "minecraft:overworld",
    "minecraft:the_end",
];
pub const LAYERS: [&str; 9] = [
    "biome.block",
    "biome.quart",
    "climate.temperature",
    "climate.humidity",
    "climate.continentalness",
    "climate.erosion",
    "climate.depth",
    "climate.weirdness",
    "height.estimate",
];
pub type R<T> = Result<T, Error>;
#[derive(Clone, Debug)]
pub struct Error(pub u16, pub &'static str, pub String, pub Option<String>);
impl Error {
    pub fn body(&self) -> Value {
        json!({"code":self.1,"message":self.2,"field":self.3,"retryable":self.0==429})
    }
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "{}: {}", self.1, self.2)
    }
}
impl std::error::Error for Error {}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let mut r = (
            StatusCode::from_u16(self.0).unwrap(),
            Json(json!({"error":self.body()})),
        )
            .into_response();
        if self.0 == 429 {
            r.headers_mut()
                .insert("retry-after", HeaderValue::from_static("1"));
        }
        r
    }
}
pub fn invalid(f: &str) -> Error {
    Error(
        422,
        "INVALID_ARGUMENT",
        format!("Invalid field: {f}"),
        Some(f.into()),
    )
}
pub fn unsupported(f: &str) -> Error {
    Error(
        422,
        "UNSUPPORTED_FEATURE",
        format!("Unsupported by this profile: {f}"),
        Some(f.into()),
    )
}
pub fn missing(f: &str) -> Error {
    Error(404, "NOT_FOUND", format!("Unknown {f}"), Some(f.into()))
}
pub fn conflict(code: &'static str) -> Error {
    Error(409, code, code.into(), None)
}
pub fn busy() -> Error {
    Error(429, "BUSY", "Compute queue is full".into(), None)
}
pub fn internal(e: impl std::fmt::Display) -> Error {
    Error(500, "ENGINE_ERROR", e.to_string(), None)
}
impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        internal(e)
    }
}
pub fn parse<T: DeserializeOwned>(b: Bytes) -> R<T> {
    serde_json::from_slice(&b).map_err(|e| match e.classify() {
        serde_json::error::Category::Data => Error(422, "INVALID_ARGUMENT", e.to_string(), None),
        _ => Error(400, "MALFORMED", e.to_string(), None),
    })
}
pub fn seed(s: &str) -> R<i64> {
    let n: i64 = s.parse().map_err(|_| invalid("seed"))?;
    if n.to_string() != s {
        return Err(invalid("seed"));
    }
    Ok(n)
}
pub fn count(s: &str, f: &str) -> R<u128> {
    let n: u128 = s.parse().map_err(|_| invalid(f))?;
    if n.to_string() != s || n > 1u128 << 64 {
        return Err(invalid(f));
    }
    Ok(n)
}
pub fn hash(bytes: impl AsRef<[u8]>) -> String {
    hex::encode(Sha256::digest(bytes))
}
pub fn coord(v: i32) -> bool {
    (-DOMAIN..DOMAIN).contains(&v)
}
pub fn dim(s: &str) -> R<i32> {
    DIMS.iter()
        .position(|d| *d == s)
        .map(|i| i as i32 - 1)
        .ok_or_else(|| unsupported("dimension"))
}
pub fn layer(s: &str, d: i32) -> R<usize> {
    LAYERS
        .iter()
        .position(|l| *l == s)
        .filter(|&i| d == 0 || i < 2 || (d == 1 && i == 8))
        .ok_or_else(|| unsupported("layers"))
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub x: i32,
    pub y: i32,
    pub z: i32,
}
impl Point {
    pub fn check(self, heights: std::ops::Range<i32>) -> R<()> {
        if !coord(self.x) || !coord(self.z) || !heights.contains(&self.y) {
            Err(invalid("point"))
        } else {
            Ok(())
        }
    }
}
pub struct Query(pub BTreeMap<String, String>);
impl Query {
    pub fn new(raw: Option<String>, allowed: &[&str]) -> R<Self> {
        let pairs: Vec<(String, String)> = serde_urlencoded::from_str(raw.as_deref().unwrap_or(""))
            .map_err(|_| invalid("query"))?;
        let mut q = BTreeMap::new();
        for (k, v) in pairs {
            if !allowed.contains(&k.as_str()) || q.insert(k.clone(), v).is_some() {
                return Err(invalid(&k));
            }
        }
        Ok(Self(q))
    }
    pub fn get(&self, k: &str) -> R<&str> {
        self.0.get(k).map(String::as_str).ok_or_else(|| invalid(k))
    }
    pub fn int(&self, k: &str) -> R<i32> {
        self.get(k)?.parse().map_err(|_| invalid(k))
    }
    pub fn limit(&self) -> R<usize> {
        let n = self
            .0
            .get("limit")
            .map_or(Ok(100), |x| x.parse::<usize>())
            .map_err(|_| invalid("limit"))?;
        if !(1..=1000).contains(&n) {
            return Err(invalid("limit"));
        }
        Ok(n)
    }
}
pub fn cursor(scope: &str, nums: &[u128]) -> String {
    let p = format!(
        "{}:{}",
        hash(scope),
        nums.iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>()
            .join(":")
    );
    hex::encode(p)
}
pub fn decode_cursor(s: &str, scope: &str, n: usize) -> R<Vec<u128>> {
    let p = String::from_utf8(hex::decode(s).map_err(|_| invalid("cursor"))?)
        .map_err(|_| invalid("cursor"))?;
    let mut parts = p.split(':');
    if parts.next() != Some(hash(scope).as_str()) {
        return Err(invalid("cursor"));
    }
    let v = parts.map(|s| count(s, "cursor")).collect::<R<Vec<_>>>()?;
    if v.len() != n {
        return Err(invalid("cursor"));
    }
    Ok(v)
}
