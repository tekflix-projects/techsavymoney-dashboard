/* ─── TSM · Money Checkup ────────────────────────────────────────
 *
 * The front door for first-time visitors. Three steps:
 *   1. "What's on your mind?" — one tap, decides which answer leads.
 *   2. Seven rough monthly numbers, bound with data-tsm so they land
 *      in the shared store and every other tool is prefilled.
 *   3. A 0–100 score from four vitals, plain-English notes, and a
 *      ranked list of next steps that each open the right tool.
 *
 * The scoring core (evaluate) is a pure function of the store
 * snapshot, so it can be tested in Node: tools/checkup-test.mjs.
 * Like everything else here it makes no network requests.
 * ──────────────────────────────────────────────────────────────── */

(function (root) {
  'use strict';

  const CARD_APR = 0.22;      // US average card APR, used only if none entered

  const ESSENTIAL = ['housing', 'utilities', 'internet', 'groceries', 'health',
                     'carPayment', 'gas', 'otherExpenses'];
  const FLEXIBLE  = ['dining', 'coffee', 'transit', 'subscriptions',
                     'entertainment', 'shopping', 'gym', 'personal'];

  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const sum = (obj, keys) => keys.reduce((s, k) => s + num(obj?.[k]), 0);
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const money = (n) => (n < 0 ? '−$' : '$') + Math.round(Math.abs(n)).toLocaleString('en-US');

  /** Months to clear balance B at payment P and monthly rate r; null if never. */
  const payoffMonths = (B, P, r) => {
    if (B <= 0) return 0;
    if (P <= 0 || P <= B * r) return null;
    if (r === 0) return Math.ceil(B / P);
    return Math.ceil(-Math.log(1 - (r * B) / P) / Math.log(1 + r));
  };

  const TOOLS = {
    runway:   { href: 'runway.html',             name: 'Financial Runway' },
    budget:   { href: 'budget.html',             name: 'Budget Breakdown' },
    debt:     { href: 'debt-payoff.html',        name: 'Debt Payoff' },
    card:     { href: 'credit-card.html',        name: 'Credit Card Payoff' },
    networth: { href: 'net-worth.html',          name: 'Net Worth' },
    save:     { href: 'spending-simulator.html', name: 'Spending Simulator' },
    invest:   { href: 'invest.html',             name: 'Investing Readiness' },
  };

  /** Pure: store snapshot (+ goal) → everything the results page shows. */
  function evaluate(state, goal) {
    const s = state ?? {};
    const income = sum(s.income, ['primary', 'side', 'other']);
    if (income <= 0) return { ready: false };

    const debtsList = Array.isArray(s.debts) ? s.debts : [];
    const debtPay = debtsList.length > 0
      ? debtsList.reduce((t, d) => t + num(d?.minPayment), 0)
      : num(s.expenses?.debtPayments);
    const essential = sum(s.expenses, ESSENTIAL);
    const flexible = sum(s.expenses, FLEXIBLE);
    const saving = num(s.expenses?.savingsContrib);
    const spend = essential + flexible + debtPay;
    const surplus = income - spend - saving;         // money genuinely unassigned
    const room = income - spend;                      // incl. what they already save
    const roomRate = room / income;

    const cash = sum(s.assets, ['checking', 'savings', 'emergency']);
    const runway = spend > 0 ? cash / spend : null;

    const cardBal = num(s.liabilities?.creditCards) || num(s.card?.balance);
    const apr = (num(s.card?.apr) || CARD_APR * 100) / 100;
    const r = apr / 12;
    const cardInterest = cardBal * r;
    const cardMonths = cardBal > 0 ? payoffMonths(cardBal, Math.max(0, surplus), r) : 0;

    const dti = debtPay / income;
    const otherDebt = sum(s.liabilities, ['carLoan', 'studentLoan', 'personalLoans', 'otherLiabilities']);

    /* — vitals, 25 points each — */
    const vRunway = {
      key: 'runway', label: 'Cash runway', tool: TOOLS.runway,
      value: runway === null ? '—' : `${runway.toFixed(1)} months`,
      points: runway === null ? 0 : 25 * clamp01(runway / 6),
      tone: runway === null ? 'none' : runway >= 3 ? 'good' : runway >= 1 ? 'ok' : 'bad',
      note: runway === null ? 'Add your spending to see this.'
        : runway >= 6 ? 'Excellent — six months or more is the gold standard.'
        : runway >= 3 ? 'Solid. Your cash would cover a few months if pay stopped.'
        : runway >= 1 ? 'Thin. Most experts suggest at least 3 months of spending.'
        : 'Under a month. A single surprise could become a missed bill.',
      link: 'See what gives way first',
    };
    const vRoom = {
      key: 'room', label: 'Breathing room', tool: TOOLS.budget,
      value: `${money(room)}/mo`,
      points: room <= 0 ? 0 : 25 * clamp01(roomRate / 0.2),
      tone: room <= 0 ? 'bad' : roomRate >= 0.1 ? 'good' : 'ok',
      note: room < 0 ? `You spend ${money(-room)} more than you bring in each month.`
        : room === 0 ? 'Every dollar is spoken for — nothing left for surprises.'
        : `${Math.round(roomRate * 100)}% of your take-home is left after bills. ${roomRate >= 0.2 ? 'Great.' : roomRate >= 0.1 ? 'Healthy.' : 'Aim for 10–20%.'}`,
      link: 'See where it goes',
    };
    const vDti = {
      key: 'dti', label: 'Debt payments', tool: TOOLS.debt,
      value: `${Math.round(dti * 100)}% of pay`,
      points: dti <= 0.1 ? 25 : 25 * clamp01((0.43 - dti) / 0.33),
      tone: dti <= 0.2 ? 'good' : dti <= 0.36 ? 'ok' : 'bad',
      note: debtPay === 0 ? 'No debt payments. That frees up a lot.'
        : dti <= 0.2 ? 'Healthy. Your debt payments leave room for everything else.'
        : dti <= 0.36 ? 'Getting heavy. Lenders start to worry past about 36%.'
        : 'Heavy. Debt is taking a big bite before you can save anything.',
      link: 'Plan the fastest payoff',
    };
    const cardPts = cardBal <= 0 ? 25
      : cardMonths === null ? 0
      : 25 * clamp01(1 - (cardMonths - 3) / 33) * 0.8;
    const vCard = {
      key: 'card', label: 'Credit card debt', tool: TOOLS.card,
      value: cardBal > 0 ? money(cardBal) : '$0',
      points: cardPts,
      tone: cardBal <= 0 ? 'good' : cardMonths !== null && cardMonths <= 12 ? 'ok' : 'bad',
      note: cardBal <= 0 ? 'No card balance — interest isn’t working against you.'
        : cardMonths === null
          ? `Costing about ${money(cardInterest)} a month in interest, and there’s no spare cash to pay it down yet.`
          : `Costing about ${money(cardInterest)} a month. Your spare cash could clear it in ${cardMonths} month${cardMonths === 1 ? '' : 's'}.`,
      link: 'See your payoff date',
    };
    const vitals = [vRunway, vRoom, vDti, vCard];
    const score = Math.round(vitals.reduce((t, v) => t + v.points, 0));

    const band = score >= 80 ? ['Strong footing', 'You’re in good shape. The steps below are about growing, not fixing.']
      : score >= 60 ? ['Steady, with a soft spot or two', 'The basics are covered. One or two moves would make you a lot sturdier.']
      : score >= 40 ? ['Under some pressure', 'You’re getting by, but there isn’t much cushion. The first step below matters most.']
      : ['Time to steady the ship', 'Things are tight right now. That’s fixable — start with step one and ignore the rest for now.'];

    /* — next steps: rules first, then the visitor's own question leads — */
    const steps = [];
    const add = (priority, tool, title, body) => steps.push({ priority, tool, title, body });

    if (room < 0) add(100, TOOLS.budget, `Close the ${money(-room)} monthly gap`,
      'Spending more than you earn drains everything else. Find the one or two categories to trim first.');
    if (runway !== null && runway < 1) add(90, TOOLS.runway, 'Build a starter cushion',
      `Even ${money(Math.min(1000, spend))} set aside turns a surprise bill into an inconvenience instead of a crisis.`);
    if (cardBal > 0) add(80, TOOLS.card, `Clear the ${money(cardBal)} card balance`,
      cardMonths === null
        ? `It costs about ${money(cardInterest)} a month just to stand still. See what payment would actually shrink it.`
        : `Putting your spare ${money(surplus)} toward it clears it in about ${cardMonths} months and stops ${money(cardInterest)}/mo of interest.`);
    if (runway !== null && runway >= 1 && runway < 3) add(70, TOOLS.runway, 'Grow your cushion to 3 months',
      `That’s ${money(Math.max(0, spend * 3 - cash))} more. See which single change buys the most time while you build it.`);
    if (dti > 0.2 || otherDebt > 0) add(60, TOOLS.debt, 'Make a debt payoff plan',
      'Compare paying the highest rate first against the smallest balance first, and get a debt-free date.');
    const highRateDebt = cardBal > 0 || debtsList.some((d) => num(d?.balance) > 0 && num(d?.rate) > 8);
    if (room > 0 && !highRateDebt && runway !== null && runway >= 3) add(50, TOOLS.invest, 'Put your extra money to work',
      `Your basics are covered. See how much you could invest safely each month — and the kinds of investments to consider.`);
    add(30, TOOLS.networth, 'Know your net worth',
      'What you own minus what you owe. Check it every few months to see if you’re moving forward.');
    add(25, TOOLS.save, 'Find an extra $100 a month',
      'See what trimming one habit grows into over 5, 10 and 20 years.');
    if (runway !== null && runway >= 3) add(20, TOOLS.runway, 'Stress-test your plan',
      'See exactly how long you’d last and what would give way first if income stopped.');

    steps.sort((a, b) => b.priority - a.priority);
    const goalTool = TOOLS[goal];
    if (goalTool) {
      const i = steps.findIndex((st) => st.tool === goalTool);
      const own = i >= 0 ? steps.splice(i, 1)[0]
        : { tool: goalTool, title: `Answer your question in ${goalTool.name}`, body: 'Your numbers are already filled in.' };
      own.yours = true;
      // A monthly deficit still outranks everything — it undermines every other plan.
      steps.splice(steps[0]?.priority === 100 ? 1 : 0, 0, own);
    }
    const seen = new Set();
    const nextSteps = steps.filter((st) => {
      const k = st.tool.href + st.title;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 3);

    return {
      ready: true, score, title: band[0], sub: band[1], vitals, nextSteps,
      figures: { income, spend, room, surplus, cash, runway, cardBal, cardMonths, dti, debtsList, apr },
    };
  }

  root.TSMCheckup = { evaluate, payoffMonths };
  if (typeof module !== 'undefined' && module.exports) module.exports = { evaluate, payoffMonths };

  /* ── Page wiring (browser only) ─────────────────────────────────── */
  if (typeof document === 'undefined' || !document.querySelector('[data-step]')) return;

  const GOAL_KEY = 'tsm.goal';
  const readGoal = () => { try { return sessionStorage.getItem(GOAL_KEY); } catch { return null; } };
  const writeGoal = (g) => { try { sessionStorage.setItem(GOAL_KEY, g); } catch { /* private mode */ } };

  let goal = readGoal();
  const steps = [...document.querySelectorAll('[data-step]')];

  const show = (n) => {
    for (const s of steps) s.classList.toggle('hidden', s.dataset.step !== String(n));
    if (n === 3) render();
    if (n === 2) {
      const prefilled = document.querySelector('[data-step="2"] .tsm-prefilled');
      document.getElementById('alreadyNote').classList.toggle('hidden', !prefilled);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (n === 3) history.replaceState(null, '', '#results');
    else if (location.hash) history.replaceState(null, '', location.pathname);
  };

  const goalButtons = document.querySelectorAll('[data-goal]');
  const step1Next = document.querySelector('[data-step="1"] [data-next]');
  const markGoal = () => {
    for (const b of goalButtons) b.setAttribute('aria-pressed', String(b.dataset.goal === goal));
    step1Next.disabled = !goal;
  };
  for (const b of goalButtons) {
    b.addEventListener('click', () => { goal = b.dataset.goal; writeGoal(goal); markGoal(); });
    b.addEventListener('dblclick', () => show(2));
  }
  markGoal();

  for (const s of steps) {
    s.querySelector('[data-next]')?.addEventListener('click', () => show(Number(s.dataset.step) + 1));
    s.querySelector('[data-back]')?.addEventListener('click', () => show(Number(s.dataset.step) - 1));
  }
  for (const b of document.querySelectorAll('[data-goto]')) {
    b.addEventListener('click', () => show(Number(b.dataset.goto)));
  }

  // The card balance and the credit-card tool's balance are the same thing.
  document.getElementById('cuCard')?.addEventListener('input', (e) => {
    window.TSM?.set('card.balance', e.target.value);
  });

  const saveToggle = document.getElementById('saveToggle');
  const syncSave = () => { if (saveToggle && window.TSM) saveToggle.checked = window.TSM.mode === 'device'; };
  saveToggle?.addEventListener('change', () => { window.TSM.mode = saveToggle.checked ? 'device' : 'session'; });

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  function render() {
    syncSave();
    const res = evaluate(window.TSM?.snapshot(), goal);
    document.getElementById('resultEmpty').hidden = res.ready;
    document.getElementById('resultBody').hidden = !res.ready;
    if (!res.ready) return;

    const ring = document.getElementById('scoreRing');
    ring.style.setProperty('--p', res.score);
    ring.style.setProperty('--ring', res.score >= 60 ? 'var(--pos)' : res.score >= 40 ? 'var(--sun)' : 'var(--coral)');
    document.getElementById('scoreNum').textContent = res.score;
    document.getElementById('scoreTitle').textContent = res.title;
    document.getElementById('scoreSub').textContent = res.sub;

    document.getElementById('vitals').replaceChildren(...res.vitals.map((v) => {
      const box = el('div', `vital tone-${v.tone}`);
      const a = el('a', null, `${v.link} →`);
      a.href = v.tool.href;
      box.append(el('div', 'vital-label', v.label), el('div', 'vital-value', v.value), el('div', 'vital-note', v.note), a);
      return box;
    }));

    document.getElementById('nextSteps').replaceChildren(...res.nextSteps.map((st, i) => {
      const a = el('a', 'next-step' + (i === 0 ? ' first' : ''));
      a.href = st.tool.href;
      const mid = el('div');
      mid.append(el('h4', null, st.title + (st.yours ? ' · your question' : '')), el('p', null, st.body));
      a.append(el('span', 'next-step-num', String(i + 1)), mid, el('span', 'next-step-go', `${st.tool.name} →`));
      return a;
    }));
  }

  // Returning visitors with figures go straight to their results.
  document.addEventListener('tsm:ready', () => {
    syncSave();
    const has = evaluate(window.TSM.snapshot(), goal).ready;
    if (location.hash === '#results' || (has && goal)) show(has ? 3 : 2);
  }, { once: true });
  window.TSM?.subscribe(() => {
    if (!document.querySelector('[data-step="3"]').classList.contains('hidden')) render();
  });
})(typeof window !== 'undefined' ? window : globalThis);
