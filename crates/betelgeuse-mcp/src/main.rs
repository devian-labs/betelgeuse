//! Betelgeuse MCP server: gives AI agents structured access to a Betelgeuse workspace (a folder of
//! Markdown notes tracked in git). One small program, no Node.js or git needed.
//!
//!   betelgeuse-mcp --workspace ~/Betelgeuse                 # stdio
//!   betelgeuse-mcp --workspace ~/Betelgeuse --http 3917     # Streamable HTTP on 127.0.0.1:3917/mcp
//!   betelgeuse-mcp --workspace ~/Betelgeuse --read-only     # no write tools
//!
//! Over HTTP, requests must come from this computer (the Host and Origin are checked, so a web page
//! can't reach the server through DNS rebinding). Serving other machines (`--host 0.0.0.0`) needs
//! `--token`, which clients send as `Authorization: Bearer <token>`.

mod database;
mod server;
mod tools;
mod workspace;

use rmcp::ServiceExt;
use server::Server;
use std::path::PathBuf;
use std::sync::Arc;
use workspace::Workspace;

struct Options {
    workspace: Option<String>,
    http: Option<u16>,
    host: String,
    token: Option<String>,
    read_only: bool,
}

const USAGE: &str = "usage: betelgeuse-mcp [--workspace <folder>] [--read-only] [--http <port> [--host <address>] [--token <secret>]]";

fn options() -> Result<Options, String> {
    let mut o = Options { workspace: None, http: None, host: "127.0.0.1".into(), token: std::env::var("BETELGEUSE_MCP_TOKEN").ok(), read_only: false };
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        let (flag, inline) = match arg.split_once('=') {
            Some((f, v)) if f.starts_with("--") => (f.to_string(), Some(v.to_string())),
            _ => (arg.clone(), None),
        };
        let mut value = || inline.clone().or_else(|| args.next()).ok_or_else(|| format!("{flag} needs a value\n{USAGE}"));
        match flag.as_str() {
            "--workspace" | "--vault" => o.workspace = Some(value()?),
            "--http" => o.http = Some(value()?.parse().map_err(|_| format!("--http needs a port number\n{USAGE}"))?),
            "--host" => o.host = value()?,
            "--token" => o.token = Some(value()?),
            "--read-only" => o.read_only = true,
            "--version" | "-V" => {
                println!("betelgeuse-mcp {}", env!("CARGO_PKG_VERSION"));
                std::process::exit(0);
            }
            "--help" | "-h" => {
                println!("{USAGE}");
                std::process::exit(0);
            }
            other => return Err(format!("unknown option {other}\n{USAGE}")),
        }
    }
    Ok(o)
}

fn expand_home(p: &str) -> PathBuf {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    match (p.strip_prefix('~'), home) {
        (Some(rest), Some(home)) => home.join(rest.trim_start_matches(['/', '\\'])),
        _ => PathBuf::from(p),
    }
}

#[tokio::main]
async fn main() {
    if let Err(e) = run().await {
        eprintln!("betelgeuse-mcp: {e}");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), String> {
    let o = options()?;
    let given = o
        .workspace
        .clone()
        .or_else(|| std::env::var("BETELGEUSE_WORKSPACE").ok())
        .or_else(|| std::env::var("BETELGEUSE_VAULT").ok())
        .unwrap_or_else(|| "~/Betelgeuse".into());
    let root = expand_home(&given);
    let root = std::path::absolute(&root).unwrap_or(root);
    if !root.is_dir() {
        return Err(format!("workspace folder not found: {}\nPass --workspace <path> or set BETELGEUSE_WORKSPACE.", root.display()));
    }
    let server = Server { workspace: Arc::new(Workspace::new(root.clone())), read_only: o.read_only };
    let mode = if o.read_only { " (read-only)" } else { "" };
    match o.http {
        None => {
            let running = server.serve(rmcp::transport::stdio()).await.map_err(|e| e.to_string())?;
            eprintln!("betelgeuse-mcp: serving workspace {} over stdio{mode}", root.display());
            running.waiting().await.map_err(|e| e.to_string())?;
        }
        Some(port) => http::serve(server, &o.host, port, o.token, &root, mode).await?,
    }
    Ok(())
}

mod http {
    use super::Server;
    use axum::extract::Request;
    use axum::http::StatusCode;
    use axum::middleware::{self, Next};
    use axum::response::Response;
    use rmcp::transport::streamable_http_server::{session::local::LocalSessionManager, StreamableHttpServerConfig, StreamableHttpService};
    use std::path::Path;

    fn is_loopback(host: &str) -> bool {
        matches!(host, "127.0.0.1" | "::1" | "localhost") || host.starts_with("127.")
    }

    /// `http://localhost:5173`, `http://127.0.0.1`, `http://[::1]:3000` and the like.
    fn local_origin(origin: &str) -> bool {
        let Some((_, rest)) = origin.split_once("://") else { return false };
        let host = match rest.strip_prefix('[') {
            Some(v6) => v6.split(']').next().unwrap_or(""),
            None => rest.split([':', '/']).next().unwrap_or(""),
        };
        is_loopback(host) || host.ends_with(".localhost")
    }

    pub async fn serve(server: Server, host: &str, port: u16, token: Option<String>, root: &Path, mode: &str) -> Result<(), String> {
        let token = token.filter(|t| !t.is_empty());
        if !is_loopback(host) && token.is_none() {
            return Err(format!("serving on {host} lets other computers reach your notes: pass --token <secret> (or set BETELGEUSE_MCP_TOKEN) so only clients that know it can"));
        }
        let mut config = StreamableHttpServerConfig::default();
        if !is_loopback(host) {
            // Other machines name this one however they reach it; the token is what's checked.
            config = config.with_allowed_hosts(Vec::<String>::new());
        }
        let service: StreamableHttpService<Server, LocalSessionManager> = StreamableHttpService::new(move || Ok(server.clone()), Default::default(), config);
        let mut router = axum::Router::new().route_service("/mcp", service);
        if is_loopback(host) {
            // Browsers send the page's Origin: only pages on this computer may call the server.
            router = router.layer(middleware::from_fn(|req: Request, next: Next| async move {
                let origin = req.headers().get("origin").map(|v| v.to_str().unwrap_or("").to_string());
                match origin {
                    Some(o) if !local_origin(&o) => Err(StatusCode::FORBIDDEN),
                    _ => Ok::<Response, StatusCode>(next.run(req).await),
                }
            }));
        }
        if let Some(token) = token {
            let expected = format!("Bearer {token}");
            router = router.layer(middleware::from_fn(move |req: Request, next: Next| {
                let ok = req.headers().get("authorization").and_then(|v| v.to_str().ok()) == Some(expected.as_str());
                async move {
                    if ok {
                        Ok::<Response, StatusCode>(next.run(req).await)
                    } else {
                        Err(StatusCode::UNAUTHORIZED)
                    }
                }
            }));
        }
        let listener = tokio::net::TcpListener::bind((host, port)).await.map_err(|e| format!("can't listen on {host}:{port}: {e}"))?;
        eprintln!("betelgeuse-mcp: serving workspace {} at http://{host}:{port}/mcp{mode}", root.display());
        axum::serve(listener, router).await.map_err(|e| e.to_string())
    }
}
