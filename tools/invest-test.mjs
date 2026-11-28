// Tests for the investing-readiness core. Run: node tools/invest-test.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { readiness } = require('../dashboard/js/invest.js');
const { evaluate } = require('../dashboard/js/checkup.js');

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.error('✗', m); } else console.log('✓', m); };
const base = () => ({ income: {}, expenses: {}, assets: {}, liabilities: {}, debts: [], card: {} });

ok(readiness(base(), null).known === false, 'no income → unknown');

// Solid household: ready, monthly = surplus, lump = cash above 3 months.
const solid = base();
solid.income.primary = 6000;
Object.assign(solid.expenses, { housing: 1500, otherExpenses: 1000, shopping: 500 });
solid.assets.savings = 15000;
let r = readiness(solid, 'full');
ok(r.ready, 'solid household is ready');
ok(r.monthly === 3000, `monthly = surplus (${r.monthly})`);
ok(r.lump === 6000, `lump = cash − 3×spend (${r.lump})`);
ok(r.steps.every((s) => s.status === 'done'), 'every step done');

// Unknown match doesn't block readiness, but flags it.
r = readiness(solid, null);
ok(r.ready && r.matchPending, 'unknown match → still ready, tip shown');

// Card debt blocks, even with plenty of cash, and gives an ETA.
const card = structuredClone(solid);
card.liabilities.creditCards = 5000;
r = readiness(card, 'full');
ok(!r.ready && r.blocker.key === 'debt', 'card debt blocks investing');
ok(r.monthly === 0 && r.eta > 0 && r.eta <= 3, `payoff ETA ${r.eta} months`);

// Low-rate debt (car at 4%) does not block.
const car = structuredClone(solid);
car.debts = [{ name: 'Car', balance: 12000, rate: 4, minPayment: 300 }];
r = readiness(car, 'none');
ok(r.ready, 'low-rate debt does not block');
ok(r.steps.find((s) => s.key === 'match').na, 'no-match step marked n/a');

// High-rate personal loan blocks.
const loan = structuredClone(solid);
loan.debts = [{ name: 'Loan', balance: 3000, rate: 14, minPayment: 150 }];
r = readiness(loan, 'full');
ok(!r.ready && r.blocker.key === 'debt' && /14%/.test(r.blocker.detail), 'high-rate loan blocks, quotes its rate');

// Deficit is always the first blocker.
const short = base();
short.income.primary = 2000;
Object.assign(short.expenses, { housing: 1500, otherExpenses: 900 });
r = readiness(short, 'full');
ok(r.blocker.key === 'gap' && r.eta === null, 'deficit blocks first, no ETA');

// Thin runway: ETA to 3 months.
const thin = base();
thin.income.primary = 5000;
Object.assign(thin.expenses, { housing: 1500, otherExpenses: 1500 });
thin.assets.savings = 3000;
r = readiness(thin, 'full');
ok(r.blocker.key === 'runway' && r.eta === 3, `runway ETA ${r.eta} months (6000 needed at 2000/mo)`);

// Checkup suggests investing only when the basics are covered.
const ev = evaluate(solid, null);
ok(ev.nextSteps.some((s) => s.tool.href === 'invest.html'), 'checkup suggests investing when ready');
ok(!evaluate(card, null).nextSteps.some((s) => s.tool.href === 'invest.html'), 'checkup does not suggest investing with card debt');
ok(evaluate(card, 'invest').nextSteps.some((s) => s.yours && s.tool.href === 'invest.html'), 'invest goal still gets its own step');

console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
