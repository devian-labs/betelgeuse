//! Signing in with GitHub, through the same GitHub App as the web app (Betelgeuse Web), with
//! GitHub's device flow: the phone shows a code, the person approves it on github.com, and the
//! app gets a token for just the repositories they gave the app. The device flow needs only the
//! app's client ID (public), and its tokens refresh without the client secret, so nothing here
//! goes through our servers.
//!
//! Tokens stay in Rust: the page sees the code to type, the account and the repositories.
use serde::{Deserialize, Serialize};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The GitHub App's client ID (github.com/apps/betelgeuse-web). Not a secret.
const CLIENT_ID: &str = "Iv23liW0IrHZcD6KVTsy";
const APP_SLUG: &str = "betelgeuse-web";
const WEB: &str = "https://github.com";
const API: &str = "https://api.github.com";
/// Refresh an access token this long before it expires.
const REFRESH_BEFORE_MS: u64 = 5 * 60_000;

static AGENT: LazyLock<ureq::Agent> = LazyLock::new(|| {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(30)))
        // GitHub's errors come back as JSON with a status; read them instead of failing.
        .http_status_as_error(false)
        .user_agent(concat!("Betelgeuse/", env!("CARGO_PKG_VERSION"), " (mobile)"))
        .build()
        .into()
});

/// GitHub's tokens for the signed-in person, kept in sync.json.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Tokens {
    pub access: String,
    /// When the access token expires, in milliseconds since 1970; None for one that doesn't.
    pub expires: Option<u64>,
    pub refresh: Option<String>,
    pub login: String,
}

#[derive(Serialize, Clone)]
pub struct Account {
    login: String,
    name: String,
    email: String,
}

/// Signed in, but not connected to a repository yet.
struct Pending {
    tokens: Tokens,
    account: Account,
}

static DEVICE: Mutex<Option<String>> = Mutex::new(None);
static SIGNED_IN: Mutex<Option<Pending>> = Mutex::new(None);

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn unreachable(e: impl std::fmt::Display) -> String {
    format!("Couldn't reach GitHub: {e}")
}

/// A form POST to github.com's sign-in endpoints, answered in JSON.
fn post_form(path: &str, form: &[(&str, &str)]) -> Result<serde_json::Value, String> {
    let mut res = AGENT.post(format!("{WEB}{path}")).header("Accept", "application/json").send_form(form.iter().copied()).map_err(unreachable)?;
    read_json(&mut res)
}

fn read_json<T: serde::de::DeserializeOwned>(res: &mut ureq::http::Response<ureq::Body>) -> Result<T, String> {
    let text = res.body_mut().read_to_string().map_err(unreachable)?;
    serde_json::from_str(&text).map_err(|e| format!("GitHub's answer didn't make sense: {e}"))
}

fn api_get<T: serde::de::DeserializeOwned>(token: &str, path: &str) -> Result<T, String> {
    let mut res = AGENT
        .get(format!("{API}{path}"))
        .header("Accept", "application/vnd.github+json")
        .header("Authorization", &format!("Bearer {token}"))
        .header("X-GitHub-Api-Version", "2022-11-28")
        .call()
        .map_err(unreachable)?;
    let status = res.status().as_u16();
    if status == 401 {
        return Err("GitHub signed you out. Sign in again.".into());
    }
    if status >= 400 {
        let body: serde_json::Value = read_json(&mut res).unwrap_or_default();
        return Err(format!("GitHub answered {status}: {}", body["message"].as_str().unwrap_or("no details")));
    }
    read_json(&mut res)
}

/// Tokens from GitHub's answer to a code or a refresh, or its error code (such as
/// "authorization_pending").
fn tokens_from(body: &serde_json::Value, login: &str, now: u64) -> Result<Tokens, String> {
    if let Some(access) = body["access_token"].as_str() {
        return Ok(Tokens {
            access: access.into(),
            expires: body["expires_in"].as_u64().map(|s| now + s * 1000),
            refresh: body["refresh_token"].as_str().map(Into::into),
            login: login.into(),
        });
    }
    Err(body["error"].as_str().unwrap_or("unknown_error").into())
}

