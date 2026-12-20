import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleAlert,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  GitBranch,
  GitFork,
  Info,
  KeyRound,
  Link2,
  LoaderCircle,
  Lock,
  Mail,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  User,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { open } from "@betelgeuse/ui/lib/links";
import { timeAgo } from "@betelgeuse/ui/lib/time";
import { useVault } from "@betelgeuse/ui/lib/vault";
import { useMobile } from "./mobile";
import { progressLabel, syncApi, useSyncProgress, type DeviceCode, type GitHubAccount, type GitHubRepo, type SyncProgress } from "./sync";
import { Confirm, TopBar } from "./ui";

/** Connects the phone to the workspace's git repository, or shows how syncing is going. */
export function SyncScreen() {
  const m = useMobile();
  const { status } = m.sync;
  return (
    <div className="screen-in safe-top flex h-full flex-col bg-side">
      <TopBar onBack={m.back} title="Sync" />
      {status?.configured ? (
        <main className="safe-bottom min-h-0 flex-1 overflow-y-auto px-4 pb-10">
          <Connected />
        </main>
      ) : (
        <Setup />
      )}
    </div>
  );
}

function Connected() {
  const m = useMobile();
  const { status, syncing, error } = m.sync;
  const [disconnecting, setDisconnecting] = useState(false);
  const progress = useSyncProgress(syncing);
  if (!status) return null;
  return (
    <>
      <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-raised">
        <div className="flex items-center gap-3 px-4 py-4">
          <span className={`grid size-10 shrink-0 place-items-center rounded-full ${error ? "bg-[var(--c-red-bg)] text-[var(--c-red-text)]" : "bg-accent-soft text-[var(--blue)]"}`}>
            {error ? <CircleAlert size={20} /> : <Cloud size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-medium text-ink">{syncing ? (progress ? progressLabel(progress) : "Syncing…") : error ? "Last sync failed" : "Synced"}</div>
            <div className="text-[13px] text-muted">
              {status.last_sync ? `Last synced ${timeAgo(status.last_sync / 1000)}` : "Not synced yet"}
              {status.changes > 0 && ` · ${status.changes} change${status.changes === 1 ? "" : "s"} to send`}
            </div>
          </div>
        </div>
        {syncing && progress && <ProgressBar progress={progress} className="mx-4 mb-4" />}
        {error && <p className="border-t border-line px-4 py-3 text-[13px] leading-relaxed text-[var(--c-red-text)]">{error}</p>}
        {error && status.github_login && /sign in again/i.test(error) && <SignInAgain />}
        <button
          onClick={() => m.sync.sync(true)}
          disabled={syncing}
          className="flex h-12 w-full items-center justify-center gap-2 border-t border-line text-[15px] font-medium text-[var(--blue)] active:bg-hover disabled:opacity-60"
        >
          <RefreshCw size={17} className={syncing ? "animate-spin" : ""} /> Sync now
        </button>
      </div>

      <Group label="Repository">
        <Line label="Address">
          <span className="min-w-0 truncate text-[14px] text-muted">{status.url?.replace(/^https:\/\//, "")}</span>
        </Line>
        {status.github_login && (
          <Line label="GitHub account">
            <span className="min-w-0 truncate text-[14px] text-muted">{status.github_login}</span>
          </Line>
        )}
        {status.git && (
          <>
            <Line label="Branch">
              <span className="flex items-center gap-1 text-[14px] text-muted">
                <GitBranch size={14} /> {status.git.branch}
              </span>
            </Line>
            <Line label="Versions saved">
              <span className="text-[14px] text-muted">{status.git.commits.toLocaleString()}</span>
            </Line>
            {(status.git.user_name || status.git.user_email) && (
              <Line label="Changes signed as">
                <span className="min-w-0 truncate text-[14px] text-muted">{status.git.user_name ?? status.git.user_email}</span>
              </Line>
            )}
          </>
        )}
      </Group>
      <p className="px-1 pt-2 text-xs leading-relaxed text-faint">
        Syncs when the app opens, when you come back to it and when you leave it, soon after you stop editing, and every couple of minutes while it's open. A page changed on two devices keeps both versions.
      </p>

      <button onClick={() => setDisconnecting(true)} className="mt-6 h-12 w-full rounded-2xl border border-line bg-raised text-[15px] font-medium text-[var(--c-red-text)] active:bg-hover">
        Stop syncing
      </button>
      {disconnecting && (
        <Confirm
          title="Stop syncing?"
          message={`Your pages stay on this phone, but changes no longer go to or come from the repository. ${status.github_login ? "This phone signs out of GitHub." : "The access token is forgotten."}`}
          action="Stop syncing"
          onClose={() => setDisconnecting(false)}
          onConfirm={async () => {
            await syncApi.disconnect();
            await m.sync.reload();
          }}
        />
      )}
    </>
  );
}

/** Recognises the repository typed in, to confirm it and to link to the right token page. */
function parseRepo(raw: string): { host: string; repo: string; provider: string; tokenUrl?: string } | null {
  const url = raw.trim().replace(/^ssh:\/\//, "").replace(/[?#].*$/, "");
  const m = /^(?:https:\/\/|git@)?([^/:\s]+\.[^/:\s]+)[/:]([^\s]+?)(?:\.git)?\/?$/.exec(url);
  if (!m) return null;
  const host = m[1].toLowerCase().replace(/^www\.github\.com$/, "github.com");
  // A GitHub page copied from the browser (".../tree/main") is its repository, as sync.rs reads it.
  const parts = m[2].split("/").filter(Boolean);
  if (host === "github.com" && parts.length < 2) return null;
  const repo = host === "github.com" ? parts.slice(0, 2).join("/").replace(/\.git$/, "") : m[2];
  if (host === "github.com") return { host, repo, provider: "GitHub", tokenUrl: "https://github.com/settings/personal-access-tokens/new" };
  if (host === "gitlab.com") return { host, repo, provider: "GitLab", tokenUrl: "https://gitlab.com/-/user_settings/personal_access_tokens" };
  if (host === "bitbucket.org") return { host, repo, provider: "Bitbucket" };
  return { host, repo, provider: host };
}

/** Signing in with GitHub first; a pasted access token for other hosts, or for anyone who'd rather. */
function Setup() {
  const [withToken, setWithToken] = useState(false);
  return withToken ? <TokenSetup onGitHub={() => setWithToken(false)} /> : <GitHubSetup onToken={() => setWithToken(true)} />;
}

function Intro() {
  return (
    <div className="flex items-start gap-3.5 px-1 pt-3 pb-1">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-[var(--blue)]">
        <Cloud size={22} />
      </span>
      <div className="min-w-0">
        <h2 className="text-[18px] leading-tight font-semibold text-ink">Sync with your desktop</h2>
        <p className="mt-1 text-[14px] leading-snug text-muted">Connect the git repository your workspace already syncs with.</p>
      </div>
    </div>
  );
}

type SignIn = { step: "idle" } | { step: "code"; code: DeviceCode } | { step: "done"; account: GitHubAccount };

/**
 * GitHub's device flow: a code to type on github.com, then waiting until it's approved. The tokens
 * stay in the app's Rust side; this only learns who signed in.
 */
function useGitHubSignIn() {
  const [state, setState] = useState<SignIn>({ step: "idle" });
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);
  useEffect(() => () => void run.current++, []);

  const cancel = useCallback(() => {
    run.current++;
    setState({ step: "idle" });
  }, []);

  const start = useCallback(async () => {
    const id = ++run.current;
    setError(null);
    try {
      const code = await syncApi.github.signIn();
      if (id !== run.current) return;
      setState({ step: "code", code });
      let interval = code.interval;
      const until = Date.now() + code.expires_in * 1000;
      while (id === run.current) {
        await new Promise((r) => setTimeout(r, interval * 1000));
        if (id !== run.current) return;
        if (Date.now() > until) throw new Error("The code expired. Start again.");
        const check = await syncApi.github.check(interval);
        if (id !== run.current) return;
        if (check.state === "done") return setState({ step: "done", account: check.account });
        interval = check.interval;
      }
    } catch (e) {
      if (id !== run.current) return;
      setState({ step: "idle" });
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  return { state, error, start, cancel };
}

/** Copies the code (best effort) and opens GitHub's page for typing it. */
async function openDevicePage(code: DeviceCode) {
  await navigator.clipboard?.writeText(code.user_code).catch(() => {});
  open(code.verification_uri);
}

/** The code to type on GitHub, and a note that the app is waiting. */
function CodeCard({ code, onCancel }: { code: DeviceCode; onCancel: () => void }) {
  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-line bg-raised px-4 pt-4 pb-3 text-center">
      <p className="text-[14px] text-muted">Enter this code on GitHub</p>
      <p className="mt-2 font-mono text-[30px] font-semibold tracking-[0.12em] text-ink select-all">{code.user_code}</p>
      <button
        onClick={() => void openDevicePage(code)}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--blue)] text-[15px] font-semibold text-white active:opacity-80"
      >
        <Copy size={16} /> Copy code and open GitHub
      </button>
      <p className="mt-3 flex items-center justify-center gap-2 text-[13px] text-muted">
        <LoaderCircle size={14} className="animate-spin" /> Waiting for you to approve it…
      </p>
      <button onClick={onCancel} className="mt-1 h-9 px-3 text-[14px] font-medium text-muted">
        Cancel
      </button>
    </div>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <div className="mt-4 flex gap-2.5 rounded-2xl bg-[var(--c-red-bg)] px-4 py-3 text-[13px] leading-relaxed text-[var(--c-red-text)]">
      <CircleAlert size={16} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

function GitHubSetup({ onToken }: { onToken: () => void }) {
  const signIn = useGitHubSignIn();
  const { state } = signIn;
  return (
    <>
      <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <Intro />
        {state.step === "done" ? (
          <RepoPicker account={state.account} onSignOut={signIn.cancel} />
        ) : (
          <>
            {state.step === "code" && <CodeCard code={state.code} onCancel={signIn.cancel} />}
            {state.step === "idle" && (
              <div className="flex items-start gap-2.5 px-1 pt-4 text-[13px] leading-snug text-muted">
                <Info size={15} className="mt-px shrink-0 text-faint" />
                <span>You choose which repositories Betelgeuse can reach, and you can take that back any time in your GitHub settings.</span>
              </div>
            )}
            {signIn.error && <ErrorNote message={signIn.error} />}
            <button onClick={onToken} className="mt-5 flex h-10 w-full items-center gap-1.5 px-1 text-[14px] font-medium text-muted">
              <KeyRound size={15} /> Use an access token instead
            </button>
            <p className="px-1 text-[12px] leading-snug text-faint">For GitLab, Bitbucket and other git hosts, or a token you already have.</p>
          </>
        )}
      </main>
      {state.step === "idle" && (
        <footer className="safe-bottom shrink-0 border-t border-line bg-side px-4 pt-3 pb-3">
          <button
            onClick={() => void signIn.start()}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--blue)] text-[16px] font-semibold text-white transition-opacity active:opacity-80"
          >
            <GitFork size={18} /> Sign in with GitHub
          </button>
        </footer>
      )}
    </>
  );
}

/** The repositories the signed-in person gave the app, to pick the workspace's. */
function RepoPicker({ account, onSignOut }: { account: GitHubAccount; onSignOut: () => void }) {
  const m = useMobile();
  const { refresh } = useVault();
  const [list, setList] = useState<{ repos: GitHubRepo[]; install_url: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const progress = useSyncProgress(busy);

  // Someone new to Betelgeuse hasn't given the app any repository: GitHub's page for that opens
  // straight after signing in (once), so it feels like one step instead of an empty list.
  const sentToInstall = useRef(false);
  const load = useCallback(async () => {
    try {
      const next = await syncApi.github.repos();
      setList(next);
      setLoadError(null);
      if (next.repos.length === 1) setPicked((p) => p ?? next.repos[0].full_name);
      if (next.repos.length === 0 && !sentToInstall.current) {
        sentToInstall.current = true;
        open(next.install_url);
      }
    } catch (e) {
      setLoadError(String(e));
    }
  }, []);
  useEffect(() => {
    void load();
    // Back from giving the app another repository on GitHub.
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const connect = async () => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const message = await syncApi.connectGitHub({ repo: picked, name: "", email: "" });
      await Promise.all([m.sync.reload(), refresh()]);
      m.toast({ message });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const q = query.trim().toLowerCase();
  const shown = list?.repos.filter((r) => !q || r.full_name.toLowerCase().includes(q)) ?? [];
  return (
    <>
      <div className="flex items-center justify-between px-1 pt-4 text-[13px] text-muted">
        <span className="min-w-0 truncate">Signed in as {account.login}</span>
        <button onClick={onSignOut} disabled={busy} className="shrink-0 font-medium text-[var(--blue)] disabled:opacity-50">
          Sign out
        </button>
      </div>

      <h3 className="px-1 pt-4 pb-1.5 text-xs font-medium text-faint">Choose the repository</h3>
      {!list && !loadError && (
        <p className="flex items-center gap-2 px-1 py-3 text-[14px] text-muted">
          <LoaderCircle size={15} className="animate-spin" /> Loading your repositories…
        </p>
      )}
      {loadError && <ErrorNote message={loadError} />}
      {list && list.repos.length > 8 && (
        <label className="mb-2 flex h-11 items-center gap-2.5 rounded-xl border border-line bg-raised px-3">
          <Search size={16} className="shrink-0 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a repository"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
          />
        </label>
      )}
      {list && list.repos.length === 0 && (
        <p className="px-1 py-2 text-[14px] leading-snug text-muted">Betelgeuse can't see any repositories yet. Give it the one your workspace syncs with, then come back to this app.</p>
      )}
      {shown.length > 0 && (
        <div className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl border border-line bg-raised">
          {shown.map((r) => (
            <button
              key={r.full_name}
              onClick={() => setPicked(r.full_name)}
              disabled={busy}
              aria-pressed={picked === r.full_name}
              className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-hover"
            >
              {r.private ? <Lock size={16} className="shrink-0 text-faint" /> : <GitFork size={16} className="shrink-0 text-faint" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] text-ink">{r.full_name}</span>
                {r.description && <span className="block truncate text-[12px] text-faint">{r.description}</span>}
              </span>
              {picked === r.full_name && <Check size={18} className="shrink-0 text-[var(--blue)]" />}
            </button>
          ))}
        </div>
      )}
      {list && (
        <button onClick={() => open(list.install_url)} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-raised text-[14px] font-medium text-ink active:bg-hover">
          <Plus size={16} /> Give access to {list.repos.length ? "another" : "a"} repository
        </button>
      )}
      {list && <p className="px-1 pt-2 text-[12px] leading-snug text-faint">After choosing it on GitHub, come back to this app: the list updates on its own.</p>}
      <p className="px-1 pt-2 text-[12px] leading-snug text-faint">Changes are signed as {account.name}. To use a token instead, sign out.</p>

      {error && <ErrorNote message={error} />}

      <div className="safe-bottom sticky bottom-0 -mx-4 mt-6 border-t border-line bg-side px-4 pt-3 pb-3">
        <button
          onClick={connect}
          disabled={!picked || busy}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--blue)] text-[16px] font-semibold text-white transition-opacity active:opacity-80 disabled:opacity-35"
        >
          {busy && <LoaderCircle size={18} className="animate-spin" />}
          {busy ? (progress ? progressLabel(progress) : "Connecting…") : "Connect"}
        </button>
        {busy && progress && <ProgressBar progress={progress} className="mt-2.5" />}
      </div>
    </>
  );
}

/** When GitHub has signed the phone out (unused for six months, or the app's access was taken back). */
function SignInAgain() {
  const m = useMobile();
  const signIn = useGitHubSignIn();
  const [error, setError] = useState<string | null>(null);
  const { state } = signIn;
  const used = useRef(false);
  useEffect(() => {
    if (state.step !== "done" || used.current) return;
    used.current = true;
    syncApi
      .useGitHubSignIn()
      .then(() => m.sync.reload())
      .then(() => m.sync.sync(true))
      .catch((e) => setError(String(e)));
  }, [state, m.sync]);
  return (
    <div className="border-t border-line px-4 py-3">
      {state.step === "code" ? (
        <CodeCard code={state.code} onCancel={signIn.cancel} />
      ) : (
        <button onClick={() => void signIn.start()} disabled={state.step === "done"} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--blue)] text-[15px] font-semibold text-white disabled:opacity-50">
          <GitFork size={16} /> Sign in to GitHub again
        </button>
      )}
      {(signIn.error || error) && <p className="pt-2 text-[13px] text-[var(--c-red-text)]">{signIn.error || error}</p>}
    </div>
  );
}

function TokenSetup({ onGitHub }: { onGitHub: () => void }) {
  const m = useMobile();
  const { refresh } = useVault();
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const progress = useSyncProgress(busy);
  useEffect(() => {
    const git = m.sync.status?.git;
    if (git?.user_name) setName(git.user_name);
    if (git?.user_email) setEmail(git.user_email);
  }, [m.sync.status]);

  const repo = parseRepo(url);
  const badUrl = url.trim().length > 8 && !repo;
  const ready = !!repo && !!token.trim() && !busy;

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      // "github.com/you/notes" is fine too: it's the https address without its scheme.
      const address = /^(https|ssh|file):\/\/|^git@/.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
      const message = await syncApi.connect({ url: address, username, token, name, email });
      await Promise.all([m.sync.reload(), refresh()]);
      m.toast({ message });
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const typed = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false } as const;

  return (
    <>
      <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <Intro />

        <Card>
          <Field
            icon={<Link2 size={17} />}
            label="Repository"
            hint={
              badUrl ? (
                <span className="flex items-center gap-1 text-[var(--c-red-text)]">
                  <CircleAlert size={13} /> Paste the address from the repository's Code button
                </span>
              ) : repo ? (
                <span className="flex min-w-0 items-center gap-1 text-muted">
                  <Check size={13} className="shrink-0 text-[var(--c-green-text)]" />
                  <span className="truncate">
                    {repo.provider} · {repo.repo}
                  </span>
                </span>
              ) : undefined
            }
          >
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="github.com/you/notes"
              inputMode="url"
              enterKeyHint="next"
              {...typed}
              className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
            />
          </Field>
          <Field
            icon={<KeyRound size={17} />}
            label="Access token"
            action={
              <button type="button" onClick={() => setShowToken((v) => !v)} aria-label={showToken ? "Hide token" : "Show token"} className="grid size-9 place-items-center rounded-full text-faint active:bg-hover">
                {showToken ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            }
          >
            <input
              value={token}
              onChange={(e) => setToken(e.target.value)}
              type={showToken ? "text" : "password"}
              placeholder="Paste your token"
              enterKeyHint="go"
              onKeyDown={(e) => e.key === "Enter" && ready && connect()}
              {...typed}
              className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
            />
          </Field>
        </Card>

        <div className="flex items-start gap-2.5 px-1 pt-3 text-[13px] leading-snug text-muted">
          <Info size={15} className="mt-px shrink-0 text-faint" />
          <span>
            Give the token read and write access to this repository's contents.{" "}
            {repo?.tokenUrl && (
              <button onClick={() => open(repo.tokenUrl!)} className="inline-flex items-center gap-0.5 font-medium text-[var(--blue)]">
                Create one on {repo.provider} <ArrowUpRight size={13} />
              </button>
            )}
          </span>
        </div>

        <button onClick={() => setMore((v) => !v)} aria-expanded={more} className="mt-5 flex h-10 w-full items-center gap-1.5 px-1 text-[14px] font-medium text-muted">
          <ChevronRight size={16} className={`transition-transform ${more ? "rotate-90" : ""}`} />
          More options
        </button>
        {more && (
          <Card>
            <Field icon={<User size={17} />} label="Username" hint="Only if your host asks for one (GitHub doesn't)">
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Optional" {...typed} className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-faint" />
            </Field>
            <Field icon={<PenLine size={17} />} label="Sign changes as">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-faint" />
            </Field>
            <Field icon={<Mail size={17} />} label="Email">
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" inputMode="email" {...typed} className="w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-faint" />
            </Field>
          </Card>
        )}

        {error && <ErrorNote message={error} />}

        <button onClick={onGitHub} className="mt-5 flex h-10 w-full items-center gap-1.5 px-1 text-[14px] font-medium text-muted">
          <GitFork size={15} /> Sign in with GitHub instead
        </button>
      </main>

      <footer className="safe-bottom shrink-0 border-t border-line bg-side px-4 pt-3">
        <button
          onClick={connect}
          disabled={!ready}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--blue)] text-[16px] font-semibold text-white transition-opacity active:opacity-80 disabled:opacity-35"
        >
          {busy && <LoaderCircle size={18} className="animate-spin" />}
          {busy ? (progress ? progressLabel(progress) : "Connecting…") : "Connect"}
        </button>
        {busy && progress && <ProgressBar progress={progress} className="mt-2.5" />}
        <p className="flex items-center justify-center gap-1.5 pt-2.5 pb-3 text-center text-[12px] text-faint">
          <Lock size={12} /> Your token stays on this phone
        </p>
      </footer>
    </>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <div className="mt-4 divide-y divide-[var(--line)] overflow-hidden rounded-2xl border border-line bg-raised">{children}</div>;
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="px-1 pb-1.5 text-xs font-medium text-faint">{label}</h3>
      <div className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl border border-line bg-raised">{children}</div>
    </section>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2">
      <span className="shrink-0 text-[15px] text-ink">{label}</span>
      <span className="flex min-w-0 flex-1 justify-end">{children}</span>
    </div>
  );
}

function Field({ icon, label, hint, action, children }: { icon: ReactNode; label: string; hint?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex items-center gap-3 py-2.5 pr-2 pl-4">
      <span className="shrink-0 text-faint">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] font-medium text-faint">{label}</span>
        <span className="block">{children}</span>
        {hint && <span className="block pt-1 text-[12px] text-faint">{hint}</span>}
      </span>
      {action}
    </label>
  );
}

/** A thin bar for how far the current transfer phase has got. */
function ProgressBar({ progress, className = "" }: { progress: SyncProgress; className?: string }) {
  const percent = progress.total > 0 ? (progress.done / progress.total) * 100 : 0;
  return (
    <div className={`h-1 overflow-hidden rounded-full bg-hover ${className}`}>
      <div className="h-full rounded-full bg-[var(--blue)] transition-[width] duration-300" style={{ width: `${percent}%` }} />
    </div>
  );
}
