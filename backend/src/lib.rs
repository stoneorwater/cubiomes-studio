mod assets;
mod common;
mod desktop;
mod engine;
mod filter;
mod geometry;
mod job_http;
mod jobs;
mod maps;
mod search_pool;
use axum::{
    body::{to_bytes, Body},
    extract::{Path, Request, State},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
    Json, Router,
};
use clap::Parser;
use common::*;
use engine::Profile;
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    net::SocketAddr,
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tower_http::services::ServeDir;
type App = Arc<Service>;
struct Service {
    profiles: BTreeMap<String, Arc<Profile>>,
    worlds: Mutex<maps::Worlds>,
    tiles: Mutex<maps::Tiles>,
    jobs: Arc<jobs::Jobs>,
    avx: bool,
    cpus: usize,
    host: String,
    auth: Option<String>,
    capacity: Arc<tokio::sync::Semaphore>,
    front: rayon::ThreadPool,
}
impl Service {
    fn profile(&self, id: &str) -> R<Arc<Profile>> {
        self.profiles
            .get(id)
            .cloned()
            .ok_or_else(|| missing("profileId"))
    }
    async fn compute<T: Send + 'static>(&self, f: impl FnOnce() -> R<T> + Send + 'static) -> R<T> {
        let permit = self
            .capacity
            .clone()
            .try_acquire_owned()
            .map_err(|_| busy())?;
        let (tx, rx) = tokio::sync::oneshot::channel();
        self.front.spawn(move || {
            let _p = permit;
            if !tx.is_closed() {
                let _ = tx.send(f());
            }
        });
        rx.await.map_err(internal)?
    }
}
#[derive(Parser)]
#[command(
    version,
    about = "Cubiomes Studio loopback world and seed search service"
)]
struct Cli {
    /// Loopback listener (default 127.0.0.1:0). An explicit bind selects server mode.
    #[arg(long, env = "CUBIOMES_BIND")]
    bind: Option<SocketAddr>,
    #[arg(long)]
    port: Option<u16>,
    /// Serve disk assets in place of the embedded frontend.
    #[arg(long, env = "CUBIOMES_STATIC_DIR")]
    static_dir: Option<PathBuf>,
    /// Load the top-level JSON files in this directory in place of the embedded catalog.
    #[arg(long)]
    profiles_dir: Option<PathBuf>,
    #[arg(long)]
    db: Option<PathBuf>,
    #[arg(long)]
    no_auth_dev: bool,
    #[arg(long)]
    open: bool,
    /// Run without a desktop window.
    #[arg(long, conflicts_with = "open")]
    headless: bool,
    #[arg(long,default_value="auto",value_parser=["auto","scalar","avx2"])]
    simd: String,
    #[arg(long)]
    naive_search: bool,
    #[arg(long)]
    search_workers: Option<usize>,
    /// Interactive tile and point-query workers (default scales with logical CPUs).
    #[arg(long)]
    interactive_workers: Option<std::num::NonZeroUsize>,
    /// Byte budget of the backend tile LRU, in MiB.
    #[arg(long, default_value_t = 1024, value_parser = clap::value_parser!(u32).range(64..=4096))]
    tile_cache_mb: u32,
}
async fn meta(State(a): State<App>) -> Json<Value> {
    Json(
        json!({"apiMajor":1,"engineBuild":BUILD,"upstreamSha":SHA,"logicalCpus":a.cpus,"simdDetected":if is_x86_feature_detected!("avx2"){vec!["sse2","avx2"]}else{vec!["sse2"]},"simdSelected":if a.avx{"avx2"}else{"scalar"},"schemas":{"filter":1,"tile":1,"event":1},"profiles":a.profiles.values().map(|p|&p.summary).collect::<Vec<_>>()}),
    )
}
async fn profile(State(a): State<App>, Path(id): Path<String>) -> R<Json<Value>> {
    Ok(Json(a.profile(&id)?.detail.clone()))
}
async fn guard(State(a): State<App>, mut req: Request, next: Next) -> R<Response> {
    let headers = req.headers();
    let single = |name: &str| {
        let mut it = headers.get_all(name).iter();
        let v = it.next().and_then(|v| v.to_str().ok());
        if it.next().is_some() {
            None
        } else {
            v
        }
    };
    let host = single("host").unwrap_or("");
    // Vite's frozen proxy forwards the original authority (changeOrigin=false).
    let dev_proxy = a.auth.is_none() && host == "127.0.0.1:5173";
    if (host != a.host && !dev_proxy)
        || headers.contains_key("origin") && single("origin") != Some(&format!("http://{host}"))
    {
        return Err(Error(
            403,
            "ORIGIN_DENIED",
            "Host or Origin does not match the listening address".into(),
            None,
        ));
    }
    if req.uri().path().starts_with("/v1/") {
        if let Some(token) = &a.auth {
            if single("authorization") != Some(&format!("Bearer {token}")) {
                return Err(Error(
                    401,
                    "UNAUTHORIZED",
                    "Bearer token required".into(),
                    None,
                ));
            }
        }
        if let Some(q) = req.uri().query() {
            let path = req.uri().path();
            if !(path == "/v1/jobs" && req.method() == "GET"
                || path.ends_with("/structures")
                || path.contains("/tiles/")
                || path.ends_with("/results")
                || path.ends_with("/export"))
            {
                Query::new(Some(q.into()), &[])?;
            }
        }
        if req.method() == "POST" {
            let (parts, body) = req.into_parts();
            let bytes = to_bytes(body, 1 << 20).await.map_err(|_| {
                Error(
                    413,
                    "REQUEST_TOO_LARGE",
                    "JSON body exceeds 1 MiB".into(),
                    None,
                )
            })?;
            req = Request::from_parts(parts, Body::from(bytes));
        }
    }
    Ok(next.run(req).await)
}
#[tokio::main]
pub async fn run(desktop: bool) -> anyhow::Result<()> {
    let c = Cli::parse();
    let open = c.open
        || (desktop && !c.headless && !c.no_auth_dev && c.bind.is_none() && c.port.is_none());
    let mut bind = c
        .bind
        .unwrap_or_else(|| SocketAddr::from(([127, 0, 0, 1], 0)));
    if let Some(port) = c.port {
        bind.set_port(port)
    }
    anyhow::ensure!(bind.ip().is_loopback(), "--bind must use a loopback IP");
    let listener = tokio::net::TcpListener::bind(bind).await?;
    let addr = listener.local_addr()?;
    let detected = is_x86_feature_detected!("avx2");
    anyhow::ensure!(c.simd != "avx2" || detected, "AVX2 unavailable");
    let avx = detected && c.simd != "scalar";
    let cpus = std::thread::available_parallelism()?.get();
    let interactive = c
        .interactive_workers
        .map_or((cpus / 3).clamp(4, 8).min(cpus), |n| n.get());
    anyhow::ensure!(
        interactive <= cpus,
        "--interactive-workers exceeds {cpus} logical CPUs"
    );
    let workers = c
        .search_workers
        .unwrap_or(cpus.saturating_sub(interactive).clamp(1, 16));
    anyhow::ensure!(workers >= 1 && workers <= cpus);
    let profiles = Profile::load(c.profiles_dir.as_deref())?;
    let db = match c.db {
        Some(path) => path,
        None if desktop => {
            PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or_else(|| {
                anyhow::anyhow!("LOCALAPPDATA is unavailable. Supply --db <path>.")
            })?)
            .join("CubiomesStudio/studio.db")
        }
        None => PathBuf::from("data/jobs.sqlite"),
    };
    let jobs = jobs::Jobs::open(&db, profiles.clone(), avx, c.naive_search, cpus, workers)?;
    let auth = (!c.no_auth_dev).then(|| hex::encode(rand::random::<[u8; 32]>()));
    let url = format!(
        "http://{addr}/{}",
        auth.as_ref()
            .map(|t| format!("#token={t}"))
            .unwrap_or_default()
    );
    let app = Arc::new(Service {
        profiles,
        jobs: jobs.clone(),
        avx,
        cpus,
        auth,
        host: addr.to_string(),
        worlds: Mutex::default(),
        tiles: Mutex::new(maps::Tiles::new(c.tile_cache_mb as usize * 1024 * 1024)),
        capacity: Arc::new(tokio::sync::Semaphore::new(64)),
        front: rayon::ThreadPoolBuilder::new()
            .num_threads(interactive)
            .thread_name(|i| format!("interactive-{i}"))
            .build()?,
    });
    let api = Router::new()
        .route("/meta", get(meta))
        .route("/profiles/{id}", get(profile))
        .route("/worlds", post(maps::create))
        .route("/worlds/{id}", delete(maps::delete))
        .route("/worlds/{id}/spawn", get(maps::spawn))
        .route("/worlds/{id}/structures", get(maps::structures))
        .route("/worlds/{id}/samples", post(maps::samples))
        .route("/worlds/{id}/region-export", post(maps::region::export))
        .route(
            "/worlds/{id}/tiles/{layer}/{lod}/{tx}/{tz}",
            get(maps::tile),
        )
        .route("/jobs", post(job_http::create).get(job_http::list))
        .route("/jobs/{id}", get(job_http::get))
        .route("/jobs/{id}/actions", post(job_http::action))
        .route("/jobs/{id}/events", get(job_http::events))
        .route("/jobs/{id}/results", get(job_http::results))
        .route("/jobs/{id}/export", get(job_http::export))
        .fallback(|| async { missing("route").into_response() });
    let routes = Router::new().nest("/v1", api);
    let routes = match c.static_dir {
        Some(dir) => routes.fallback_service(ServeDir::new(dir)),
        None => routes.fallback_service(get(assets::frontend)),
    };
    let routes = routes
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .with_state(app);
    println!("Cubiomes Studio {url}");
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let server = axum::serve(listener, routes).with_graceful_shutdown(async {
        let _ = stopped.await;
    });
    let server = std::future::IntoFuture::into_future(server);
    tokio::pin!(server);
    let exit = async {
        if open {
            let mut window = desktop::Window::launch(&url)?;
            tokio::select! { result = window.closed() => result, ctrl = tokio::signal::ctrl_c() => Ok(ctrl?) }
        } else {
            Ok(tokio::signal::ctrl_c().await?)
        }
    };
    let result = tokio::select! {
        result = &mut server => return Ok(result?),
        result = exit => result,
    };
    let _ = stop.send(());
    jobs.shutdown().await?;
    // An abandoned HTTP body or a slow reader must not retain the desktop process.
    if let Ok(drain) = tokio::time::timeout(std::time::Duration::from_secs(2), server).await {
        drain?;
    }
    result
}