/// The address GitHub gives a person who keeps their email private, for signing changes.
fn noreply(id: u64, login: &str) -> String {
    format!("{id}+{login}@users.noreply.github.com")
}

#[derive(Serialize)]
pub struct DeviceCode {
    user_code: String,
    verification_uri: String,
    /// Seconds to wait between checks.
    interval: u64,
    /// Seconds until the code stops working.
    expires_in: u64,
}

/// Starts signing in: the code to type on github.com.
#[tauri::command]
pub async fn github_sign_in() -> Result<DeviceCode, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let body = post_form("/login/device/code", &[("client_id", CLIENT_ID)])?;
        if body["error"].as_str() == Some("device_flow_disabled") {
            return Err("Signing in with GitHub isn't switched on for this app yet. Use an access token for now.".into());
        }
        let (Some(device), Some(user_code)) = (body["device_code"].as_str(), body["user_code"].as_str()) else {
            return Err(format!("GitHub didn't start the sign-in: {}", body["error_description"].as_str().unwrap_or("no details")));
        };
        *DEVICE.lock().unwrap() = Some(device.into());
        Ok(DeviceCode {
            user_code: user_code.into(),
            verification_uri: body["verification_uri"].as_str().unwrap_or("https://github.com/login/device").into(),
            interval: body["interval"].as_u64().unwrap_or(5),
            expires_in: body["expires_in"].as_u64().unwrap_or(900),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum SignIn {
    /// Not approved yet: check again after `interval` seconds.
    Waiting { interval: u64 },
    Done { account: Account },
}

/// Checks whether the code was approved. Once it is, the person is signed in (see github_repos).
#[tauri::command]
pub async fn github_sign_in_check(interval: u64) -> Result<SignIn, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let device = DEVICE.lock().unwrap().clone().ok_or("Start signing in first")?;
        let body = post_form(
            "/login/oauth/access_token",
            &[("client_id", CLIENT_ID), ("device_code", &device), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")],
        )?;
        let tokens = match tokens_from(&body, "", now_ms()) {
            Ok(t) => t,
            Err(code) => {
                return match code.as_str() {
                    "authorization_pending" => Ok(SignIn::Waiting { interval }),
                    // GitHub asks to check less often.
                    "slow_down" => Ok(SignIn::Waiting { interval: body["interval"].as_u64().unwrap_or(interval + 5) }),
                    "expired_token" => Err("The code expired. Start again.".into()),
                    "access_denied" => Err("Signing in was cancelled on GitHub.".into()),
                    _ => Err(format!("GitHub didn't sign you in: {}", body["error_description"].as_str().unwrap_or(&code))),
                };
            }
        };
        *DEVICE.lock().unwrap() = None;
        #[derive(Deserialize)]
        struct User {
            id: u64,
            login: String,
            name: Option<String>,
            email: Option<String>,
        }
        let user: User = api_get(&tokens.access, "/user")?;
        let account = Account {
            name: user.name.filter(|n| !n.trim().is_empty()).unwrap_or_else(|| user.login.clone()),
            email: user.email.filter(|e| !e.trim().is_empty()).unwrap_or_else(|| noreply(user.id, &user.login)),
            login: user.login.clone(),
        };
        *SIGNED_IN.lock().unwrap() = Some(Pending { tokens: Tokens { login: user.login, ..tokens }, account: account.clone() });
        Ok(SignIn::Done { account })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize, Deserialize)]
pub struct Repo {
    full_name: String,
    private: bool,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Serialize)]
pub struct Repos {
    repos: Vec<Repo>,
    /// Where to give the app another repository.
    install_url: String,
}

