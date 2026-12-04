/* ─── POST /api/form ─────────────────────────────────────────────
 *
 * Replaces Netlify Forms now that the site runs on Cloudflare Pages.
 * Every form on the site (feedback widget, email signups) posts here;
 * submissions land in a Cloudflare D1 table you can read in the
 * dashboard: Workers & Pages → D1 → techsavymoney-forms → Console:
 *
 *   SELECT * FROM submissions ORDER BY id DESC LIMIT 50;
 *
 * Only what the visitor typed into a form is stored. Financial
 * figures never reach this endpoint — no tool sends them anywhere.
 *
 * Requires a D1 binding named DB on the Pages project.
 * ──────────────────────────────────────────────────────────────── */

// Which forms exist, and the fields each is allowed to store.
const FORMS = {
  feedback:         ['type', 'message', 'email', 'page'],
  updates:          ['email'],
  'invest-updates': ['email'],
};
const MAX_FIELD = 4000;
const MAX_BODY = 16 * 1024;

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

async function readFields(request) {
  const type = request.headers.get('content-type') || '';
  const raw = await request.text();
  if (raw.length > MAX_BODY) return null;
  if (type.includes('application/json')) {
    try { return JSON.parse(raw); } catch { return null; }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

export async function onRequestPost({ request, env }) {
  const fields = await readFields(request);
  if (!fields) return json(400, { ok: false, error: 'bad_request' });

  const form = String(fields['form-name'] || '');
  const allowed = FORMS[form];
  if (!allowed) return json(400, { ok: false, error: 'unknown_form' });

  // Honeypot: real people never see or fill this field. Pretend success.
  if (fields['bot-field']) return json(200, { ok: true });

  const data = {};
  for (const key of allowed) {
    const v = fields[key];
    if (v != null && String(v).trim() !== '') data[key] = String(v).trim().slice(0, MAX_FIELD);
  }
  const email = data.email && data.email !== '(not provided)' ? data.email : null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { ok: false, error: 'bad_email' });
  if (form !== 'feedback' && !email) return json(400, { ok: false, error: 'email_required' });
  if (form === 'feedback' && !data.message) return json(400, { ok: false, error: 'message_required' });

  if (!env.DB) return json(500, { ok: false, error: 'storage_not_configured' });

  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS submissions (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       form TEXT NOT NULL,
       email TEXT,
       data TEXT NOT NULL,
       created_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`,
  ).run();
  await env.DB.prepare('INSERT INTO submissions (form, email, data) VALUES (?, ?, ?)')
    .bind(form, email, JSON.stringify(data))
    .run();

  return json(200, { ok: true });
}
