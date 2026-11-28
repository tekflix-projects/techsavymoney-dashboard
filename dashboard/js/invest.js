/* ─── TSM · Investing Readiness ──────────────────────────────────
 *
 * Answers "am I ready to invest, and how much can I afford to put at
 * risk?" from the shared store. It uses the standard order of
 * operations most financial educators agree on, so the page never
 * nudges someone with 24% card debt toward the stock market.
 *
 * Education only: it talks about asset CLASSES, never specific
 * securities, properties or deals.
 *
 * Pure core (readiness) is tested in tools/invest-test.mjs.
 * No network requests.
 * ──────────────────────────────────────────────────────────────── */

(function (root) {
  'use strict';

  const core = root.TSMCheckup
    || (typeof require === 'function' ? require('./checkup.js') : null);

  const STARTER = 1000;
  const HIGH_RATE = 8;         // % APR — above this, paying it off beats investing
  const money = (n) => (n < 0 ? '−$' : '$') + Math.round(Math.abs(n)).toLocaleString('en-US');
  const months = (n) => `${n} month${n === 1 ? '' : 's'}`;

  /**
   * @param state  store snapshot
   * @param match  'full' | 'partial' | 'unsure' | 'none' | null — employer 401(k) match
   */
  function readiness(state, match) {
    const ev = core.evaluate(state, null);
    if (!ev.ready) return { known: false };
    const f = ev.figures;

    const highDebts = (f.debtsList || []).filter((d) => Number(d?.balance) > 0 && Number(d?.rate) > HIGH_RATE);
    const highDebtTotal = f.cardBal + highDebts.reduce((t, d) => t + Number(d.balance), 0);
    const maxRate = Math.max(f.cardBal > 0 ? f.apr * 100 : 0, ...highDebts.map((d) => Number(d.rate)));
    const starter = Math.min(STARTER, Math.max(f.spend, 1));
    const target3 = f.spend * 3;
    const surplus = Math.max(0, f.surplus);

    const steps = [
      {
        key: 'gap', title: 'Spend less than you earn',
        done: f.room >= 0,
        detail: f.room >= 0
          ? `You have ${money(f.room)} left each month after bills.`
          : `You're ${money(-f.room)} short each month. Investing can't outrun a monthly gap.`,
        href: 'budget.html', cta: 'Find the gap in Budget',
      },
      {
        key: 'starter', title: `Keep a ${money(starter)} starter cushion`,
        done: f.cash >= starter,
        detail: f.cash >= starter
          ? `You have ${money(f.cash)} in cash.`
          : `You have ${money(f.cash)}. A small cushion keeps a flat tire from becoming card debt.`,
        href: 'runway.html', cta: 'See your runway',
      },
      {
        key: 'match', title: 'Get your full employer match',
        done: match === 'full' || match === 'none',
        na: match === 'none',
        ask: true,
        detail: match === 'full' ? 'Nice — that’s an instant 50–100% return on that money.'
          : match === 'none' ? 'No match available, so this step doesn’t apply to you.'
          : match === 'partial' ? 'Contribute at least enough to get all of it. Free money beats any investment.'
          : match === 'unsure' ? 'Worth a quick email to HR or a look in your benefits portal.'
          : 'If your employer matches retirement savings, that’s an instant 50–100% return.',
      },
      {
        key: 'debt', title: `Clear debt above ${HIGH_RATE}% interest`,
        done: highDebtTotal <= 0,
        detail: highDebtTotal <= 0
          ? 'No high-interest debt. Every dollar you invest is working for you.'
          : `You owe ${money(highDebtTotal)} at high interest. Paying it off is a guaranteed return of up to ${Math.round(maxRate)}% — no investment reliably beats that.`,
        href: highDebts.length ? 'debt-payoff.html' : 'credit-card.html', cta: 'Plan the payoff',
      },
      {
        key: 'runway', title: 'Build 3 months of runway',
        done: f.runway !== null && f.runway >= 3,
        detail: f.runway === null ? 'Add your spending to see this.'
          : f.runway >= 3 ? `You have ${f.runway.toFixed(1)} months covered.`
          : `You have ${f.runway.toFixed(1)} months. ${money(target3 - f.cash)} more gets you to 3.`,
        href: 'runway.html', cta: 'Stress-test it',
      },
    ];
    const current = steps.findIndex((s) => !s.done);
    steps.forEach((s, i) => { s.status = s.done ? 'done' : i === current ? 'current' : 'todo'; });

    // Everything except the match decides whether investing is "safe".
    const blocking = steps.filter((s) => s.key !== 'match' && !s.done);
    const ready = blocking.length === 0;

    let eta = null;
    if (!ready && surplus > 0) {
      const first = blocking[0].key;
      if (first === 'starter') eta = Math.ceil((starter - f.cash) / surplus);
      else if (first === 'debt' && highDebtTotal > 0) {
        eta = core.payoffMonths(highDebtTotal, surplus, maxRate / 100 / 12);
      } else if (first === 'runway') eta = Math.ceil((target3 - f.cash) / surplus);
    }

    return {
      known: true,
      steps,
      ready,
      matchPending: match !== 'full' && match !== 'none',
      monthly: ready ? surplus : 0,
      lump: ready ? Math.max(0, f.cash - target3) : 0,
      blocker: ready ? null : blocking[0],
      eta,
      figures: f,
      summary: ready
        ? (surplus > 0
            ? `You could invest about ${money(surplus)} a month${f.cash - target3 > 0 ? `, plus ${money(f.cash - target3)} you already have above your 3-month cushion` : ''} — without touching your safety net.`
            : 'Your foundation is solid, but there’s no spare money each month yet. Free up some room in your budget first.')
        : `Not yet — ${blocking[0].title.toLowerCase()} first.${eta ? ` At your current pace that’s about ${months(eta)} away.` : ''}`,
    };
  }

  root.TSMInvest = { readiness };
  if (typeof module !== 'undefined' && module.exports) module.exports = { readiness };

  /* ── Page wiring ───────────────────────────────────────────────── */
  if (typeof document === 'undefined' || !document.getElementById('ladder')) return;

  const KEY = 'tsm.match';
  const readMatch = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
  const writeMatch = (v) => { try { sessionStorage.setItem(KEY, v); } catch { /* private mode */ } };
  let match = readMatch();

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const MATCH_OPTS = [['full', 'Yes, I get all of it'], ['partial', 'Yes, but not all of it'],
                      ['none', 'No match / no employer'], ['unsure', 'Not sure']];

  function render() {
    const r = readiness(window.TSM.snapshot(), match);
    document.getElementById('investEmpty').hidden = r.known;
    document.getElementById('investKnown').hidden = !r.known;
    if (!r.known) return;

    document.getElementById('ladder').replaceChildren(...r.steps.map((s, i) => {
      const li = el('li', `ladder-step is-${s.status}${s.na ? ' is-na' : ''}`);
      li.append(el('span', 'ladder-dot', s.status === 'done' ? '✓' : String(i + 1)));
      const body = el('div', 'ladder-body');
      body.append(el('h4', null, s.title), el('p', null, s.detail));
      if (s.ask) {
        const row = el('div', 'match-opts');
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', 'Does your employer match retirement contributions?');
        for (const [v, label] of MATCH_OPTS) {
          const b = el('button', 'chip', label);
          b.type = 'button';
          b.setAttribute('aria-pressed', String(match === v));
          b.addEventListener('click', () => { match = v; writeMatch(v); render(); });
          row.append(b);
        }
        body.append(row);
      } else if (!s.done && s.href) {
        const a = el('a', 'ladder-link', `${s.cta} →`);
        a.href = s.href;
        body.append(a);
      }
      li.append(body);
      return li;
    }), (() => {
      const li = el('li', `ladder-step is-${r.ready ? 'current' : 'todo'} is-goal`);
      li.append(el('span', 'ladder-dot', '★'));
      const body = el('div', 'ladder-body');
      body.append(el('h4', null, 'Invest for the long term'),
        el('p', null, r.ready ? 'You’re here. Pick the asset classes below that fit your goals.' : 'Once the steps above are done.'));
      li.append(body);
      return li;
    })());

    const safe = document.getElementById('safeCard');
    safe.classList.toggle('is-ready', r.ready);
    document.getElementById('safeMonthly').textContent = r.ready ? `$${Math.round(r.monthly).toLocaleString('en-US')}` : '$0';
    document.getElementById('safeLump').textContent = r.ready && r.lump > 0
      ? `+ $${Math.round(r.lump).toLocaleString('en-US')} you could invest now` : '';
    document.getElementById('safeSummary').textContent = r.summary;
    document.getElementById('safeMatch').hidden = !(r.matchPending);
  }

  document.addEventListener('tsm:ready', render, { once: true });
  window.TSM?.subscribe(render);
})(typeof window !== 'undefined' ? window : globalThis);
