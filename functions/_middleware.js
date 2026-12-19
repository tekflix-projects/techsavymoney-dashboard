/* ─── Maintenance mode ───────────────────────────────────────────
 *
 * While this file exists, every request to the site (pages, assets,
 * and /api/*) gets a 503 "back soon" page. 503 + Retry-After tells
 * search engines the outage is temporary, so rankings are kept.
 *
 * To bring the site back: delete this file, set dashboard/_routes.json
 * "include" back to ["/api/*"], and push to main (or revert the
 * commit that added this file).
 * ──────────────────────────────────────────────────────────────── */

// Brand icons stay reachable so the page and browser tab look right.
const ALLOW = new Set(['/favicon.svg', '/favicon.ico', '/favicon-32.png', '/apple-touch-icon.png']);

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>TechSavyMoney · Back soon</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    background: #F8F7F2; color: #111827;
    font: 16px/1.6 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 480px; text-align: center; }
  img { width: 56px; height: 56px; border-radius: 12px; }
  h1 { font-size: 28px; line-height: 1.2; margin: 20px 0 8px; color: #153F35; letter-spacing: -0.01em; }
  em { font-family: "DM Serif Display", Georgia, serif; color: #C8AE80; }
  p { margin: 0; color: #4B5563; }
  @media (prefers-color-scheme: dark) {
    body { background: #0B0F0E; color: #F3F4F6; }
    h1 { color: #F3F4F6; }
    p { color: #9CA3AF; }
  }
</style>
</head>
<body>
<main>
  <img src="/favicon.svg" alt="">
  <h1>We'll be back <em>soon</em>.</h1>
  <p>TechSavyMoney is offline for a short while. Anything you saved stays on your own device, so nothing is lost.</p>
</main>
</body>
</html>`;

export async function onRequest({ request, next }) {
  if (ALLOW.has(new URL(request.url).pathname)) return next();
  return new Response(PAGE, {
    status: 503,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'retry-after': '86400',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
    },
  });
}