/// The repositories the signed-in person gave the app.
#[tauri::command]
pub async fn github_repos() -> Result<Repos, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let token = SIGNED_IN.lock().unwrap().as_ref().map(|p| p.tokens.access.clone()).ok_or("Sign in with GitHub first")?;
        #[derive(Deserialize)]
        struct Installations {
            installations: Vec<Installation>,
        }
        #[derive(Deserialize)]
        struct Installation {
            id: u64,
        }
        #[derive(Deserialize)]
        struct Page {
            repositories: Vec<Repo>,
        }
        let mut repos = vec![];
        for i in api_get::<Installations>(&token, "/user/installations?per_page=100")?.installations {
            for page in 1.. {
                let Page { repositories } = api_get(&token, &format!("/user/installations/{}/repositories?per_page=100&page={page}", i.id))?;
                let last = repositories.len() < 100;
                repos.extend(repositories);
                if last {
                    break;
                }
            }
        }
        repos.sort_by_key(|r| r.full_name.to_lowercase());
        Ok(Repos { repos, install_url: format!("{WEB}/apps/{APP_SLUG}/installations/new") })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The signed-in person's tokens and account, for connecting. They stay signed in until it works.
pub(crate) fn signed_in() -> Result<(Tokens, String, String), String> {
    let pending = SIGNED_IN.lock().unwrap();
    let p = pending.as_ref().ok_or("Sign in with GitHub first")?;
    Ok((p.tokens.clone(), p.account.name.clone(), p.account.email.clone()))
}

pub(crate) fn forget_sign_in() {
    *SIGNED_IN.lock().unwrap() = None;
    *DEVICE.lock().unwrap() = None;
}

/// Whether `tokens` should be refreshed at `now`.
fn needs_refresh(tokens: &Tokens, now: u64) -> bool {
    tokens.expires.is_some_and(|e| e <= now + REFRESH_BEFORE_MS)
}

/// Fresh tokens if these are about to expire, else None. GitHub replaces the refresh token too.
pub(crate) fn refresh_if_needed(tokens: &Tokens) -> Result<Option<Tokens>, String> {
    if !needs_refresh(tokens, now_ms()) {
        return Ok(None);
    }
    let refresh = tokens.refresh.as_deref().ok_or("GitHub signed you out. Sign in again.")?;
    let body = post_form("/login/oauth/access_token", &[("client_id", CLIENT_ID), ("grant_type", "refresh_token"), ("refresh_token", refresh)])?;
    match tokens_from(&body, &tokens.login, now_ms()) {
        Ok(fresh) => Ok(Some(fresh)),
        Err(code) if code == "bad_refresh_token" => Err("GitHub signed you out. Sign in again.".into()),
        Err(code) => Err(format!("Couldn't renew the GitHub sign-in: {}", body["error_description"].as_str().unwrap_or(&code))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_tokens_and_their_expiry() {
        let body = serde_json::json!({ "access_token": "ghu_a", "expires_in": 28800, "refresh_token": "ghr_b" });
        let t = tokens_from(&body, "octo", 1_000).unwrap();
        assert_eq!(t, Tokens { access: "ghu_a".into(), expires: Some(1_000 + 28_800_000), refresh: Some("ghr_b".into()), login: "octo".into() });
        let never = tokens_from(&serde_json::json!({ "access_token": "ghu_a" }), "octo", 0).unwrap();
        assert_eq!((never.expires, never.refresh), (None, None));
    }

    #[test]
    fn passes_on_githubs_error_code() {
        assert_eq!(tokens_from(&serde_json::json!({ "error": "authorization_pending" }), "", 0).unwrap_err(), "authorization_pending");
        assert_eq!(tokens_from(&serde_json::json!({}), "", 0).unwrap_err(), "unknown_error");
    }

    #[test]
    fn refreshes_shortly_before_expiry() {
        let t = |expires| Tokens { access: "a".into(), expires, refresh: None, login: "o".into() };
        assert!(!needs_refresh(&t(None), 0));
        assert!(!needs_refresh(&t(Some(10 * 60_000)), 0));
        assert!(needs_refresh(&t(Some(4 * 60_000)), 0));
        assert!(needs_refresh(&t(Some(0)), 60_000));
    }

    #[test]
    fn signs_private_emails_with_githubs_noreply_address() {
        assert_eq!(noreply(583231, "octocat"), "583231+octocat@users.noreply.github.com");
    }
}
