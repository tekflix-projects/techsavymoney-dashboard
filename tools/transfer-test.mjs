// Exercise the import/export core outside the browser.
// Run from anywhere:  node tools/transfer-test.mjs
import fs from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
new Function(fs.readFileSync(here + '../dashboard/js/transfer.js', 'utf8'))();
const { toCSV, fromCSV, conflicts, FIELDS } = globalThis.TSMTransfer;

const t = (name, cond, extra = '') =>
  console.log(`${cond ? '✓' : '✗ FAIL'}  ${name}${extra ? '  → ' + extra : ''}`);

const state = {
  income: { primary: 5200, side: null, other: 150.5 },
  expenses: { housing: 1800, groceries: 420 },
  assets: { checking: 3200 },
  liabilities: { creditCards: 6400 },
  card: { balance: 6400, apr: 22, minPayment: null, limit: 12000 },
  debts: [
    { name: 'Visa', balance: 6400, rate: 22, minPayment: 130 },
    { name: '=HYPERLINK("x")', balance: 900, rate: 9, minPayment: 25 },
  ],
};

// 1. Round trip
const csv = toCSV(state);
const back = fromCSV(csv);
t('round trip parses', back.ok, back.error);
t('round trip keeps figures', back.patch.income.primary === 5200 && back.patch.income.other === 150.5
  && back.patch.expenses.housing === 1800 && back.patch.card.limit === 12000);
t('blank cells are not imported', !('side' in back.patch.income));
t('mirrored card balance not duplicated', back.patch.card.balance === undefined);
t('debts round trip', back.debts?.length === 2 && back.debts[0].name === 'Visa'
  && back.debts[1].minPayment === 25, JSON.stringify(back.debts));
t('formula-looking name neutralized in file, restored on import',
  csv.includes(`"'=HYPERLINK(""x"")"`) && back.debts[1].name === '=HYPERLINK("x")');

// 2. Blank template
const blank = fromCSV(toCSV({}));
t('blank template parses with nothing in it', blank.ok && blank.figures === 0 && blank.debts === null);
t('template covers every field', FIELDS.every(([k]) => toCSV({}).includes(k + ',')));

// 3. Spreadsheet-ish values, semicolons, reordered columns
const messy = 'Value;Notes;Key\n"$1,234.50";x;expenses.housing\n22%;;card.apr\nabc;;assets.savings\n-5;;assets.crypto\n7;;nonsense.key\n';
const m = fromCSV(messy);
t('semicolon + reordered columns', m.ok && m.patch.expenses.housing === 1234.5 && m.patch.card.apr === 22);
t('bad values skipped with reasons', m.skipped.length === 3, JSON.stringify(m.skipped));

// 4. Not our file
t('unrelated CSV rejected', !fromCSV('Date,Description,Amount\n2026-01-01,Coffee,-4.50\n').ok);
t('empty file rejected', !fromCSV('   ').ok);

// 5. Debt without a balance is dropped
const d = fromCSV('Key,Value\ndebt.1.name,Ghost\ndebt.2.balance,300\n');
t('debt without balance dropped', d.debts?.length === 1 && d.debts[0].balance === 300);

// 6. Conflicts
const c = conflicts(state, fromCSV('Key,Value\nincome.primary,6000\nassets.checking,3200\n'));
t('conflicts only lists changed figures', c.length === 1 && c[0].startsWith('Take-home'), JSON.stringify(c));
