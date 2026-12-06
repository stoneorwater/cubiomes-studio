use crate::search_pool::SearchPool;
use crate::{
    common::*,
    engine::Profile,
    filter::{evaluate, Expr, Scratch, SearchPlan},
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    fs::File,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use uuid::Uuid;

thread_local! {
    static WORKER: std::cell::RefCell<Scratch> = Default::default();
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SeedRange {
    pub first: String,
    pub last: String,
}
fn default_range() -> SeedRange {
    SeedRange {
        first: "0".into(),
        last: "65535".into(),
    }
}
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub request_id: Uuid,
    pub profile_id: String,
    #[serde(default = "default_range")]
    pub seed_range: SeedRange,
    pub filter_version: i32,
    pub filter: Expr,
    pub workers: Option<usize>,
}
pub struct Jobs {
    db: Mutex<Connection>,
    _lock: File,
    flags: Mutex<HashMap<String, Arc<AtomicBool>>>,
    control: Mutex<()>,
    closing: AtomicBool,
    pool: SearchPool,
    profiles: BTreeMap<String, Arc<Profile>>,
    avx: bool,
    naive: bool,
    default_workers: usize,
    cpus: usize,
    pub notify: tokio::sync::Notify,
}
fn read_json(s: String) -> R<Value> {
    serde_json::from_str(&s).map_err(internal)
}
fn snapshot(db: &Connection, id: &str) -> R<Value> {
    let s = db
        .query_row("SELECT snapshot FROM jobs WHERE id=?", [id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| missing("jobId"))?;
    read_json(s)
}
fn number(j: &Value, k: &str) -> u128 {
    j[k].as_str().unwrap().parse().unwrap()
}
fn save(db: &Connection, j: &Value) -> R<()> {
    db.execute(
        "UPDATE jobs SET snapshot=? WHERE id=?",
        params![j.to_string(), j["jobId"].as_str()],
    )?;
    Ok(())
}
fn event(db: &Connection, j: &mut Value, name: &str, data: Option<Value>) -> R<()> {
    let n = number(j, "lastEventId") + 1;
    j["lastEventId"] = json!(n.to_string());
    db.execute(
        "INSERT INTO events(job,n,kind,data) VALUES(?,?,?,?)",
        params![
            j["jobId"].as_str(),
            format!("{n:020}"),
            name,
            data.as_ref().unwrap_or(j).to_string()
        ],
    )?;
    if n > 4096 {
        db.execute(
            "DELETE FROM events WHERE job=? AND n<=?",
            params![j["jobId"].as_str(), format!("{:020}", n - 4096)],
        )?;
    }
    Ok(())
}
fn set_state(db: &Connection, j: &mut Value, s: &str) -> R<()> {
    j["state"] = json!(s);
    if s != "running" {
        j["seedsPerSec"] = json!(0.0)
    }
    event(db, j, "state", None)?;
    save(db, j)
}
pub type EventRow = (u128, String, String);
fn background_priority(_: usize) {
    #[cfg(windows)]
    unsafe {
        extern "system" {
            fn GetCurrentThread() -> *mut std::ffi::c_void;
            fn SetThreadPriority(thread: *mut std::ffi::c_void, priority: i32) -> i32;
        }
        SetThreadPriority(GetCurrentThread(), -1); // THREAD_PRIORITY_BELOW_NORMAL
    }
}
impl Jobs {
    pub fn open(
        path: &Path,
        profiles: BTreeMap<String, Arc<Profile>>,
        avx: bool,
        naive: bool,
        cpus: usize,
        default_workers: usize,
    ) -> anyhow::Result<Arc<Self>> {
        if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
            std::fs::create_dir_all(parent)?;
        }
        let lock = File::options()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(format!("{}.lock", path.display()))?;
        lock.try_lock()?;
        let mut db = Connection::open(path)?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
          CREATE TABLE IF NOT EXISTS jobs(id TEXT UNIQUE NOT NULL,request_id TEXT UNIQUE NOT NULL,request TEXT NOT NULL,snapshot TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS results(job TEXT NOT NULL REFERENCES jobs(id),seed TEXT NOT NULL,n TEXT NOT NULL,kind TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(job,seed),UNIQUE(job,n));
          CREATE INDEX IF NOT EXISTS page ON results(job,kind,n);
          CREATE TABLE IF NOT EXISTS work(job TEXT PRIMARY KEY REFERENCES jobs(id),base_trials TEXT NOT NULL,full_checks TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS events(job TEXT NOT NULL REFERENCES jobs(id),n TEXT NOT NULL,kind TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(job,n));")?;
        let tx = db.transaction()?;
        let ids=tx.prepare("SELECT id FROM jobs WHERE json_extract(snapshot,'$.state') IN ('queued','running','pausing','cancelling')")?.query_map([],|r|r.get::<_,String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
        for id in ids {
            let mut j = snapshot(&tx, &id)?;
            let target = if j["state"] == "cancelling" {
                "cancelled"
            } else {
                "paused"
            };
            set_state(&tx, &mut j, target)?;
        }
        tx.commit()?;
        Ok(Arc::new(Self {
            db: Mutex::new(db),
            _lock: lock,
            flags: Mutex::new(HashMap::new()),
            control: Mutex::new(()),
            closing: AtomicBool::new(false),
            pool: SearchPool::new(cpus, background_priority)?,
            profiles,
            avx,
            naive,
            cpus,
            default_workers,
            notify: tokio::sync::Notify::new(),
        }))
    }
    pub fn get(&self, id: &str) -> R<Value> {
        snapshot(&self.db.lock().unwrap(), id)
    }
    pub fn list(&self, q: &Query) -> R<Value> {
        let limit = q.limit()?;
        let db = self.db.lock().unwrap();
        let (after, hi) = if let Some(c) = q.0.get("cursor") {
            let v = decode_cursor(c, "jobs", 2)?;
            (v[0], v[1])
        } else {
            (
                0,
                db.query_row("SELECT coalesce(max(rowid),0) FROM jobs", [], |r| {
                    r.get::<_, u64>(0)
                })? as u128,
            )
        };
        let mut st = db.prepare(
            "SELECT rowid,snapshot FROM jobs WHERE rowid>? AND rowid<=? ORDER BY rowid LIMIT ?",
        )?;
        let rows = st
            .query_map(
                params![
                    i64::try_from(after).map_err(|_| invalid("cursor"))?,
                    i64::try_from(hi).map_err(|_| invalid("cursor"))?,
                    limit + 1
                ],
                |r| Ok((r.get::<_, u64>(0)?, r.get::<_, String>(1)?)),
            )?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let next = (rows.len() > limit).then(|| cursor("jobs", &[rows[limit - 1].0 as u128, hi]));
        let items = rows
            .into_iter()
            .take(limit)
            .map(|r| read_json(r.1))
            .collect::<R<Vec<_>>>()?;
        Ok(json!({"items":items,"nextCursor":next}))
    }
    pub fn create(self: &Arc<Self>, mut req: Request) -> R<Value> {
        let _control = self.control.lock().unwrap();
        if self.is_closing() {
            return Err(busy());
        }
        let p = self
            .profiles
            .get(&req.profile_id)
            .ok_or_else(|| missing("profileId"))?;
        let first = seed(&req.seed_range.first)?;
        let last = seed(&req.seed_range.last)?;
        if first > last || req.filter_version != 1 {
            return Err(invalid("seedRange/filterVersion"));
        }
        req.filter.validate(p)?;
        let workers = req.workers.unwrap_or(self.default_workers);
        if !(1..=self.cpus).contains(&workers) {
            return Err(invalid("workers"));
        }
        req.workers = Some(workers);
        let canonical = serde_json::to_string(&req).map_err(internal)?;
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction()?;
        if let Some((old, id)) = tx
            .query_row(
                "SELECT request,id FROM jobs WHERE request_id=?",
                [req.request_id.to_string()],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()?
        {
            return if old == canonical {
                snapshot(&tx, &id)
            } else {
                Err(conflict("REQUEST_ID_CONFLICT"))
            };
        }
        if self.flags.lock().unwrap().len() >= 32 {
            return Err(busy());
        }
        let id = Uuid::new_v4().to_string();
        let total = (last as i128 - first as i128 + 1).to_string();
        let mut j = json!({"jobId":id,"profileId":p.id,"rulesHash":p.rules,"engineBuild":BUILD,"seedRange":req.seed_range,"state":"queued","checked":"0","total":total,"matches":"0","unknown":"0","seedsPerSec":0.0,"lastEventId":"0","error":null});
        tx.execute(
            "INSERT INTO jobs VALUES(?,?,?,?)",
            params![id, req.request_id.to_string(), canonical, j.to_string()],
        )?;
        set_state(&tx, &mut j, "queued")?;
        tx.commit()?;
        self.launch(id, req);
        Ok(j)
    }
    fn launch(self: &Arc<Self>, id: String, req: Request) {
        let flag = Arc::new(AtomicBool::new(false));
        self.flags.lock().unwrap().insert(id.clone(), flag.clone());
        let jobs = self.clone();
        std::thread::spawn(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                jobs.run(&id, req, &flag)
            }))
            .unwrap_or_else(|_| Err(internal("seed worker panicked")));
            if let Err(e) = result {
                eprintln!("Job {id}: {e}");
                let _ = jobs.fail(&id, e);
            }
            let mut flags = jobs.flags.lock().unwrap();
            if flags.get(&id).is_some_and(|f| Arc::ptr_eq(f, &flag)) {
                flags.remove(&id);
            }
            jobs.notify.notify_waiters();
        });
    }
    fn fail(&self, id: &str, e: Error) -> R<()> {
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction()?;
        let mut j = snapshot(&tx, id)?;
        j["error"] = e.body();
        set_state(&tx, &mut j, "failed")?;
        tx.commit()?;
        Ok(())
    }
    fn transition(&self, id: &str, begin: bool) -> R<Value> {
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction()?;
        let mut j = snapshot(&tx, id)?;
        let state = match j["state"].as_str() {
            Some("queued") if begin => Some("running"),
            Some("pausing") => Some("paused"),
            Some("cancelling") => Some("cancelled"),
            _ => None,
        };
        if let Some(s) = state {
            set_state(&tx, &mut j, s)?;
        }
        tx.commit()?;
        self.notify.notify_waiters();
        Ok(j)
    }
    fn run(&self, id: &str, req: Request, flag: &Arc<AtomicBool>) -> R<()> {
        let j = self.transition(id, true)?;
        if j["state"] != "running" {
            return Ok(());
        }
        let p = &self.profiles[&req.profile_id];
        let total = number(&j, "total");
        let mut checked = number(&j, "checked");
        let first = seed(&req.seed_range.first)? as i128;
        let workers = req.workers.unwrap();
        let start = Instant::now();
        let mut last_event = start;
        let mut history = VecDeque::new();
        let counters = self
            .db
            .lock()
            .unwrap()
            .query_row(
                "SELECT base_trials,full_checks FROM work WHERE job=?",
                [id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()?;
        let (mut base_trials, mut full_checks) = if let Some((b, f)) = counters {
            (count(&b, "base_trials")?, count(&f, "full_checks")?)
        } else {
            (0, 0)
        };
        let mut per_worker = 4usize;
        let plan = Arc::new(SearchPlan::new(req.filter, p, self.naive));
        let (avx, naive) = (self.avx, self.naive);
        while checked < total {
            if flag.load(Ordering::Acquire) {
                break;
            }
            let n = ((workers * per_worker) as u128).min(total - checked) as usize;
            let before = Instant::now();
            let (token, plan, profile) = (flag.clone(), plan.clone(), p.clone());
            let chunks = self.pool.map(flag, n.div_ceil(per_worker), move |part| {
                crate::engine::interruptible(&token, || {
                    WORKER.with_borrow_mut(|scratch| {
                        let mut results = vec![];
                        let (mut bases, mut full) = (0usize, 0usize);
                        for i in part * per_worker..n.min((part + 1) * per_worker) {
                            if token.load(Ordering::Relaxed) {
                                return Err(conflict("STATE_CONFLICT"));
                            }
                            let s = (first + checked as i128 + i as i128) as i64;
                            let (d, tested_base, tested_full) = if naive {
                                evaluate(
                                    &profile,
                                    s,
                                    &plan,
                                    avx,
                                    true,
                                    &token,
                                    &mut Scratch::default(),
                                )?
                            } else {
                                evaluate(&profile, s, &plan, avx, false, &token, scratch)?
                            };
                            bases += usize::from(tested_base);
                            full += usize::from(tested_full);
                            if d.truth != Some(false) {
                                results.push((
                                    s,
                                    if d.truth.is_some() {
                                        "match"
                                    } else {
                                        "unknown"
                                    },
                                    d.w,
                                ));
                            }
                        }
                        Ok((results, bases, full))
                    })
                })
            });
            if flag.load(Ordering::Acquire) {
                break;
            }
            let mut db = self.db.lock().unwrap();
            let tx = db.transaction()?;
            let mut j = snapshot(&tx, id)?;
            if j["state"] != "running" || flag.load(Ordering::Acquire) {
                break;
            }
            let chunks = chunks?;
            let full = chunks.iter().map(|(_, _, n)| n).sum::<usize>();
            full_checks += full as u128;
            base_trials += chunks.iter().map(|(_, n, _)| n).sum::<usize>() as u128;
            tx.execute(
                "INSERT OR REPLACE INTO work(job,base_trials,full_checks) VALUES(?,?,?)",
                params![id, base_trials.to_string(), full_checks.to_string()],
            )?;
            let mut matches = number(&j, "matches");
            let mut unknown = number(&j, "unknown");
            let old = (matches, unknown);
            {
                let mut ins = tx.prepare_cached(
                    "INSERT INTO results(job,seed,n,kind,data) VALUES(?,?,?,?,?)",
                )?;
                for (s, k, w) in chunks.into_iter().flat_map(|(rows, _, _)| rows) {
                    if flag.load(Ordering::Acquire) {
                        break;
                    }
                    if k == "match" {
                        matches += 1
                    } else {
                        unknown += 1
                    }
                    let seq = matches + unknown;
                    let v = json!({"seq":seq.to_string(),"seed":s.to_string(),"kind":k,"profileId":p.id,"rulesHash":p.rules,"witnesses":w});
                    ins.execute(params![
                        id,
                        s.to_string(),
                        format!("{seq:020}"),
                        k,
                        v.to_string()
                    ])?;
                }
            }
            // Dropping this uncommitted transaction discards the complete
            // batch, including work counters. Resume starts at the last commit.
            if flag.load(Ordering::Acquire) {
                break;
            }
            checked += n as u128;
            j["checked"] = json!(checked.to_string());
            j["matches"] = json!(matches.to_string());
            j["unknown"] = json!(unknown.to_string());
            let now = Instant::now();
            // Every committed placement rejection is a completed seed decision.
            history.push_back((now, n));
            while history
                .front()
                .is_some_and(|(t, _)| now.duration_since(*t) > Duration::from_secs(5))
            {
                history.pop_front();
            }
            j["seedsPerSec"] = json!(
                history.iter().map(|(_, n)| n).sum::<usize>() as f64
                    / now.duration_since(start).as_secs_f64().clamp(0.001, 5.0)
            );
            if (matches, unknown) != old {
                event(
                    &tx,
                    &mut j,
                    "results",
                    Some(
                        json!({"jobId":id,"throughSeq":(matches+unknown).to_string(),"addedMatches":(matches-old.0).to_string(),"addedUnknown":(unknown-old.1).to_string()}),
                    ),
                )?
            }
            if checked == total {
                set_state(&tx, &mut j, "completed")?
            } else {
                if now.duration_since(last_event) >= Duration::from_millis(250) {
                    event(&tx, &mut j, "progress", None)?;
                    last_event = now;
                }
                save(&tx, &j)?
            }
            tx.commit()?;
            drop(db);
            self.notify.notify_waiters();
            per_worker = ((per_worker as f64 * 0.034 / before.elapsed().as_secs_f64().max(0.001))
                as usize)
                .clamp(1, 32768);
        }
        if checked < total {
            // An action raises the token before waiting for SQLite. Wait only
            // after every active chunk has returned and the DB lock is released.
            let _control = self.control.lock().unwrap();
            if self.transition(id, false)?["state"] == "running" {
                return Err(internal(
                    "Search interrupted before stop action was persisted",
                ));
            }
        }
        Ok(())
    }
    pub fn action(self: &Arc<Self>, id: &str, action: &str) -> R<Value> {
        let _control = self.control.lock().unwrap();
        if action == "resume" && self.is_closing() {
            return Err(busy());
        }
        if matches!(action, "pause" | "cancel") {
            if let Some(f) = self.flags.lock().unwrap().get(id) {
                self.pool.stop(f);
            }
        }
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction()?;
        let mut j = snapshot(&tx, id)?;
        let state = j["state"].as_str().unwrap();
        let target = match (action, state) {
            ("pause", "paused" | "pausing")
            | ("resume", "running" | "queued")
            | ("cancel", "cancelled" | "cancelling") => return Ok(j),
            ("pause", "queued" | "running") => "pausing",
            ("cancel", "paused") => "cancelled",
            ("cancel", "queued" | "running" | "pausing") => "cancelling",
            ("resume", "paused") => "queued",
            ("resume" | "cancel" | "pause", _) => return Err(conflict("STATE_CONFLICT")),
            _ => return Err(invalid("action")),
        };
        let mut request = None;
        if target == "queued" {
            if self.flags.lock().unwrap().len() >= 32 {
                return Err(busy());
            }
            let p = self.profiles.get(j["profileId"].as_str().unwrap());
            if j["engineBuild"] != BUILD || !p.is_some_and(|p| j["rulesHash"] == p.rules) {
                return Err(conflict("ENGINE_MISMATCH"));
            }
            let s: String =
                tx.query_row("SELECT request FROM jobs WHERE id=?", [id], |r| r.get(0))?;
            request = Some(serde_json::from_str(&s).map_err(internal)?);
        }
        set_state(&tx, &mut j, target)?;
        tx.commit()?;
        if let Some(r) = request {
            self.launch(id.to_owned(), r)
        }
        self.notify.notify_waiters();
        Ok(j)
    }
    pub fn is_closing(&self) -> bool {
        self.closing.load(Ordering::Acquire)
    }
    pub async fn shutdown(self: &Arc<Self>) -> R<()> {
        let ids: Vec<_> = {
            let _control = self.control.lock().unwrap();
            self.closing.store(true, Ordering::Release);
            self.flags.lock().unwrap().keys().cloned().collect()
        };
        self.notify.notify_waiters();
        for id in ids {
            if let Err(e) = self.action(&id, "pause") {
                // The job may have completed or been cancelled since the snapshot.
                if e.1 != "STATE_CONFLICT" {
                    return Err(e);
                }
            }
        }
        loop {
            let wake = self.notify.notified();
            tokio::pin!(wake);
            wake.as_mut().enable();
            if self.flags.lock().unwrap().is_empty() {
                return Ok(());
            }
            wake.await;
        }
    }
    pub fn page(&self, id: &str, kind: &str, after: u128, hi: u128, limit: usize) -> R<Vec<Value>> {
        let db = self.db.lock().unwrap();
        let mut st = db.prepare_cached(
            "SELECT data FROM results WHERE job=? AND kind=? AND n>? AND n<=? ORDER BY n LIMIT ?",
        )?;
        let rows = st
            .query_map(
                params![id, kind, format!("{after:020}"), format!("{hi:020}"), limit],
                |r| r.get::<_, String>(0),
            )?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows.into_iter().map(read_json).collect()
    }
    pub fn water(&self, id: &str) -> R<u128> {
        let j = self.get(id)?;
        Ok(number(&j, "matches") + number(&j, "unknown"))
    }
    pub fn events(&self, id: &str, after: u128) -> R<Vec<EventRow>> {
        let db = self.db.lock().unwrap();
        let j = snapshot(&db, id)?;
        let end = number(&j, "lastEventId");
        if after > end {
            return Err(invalid("Last-Event-ID"));
        }
        if after + 4096 < end {
            return Err(Error(
                410,
                "CURSOR_EXPIRED",
                "Event history expired".into(),
                None,
            ));
        }
        let mut st = db.prepare_cached(
            "SELECT n,kind,data FROM events WHERE job=? AND n>? ORDER BY n LIMIT 128",
        )?;
        let rows = st
            .query_map(params![id, format!("{after:020}")], |r| {
                Ok((
                    r.get::<_, String>(0)?.parse().unwrap(),
                    r.get(1)?,
                    r.get(2)?,
                ))
            })?
            .collect::<rusqlite::Result<_>>()?;
        Ok(rows)
    }
}
