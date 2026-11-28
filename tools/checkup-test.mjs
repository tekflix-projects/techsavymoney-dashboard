// Tests for the Money Checkup scoring core. Run: node tools/checkup-test.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { evaluate, payoffMonths } = require('../dashboard/js/checkup.js');

let fail = 0;
const ok = (cond, msg) => { if (!cond) { fail++; console.error('✗', msg); } else console.log('✓', msg); };
const base = () => ({
  income: { primary: null, side: null, other: null },
  expenses: {}, assets: {}, liabilities: {}, debts: [], card: {},
});

ok(evaluate(base(), 'runway').ready === false, 'no income → not ready');

const healthy = base();
healthy.income.primary = 6000;
Object.assign(healthy.expenses, { housing: 1500, otherExpenses: 1000, shopping: 400 });
healthy.assets.savings = 20000;
let r = evaluate(healthy, null);
ok(r.ready && r.score >= 90, `healthy household scores high (${r.score})`);
ok(r.vitals.every((v) => v.tone === 'good'), 'healthy → every vital good');

const stretched = base();
stretched.income.primary = 3000;
Object.assign(stretched.expenses, { housing: 1600, otherExpenses: 1200, shopping: 400, debtPayments: 300 });
stretched.liabilities.creditCards = 6000;
stretched.assets.savings = 300;
r = evaluate(stretched, 'save');
ok(r.score < 40, `deficit + card debt scores low (${r.score})`);
ok(r.nextSteps[0].title.startsWith('Close the'), 'deficit always leads');
ok(r.nextSteps[1].yours === true, "visitor's own question comes right after a deficit");
ok(r.nextSteps.length === 3, 'three next steps');

const card = base();
card.income.primary = 4500;
Object.assign(card.expenses, { housing: 1400, otherExpenses: 1100, shopping: 500, debtPayments: 150 });
card.liabilities.creditCards = 4200;
card.assets.savings = 7000;
r = evaluate(card, 'card');
ok(r.nextSteps[0].tool.href === 'credit-card.html' && r.nextSteps[0].yours, 'goal tool leads when no deficit');
ok(r.figures.cardMonths > 0 && r.figures.cardMonths < 12, `card clears in ${r.figures.cardMonths} months`);

ok(payoffMonths(1000, 10, 0.02) === null, 'payment below interest → never');
ok(payoffMonths(0, 100, 0.02) === 0, 'zero balance → 0 months');
ok(payoffMonths(1200, 100, 0) === 12, '0% APR → simple division');

const detailed = base();
detailed.income.primary = 5000;
Object.assign(detailed.expenses, { housing: 1500, groceries: 600, dining: 300 });
detailed.debts = [{ name: 'Car', balance: 9000, rate: 6, minPayment: 400 }];
detailed.expenses.debtPayments = 999; // ignored when itemised debts exist
r = evaluate(detailed, null);
ok(r.figures.spend === 2800, `itemised debts replace the debt-payments line (${r.figures.spend})`);

console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
