//! Necessary placement conditions for a disk, before any full-seed noise.
use crate::{
    common::*,
    engine::{candidate48, Pos, StructureType},
};
use std::sync::atomic::{AtomicBool, Ordering};

pub fn dist(a: Pos, b: Pos) -> i64 {
    i64::from(a.x - b.x).pow(2) + i64::from(a.z - b.z).pow(2)
}

pub fn poll(stop: &AtomicBool) -> R<()> {
    if stop.load(Ordering::Relaxed) {
        Err(conflict("STATE_CONFLICT"))
    } else {
        Ok(())
    }
}

#[derive(Clone, Copy)]
pub struct Disk {
    pub center: Pos,
    pub radius: i32,
}
impl Disk {
    fn contains(self, p: Pos) -> bool {
        coord(p.x) && coord(p.z) && dist(self.center, p) <= i64::from(self.radius).pow(2)
    }
    fn regions(self, t: &StructureType) -> [i32; 4] {
        let c = self.center;
        let r = self.radius;
        [
            (c.x - r).max(-DOMAIN),
            (c.z - r).max(-DOMAIN),
            (c.x + r).min(DOMAIN - 1),
            (c.z + r).min(DOMAIN - 1),
        ]
        .map(|x| x.div_euclid(t.span))
    }
    pub fn visit(
        self,
        mc: i32,
        seed: u64,
        t: &StructureType,
        stop: &AtomicBool,
        mut visit: impl FnMut(Pos) -> bool,
    ) -> R<bool> {
        let [x0, z0, x1, z1] = self.regions(t);
        for rz in z0..=z1 {
            for rx in x0..=x1 {
                if (rx - x0) % 64 == 0 {
                    poll(stop)?;
                }
                if let Some(p) = candidate48(mc, t.code, seed, rx, rz) {
                    if self.contains(p) && visit(p) {
                        return Ok(true);
                    }
                }
            }
        }
        Ok(false)
    }
}

// Hut and monument grids have a single anchor in [0,extent] on both axes.
// D < span excludes cells two columns/rows apart. Four distinct cells
// therefore fill a 2x2 square. Its SW and NE anchors must be within D.
pub fn corner_quad(t: &StructureType, count: usize, pair: i32) -> bool {
    count == 4 && matches!(t.code, 3 | 8) && pair <= 256 && pair < t.span
}

pub fn visit_quads(
    disk: Disk,
    mc: i32,
    seed: u64,
    t: &StructureType,
    pair: i32,
    stop: &AtomicBool,
    mut visit: impl FnMut([Pos; 4]) -> bool,
) -> R<bool> {
    let d2 = i64::from(pair).pow(2);
    if 2 * i64::from(t.span - t.extent).pow(2) > d2 {
        return Ok(false);
    }
    let [x0, z0, x1, z1] = disk.regions(t);
    for rz in z0..z1 {
        poll(stop)?;
        for rx in x0..x1 {
            let at = |dx, dz| {
                candidate48(mc, t.code, seed, rx + dx, rz + dz).filter(|&p| disk.contains(p))
            };
            let Some(a) = at(0, 0) else { continue };
            let nearest = Pos {
                x: (rx + 1) * t.span,
                z: (rz + 1) * t.span,
            };
            if dist(a, nearest) > d2 {
                continue;
            }
            let Some(d) = at(1, 1).filter(|&d| dist(a, d) <= d2) else {
                continue;
            };
            let Some(b) = at(1, 0).filter(|&p| dist(a, p) <= d2 && dist(d, p) <= d2) else {
                continue;
            };
            let Some(c) =
                at(0, 1).filter(|&p| dist(a, p) <= d2 && dist(d, p) <= d2 && dist(b, p) <= d2)
            else {
                continue;
            };
            if visit([a, b, c, d]) {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

// Preserve the public three-valued comparison budget. A geometry rejection
// may only bypass legacy enumeration if that enumeration cannot exhaust it.
pub fn bounded_quad(disk: Disk, t: &StructureType) -> bool {
    let [x0, z0, x1, z1] = disk.regions(t);
    let n = i64::from(x1 - x0 + 1) * i64::from(z1 - z0 + 1);
    // <= 4n edges and <= 4n triangles (four triples per 2x2 corner).
    n * (1 + 9 * n) <= 1_000_000
}
pub fn bounded_search(n: usize, count: usize) -> bool {
    let mut combinations = 1usize;
    let mut total = 0;
    for k in 1..=count.min(n) {
        combinations = combinations.saturating_mul(n + 1 - k) / k;
        total += combinations;
        if total > 1_000_000 {
            return false;
        }
    }
    true
}

// A partial clique has a unique first vertex in any total ordering. Its
// remaining vertices are among that vertex's forward neighbors. This bound
// often admits sparse large grids even when C(n,k) alone is inconclusive.
pub fn bounded_geometry(points: &[Pos], count: usize, pair: i32, stop: &AtomicBool) -> R<bool> {
    let n = points.len();
    if bounded_search(n, count) {
        return Ok(true);
    }
    if n > 999 {
        return Ok(false);
    }
    let d2 = i64::from(pair).pow(2);
    let mut prefixes = 1usize;
    for (i, &p) in points.iter().enumerate() {
        poll(stop)?;
        let degree = points[i + 1..]
            .iter()
            .filter(|&&q| dist(p, q) <= d2)
            .count();
        prefixes += 1;
        let mut tuples = 1usize;
        for k in 1..=degree.min(count - 2) {
            tuples = tuples.saturating_mul(degree + 1 - k) / k;
            prefixes += tuples;
            if n * prefixes > 1_000_000 {
                return Ok(false);
            }
        }
    }
    Ok(n * prefixes <= 1_000_000)
}

// For each possible first vertex, search its D-neighborhood for a compatible
// (k-1)-tuple. Every vertex in a clique has degree at least k-1.
pub fn members(
    points: &[Pos],
    count: usize,
    pair: i32,
    stop: &AtomicBool,
    neighbors: &mut Vec<usize>,
    members: &mut Vec<Pos>,
    first_only: bool,
) -> R<bool> {
    fn extend(
        points: &[Pos],
        neighbors: &[usize],
        chosen: &mut [usize; 8],
        depth: usize,
        count: usize,
        d2: i64,
        stop: &AtomicBool,
    ) -> R<bool> {
        if depth == count {
            return Ok(true);
        }
        for (k, &v) in neighbors.iter().enumerate() {
            if k % 64 == 0 {
                poll(stop)?;
            }
            if neighbors.len() - k < count - depth {
                break;
            }
            if chosen[..depth]
                .iter()
                .all(|&u| dist(points[u], points[v]) <= d2)
            {
                chosen[depth] = v;
                if extend(
                    points,
                    &neighbors[k + 1..],
                    chosen,
                    depth + 1,
                    count,
                    d2,
                    stop,
                )? {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
    members.clear();
    let d2 = i64::from(pair).pow(2);
    for (i, &p) in points.iter().enumerate() {
        poll(stop)?;
        neighbors.clear();
        neighbors.extend((0..points.len()).filter(|&j| j != i && dist(p, points[j]) <= d2));
        if neighbors.len() + 1 < count {
            continue;
        }
        let mut chosen = [i; 8];
        if extend(points, neighbors, &mut chosen, 1, count, d2, stop)? {
            if first_only {
                return Ok(true);
            }
            members.push(p);
        }
    }
    Ok(!members.is_empty())
}
