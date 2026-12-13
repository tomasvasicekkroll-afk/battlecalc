// Vercel serverless function behind the "Aktualizovat data" button of "Stavba armády".
//   GET  /api/meta-refresh -> state of the last run of the GitHub workflow refresh-meta.yml
//   POST /api/meta-refresh -> starts the workflow (logged-in users only, Supabase access token in
//                             the Authorization header; optionally only the emails in META_REFRESH_EMAILS)
// Environment variables (Vercel project settings):
//   GITHUB_DISPATCH_TOKEN  fine-grained GitHub token for this repository, permission "Actions: Read and write"
//   GITHUB_REPO            owner/name, default tomasvasicekkroll-afk/battlecalc
//   META_REFRESH_EMAILS    optional comma-separated list of emails that may start a refresh
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (already set for the app)
const WORKFLOW = "refresh-meta.yml";

const gh = (path, init = {}) =>
  fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO || "tomasvasicekkroll-afk/battlecalc"}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "battlecalc",
      ...(init.headers || {}),
    },
  });

async function lastRun() {
  const r = await gh(`/actions/workflows/${WORKFLOW}/runs?per_page=1`);
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const j = await r.json();
  const run = j.workflow_runs && j.workflow_runs[0];
  if (!run) return null;
  return { status: run.status, conclusion: run.conclusion, startedAt: run.run_started_at || run.created_at, updatedAt: run.updated_at, url: run.html_url, event: run.event };
}

async function userOf(req) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!token || !url || !key) return null;
  const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: key } });
  return r.ok ? r.json() : null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.GITHUB_DISPATCH_TOKEN) return res.status(501).json({ error: "not_configured" });
  try {
    if (req.method === "GET") return res.status(200).json({ run: await lastRun() });
    if (req.method !== "POST") return res.status(405).json({ error: "method" });
    const user = await userOf(req);
    if (!user || !user.email) return res.status(401).json({ error: "login" });
    const allowed = String(process.env.META_REFRESH_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (allowed.length && !allowed.includes(user.email.toLowerCase())) return res.status(403).json({ error: "forbidden" });
    const run = await lastRun();
    if (run && run.status !== "completed") return res.status(409).json({ error: "running", run });
    const r = await gh(`/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "master" }), headers: { "Content-Type": "application/json" } });
    if (!r.ok) return res.status(502).json({ error: `GitHub ${r.status}` });
    return res.status(202).json({ started: true });
  } catch (e) {
    return res.status(502).json({ error: String(e.message || e) });
  }
}
