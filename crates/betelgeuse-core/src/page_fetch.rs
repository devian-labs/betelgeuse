//! Fetches what a link preview (a bookmark card) is read from: a page's `<head>` (its title,
//! description, image and icon), or the small JSON a site's oEmbed endpoint answers with (YouTube,
//! Vimeo, Spotify…: the dependable way to get their titles and thumbnails). The interface reads
//! both (packages/ui/src/lib/linkPreview.ts), so the desktop app, the phone apps and the web app's
//! server share one parser. Fetched from this device, only when a card is made or shown.
use serde::Serialize;
use std::io::Read;
use std::time::Duration;
use ureq::ResponseExt;

/// Of a page: reading stops at `</head>`, so most pages send far less than this.
pub const MAX_HTML_BYTES: usize = 1024 * 1024;
/// Of an oEmbed answer, a few hundred bytes in practice.
pub const MAX_JSON_BYTES: usize = 256 * 1024;

#[derive(Serialize, Debug)]
pub struct Page {
    /// Where the page ended up, after redirects (relative links in the head are from here).
    pub url: String,
    /// "html", "json" or "other" (a PDF, an image: nothing to read, the address still makes a card).
    pub kind: &'static str,
    /// The HTML up to the end of its `<head>`, or the JSON; empty for "other".
    pub body: String,
    /// Whether the site lets other pages show it in a frame (an Embed); false when its headers say no.
    pub embeddable: bool,
}

/// What X-Frame-Options and a CSP's frame-ancestors say about showing the page in another site's frame.
pub fn embeddable(x_frame_options: Option<&str>, csp: Option<&str>) -> bool {
    if x_frame_options.is_some_and(|v| !v.trim().is_empty()) {
        return false;
    }
    let Some(csp) = csp else { return true };
    match csp.split(';').map(str::trim).find(|d| d.to_ascii_lowercase().starts_with("frame-ancestors")) {
        Some(d) => d.split_whitespace().skip(1).any(|src| src == "*"),
        None => true,
    }
}

pub fn fetch(url: &str) -> Result<Page, String> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Only web links have previews".into());
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .max_redirects(5)
        .http_status_as_error(true)
        // Some sites answer bots with a bare page; a browser-like agent gets the real head.
        .user_agent(concat!("Mozilla/5.0 (compatible; Betelgeuse/", env!("CARGO_PKG_VERSION"), "; link preview)"))
        .build()
        .into();
    let mut res = agent
        .get(url)
        .header("Accept", "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.1")
        .header("Accept-Language", "en;q=0.9, *;q=0.5")
        .call()
        .map_err(|e| format!("Couldn't load the page: {e}"))?;
    let final_url = res.get_uri().to_string();
    let header = |name: &str| res.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
    let embeddable = embeddable(header("x-frame-options").as_deref(), header("content-security-policy").as_deref());
    let content_type = header("content-type").unwrap_or_default().to_ascii_lowercase();
    let (kind, body) = if content_type.contains("json") {
        ("json", read_all(res.body_mut().as_reader(), MAX_JSON_BYTES)?)
    } else if content_type.is_empty() || content_type.contains("html") {
        ("html", read_head(res.body_mut().as_reader())?)
    } else {
        ("other", String::new())
    };
    Ok(Page { url: final_url, kind, body, embeddable })
}

fn read_all(reader: impl Read, limit: usize) -> Result<String, String> {
    let mut bytes = Vec::new();
    reader.take(limit as u64).read_to_end(&mut bytes).map_err(|e| format!("Couldn't read the page: {e}"))?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Reads up to the end of `</head>` (or `MAX_HTML_BYTES`), whichever comes first.
fn read_head(reader: impl Read) -> Result<String, String> {
    let mut reader = reader.take(MAX_HTML_BYTES as u64);
    let mut bytes = Vec::with_capacity(32 * 1024);
    let mut chunk = [0u8; 16 * 1024];
    loop {
        let n = reader.read(&mut chunk).map_err(|e| format!("Couldn't read the page: {e}"))?;
        if n == 0 {
            break;
        }
        // Look for the end of the head in what just arrived (and the few bytes before it).
        let from = bytes.len().saturating_sub(8);
        bytes.extend_from_slice(&chunk[..n]);
        if let Some(end) = find_ci(&bytes[from..], b"</head>") {
            bytes.truncate(from + end + b"</head>".len());
            break;
        }
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn find_ci(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w.eq_ignore_ascii_case(needle))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stops_at_the_end_of_the_head() {
        let page = format!("<html><HEAD><title>Hi</title></Head><body>{}</body></html>", "x".repeat(100_000));
        assert_eq!(read_head(page.as_bytes()).unwrap(), "<html><HEAD><title>Hi</title></Head>");
    }

    #[test]
    fn reads_no_more_than_the_limit() {
        let page = "a".repeat(MAX_HTML_BYTES * 2);
        assert_eq!(read_head(page.as_bytes()).unwrap().len(), MAX_HTML_BYTES);
        assert_eq!(read_all("b".repeat(MAX_JSON_BYTES * 2).as_bytes(), MAX_JSON_BYTES).unwrap().len(), MAX_JSON_BYTES);
    }

    #[test]
    fn reads_whether_a_site_can_be_embedded() {
        assert!(embeddable(None, None));
        assert!(!embeddable(Some("SAMEORIGIN"), None));
        assert!(!embeddable(None, Some("default-src 'self'; frame-ancestors 'self'")));
        assert!(!embeddable(None, Some("frame-ancestors 'none'")));
        assert!(embeddable(None, Some("frame-ancestors *")));
        assert!(embeddable(None, Some("default-src 'self'")));
    }

    #[test]
    fn only_web_links() {
        assert!(fetch("file:///etc/passwd").is_err());
        assert!(fetch("javascript:alert(1)").is_err());
    }
}
