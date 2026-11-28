/* ─── TSM · Import / Export ──────────────────────────────────────
 *
 * Lets someone fill in a spreadsheet instead of typing into every
 * tool, and take their numbers away with them as a file.
 *
 * PRIVACY GUARANTEES — same as store.js:
 *   • "Import" never uploads. The file is read by FileReader inside
 *     this tab; no fetch / XHR / sendBeacon exists in this file.
 *   • "Export" builds the CSV in memory and hands it to the browser
 *     as a download. Nothing is sent anywhere to make it.
 *
 * One format serves as both the blank template and the export, so a
 * downloaded file can always be edited and imported straight back.
 * The Key column is what the parser trusts; Section and Item are
 * there for the human filling it in.
 * ──────────────────────────────────────────────────────────────── */

(() => {
  'use strict';

  const MAX_BYTES = 1024 * 1024;   // a filled template is ~4 KB
  const TEMPLATE_DEBT_SLOTS = 5;
  const MAX_DEBTS = 25;

  /** [key, section, item]. Keys are store paths. */
  const FIELDS = Object.freeze([
    ['income.primary', 'Income (monthly)', 'Take-home pay (after taxes)'],
    ['income.side', 'Income (monthly)', 'Side income / freelance'],
    ['income.other', 'Income (monthly)', 'Other income'],

    ['expenses.housing', 'Expenses (monthly)', 'Rent or mortgage payment'],
    ['expenses.utilities', 'Expenses (monthly)', 'Utilities (electric, gas, water)'],
    ['expenses.internet', 'Expenses (monthly)', 'Internet & phone'],
    ['expenses.groceries', 'Expenses (monthly)', 'Groceries'],
    ['expenses.dining', 'Expenses (monthly)', 'Dining out & takeout'],
    ['expenses.coffee', 'Expenses (monthly)', 'Coffee & drinks'],
    ['expenses.carPayment', 'Expenses (monthly)', 'Car payment'],
    ['expenses.gas', 'Expenses (monthly)', 'Gas & parking'],
    ['expenses.transit', 'Expenses (monthly)', 'Public transit / rideshare'],
    ['expenses.health', 'Expenses (monthly)', 'Health insurance / medical'],
    ['expenses.gym', 'Expenses (monthly)', 'Gym & fitness'],
    ['expenses.personal', 'Expenses (monthly)', 'Personal care'],
    ['expenses.subscriptions', 'Expenses (monthly)', 'Subscriptions (streaming, apps)'],
    ['expenses.entertainment', 'Expenses (monthly)', 'Entertainment & hobbies'],
    ['expenses.shopping', 'Expenses (monthly)', 'Shopping & clothing'],
    ['expenses.savingsContrib', 'Expenses (monthly)', 'Savings / investments'],
    ['expenses.debtPayments', 'Expenses (monthly)', 'Debt payments (minimum totals)'],
    ['expenses.otherExpenses', 'Expenses (monthly)', 'Other expenses'],

    ['assets.checking', 'Assets (current value)', 'Checking account(s)'],
    ['assets.savings', 'Assets (current value)', 'Savings account(s)'],
    ['assets.emergency', 'Assets (current value)', 'Emergency fund'],
    ['assets.retirement', 'Assets (current value)', '401(k) / 403(b) / TSP'],
    ['assets.ira', 'Assets (current value)', 'IRA / Roth IRA'],
    ['assets.brokerage', 'Assets (current value)', 'Brokerage / stocks'],
    ['assets.crypto', 'Assets (current value)', 'Crypto'],
    ['assets.realestate', 'Assets (current value)', 'Home / real estate'],
    ['assets.vehicles', 'Assets (current value)', 'Vehicles'],
    ['assets.otherAssets', 'Assets (current value)', 'Other assets'],

    ['liabilities.mortgage', 'Debts owed (balance)', 'Mortgage balance'],
    ['liabilities.carLoan', 'Debts owed (balance)', 'Car loan(s)'],
    ['liabilities.studentLoan', 'Debts owed (balance)', 'Student loans'],
    ['liabilities.creditCards', 'Debts owed (balance)', 'Credit card balances'],
    ['liabilities.personalLoans', 'Debts owed (balance)', 'Medical / personal loans'],
    ['liabilities.otherLiabilities', 'Debts owed (balance)', 'Other debt'],

    ['card.balance', 'Credit card', 'Card you are paying off: balance (blank = same as above)'],
    ['card.apr', 'Credit card', 'Card APR (%)'],
    ['card.minPayment', 'Credit card', 'Card minimum payment (monthly)'],
    ['card.limit', 'Credit card', 'Total credit limit across cards'],

    ['shock.continuingIncome', 'If income stopped', 'Income that keeps coming (monthly)'],
    ['shock.continuingMonths', 'If income stopped', 'For how many months'],

    ['assumptions.returnRate', 'Assumptions', 'Expected annual investment return (%)'],
    ['assumptions.debtRate', 'Assumptions', 'Debt interest rate to compare against (%)'],
  ]);

  const FIELD_KEYS = new Set(FIELDS.map(([key]) => key));

  const DEBT_PARTS = Object.freeze([
    ['name', 'name'],
    ['balance', 'balance owed'],
    ['rate', 'interest rate (%)'],
    ['minPayment', 'minimum payment (monthly)'],
  ]);

  /* ── Utilities ─────────────────────────────────────────────────── */

  const deepGet = (obj, path) =>
    path.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);

  const deepPut = (obj, path, value) => {
    const keys = path.split('.');
    const last = keys.pop();
    let node = obj;
    for (const k of keys) node = (node[k] ??= {});
    node[last] = value;
  };

  /** Lenient number parsing for what spreadsheets actually emit:
   *  "$1,234.56", " 22% ", "1 200". Returns null for blank. */
  const parseNumber = (raw) => {
    const s = String(raw ?? '').trim().replace(/^'/, '');
    if (s === '') return null;
    const cleaned = s.replace(/[$€£,\s%]/g, '');
    if (!/^-?\d*\.?\d+$/.test(cleaned)) return NaN;
    return Number.parseFloat(cleaned);
  };

  /** Spreadsheets execute cells that start with these. A debt named
   *  "=HYPERLINK(...)" must come back as text, not a formula. */
  const neutralize = (text) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text);

  const csvCell = (value) => {
    const s = value == null ? '' : String(value);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const round2 = (n) => Math.round(n * 100) / 100;

  /* ── Export ────────────────────────────────────────────────────── */

  function toCSV(state) {
    const rows = [
      ['# TechSavyMoney: your numbers. Fill in the Value column (leave blank to skip), save as CSV, then use Import on any tool.'],
      ['# This file never touched our servers. It holds your figures, so keep it somewhere private.'],
      ['Key', 'Section', 'Item', 'Value'],
    ];

    for (const [key, section, item] of FIELDS) {
      let value = deepGet(state, key);
      // card.balance mirrors liabilities.creditCards; only export it when
      // it says something different, or the template reads as a duplicate.
      if (key === 'card.balance' && value === state?.liabilities?.creditCards) value = null;
      rows.push([key, section, item,
        typeof value === 'number' && Number.isFinite(value) ? round2(value) : '']);
    }

    const debts = Array.isArray(state?.debts) ? state.debts : [];
    const slots = Math.min(MAX_DEBTS, Math.max(TEMPLATE_DEBT_SLOTS, debts.length));
    for (let i = 0; i < slots; i += 1) {
      const debt = debts[i] ?? {};
      for (const [part, label] of DEBT_PARTS) {
        const v = debt[part];
        const cell = part === 'name'
          ? neutralize(String(v ?? ''))
          : (typeof v === 'number' && Number.isFinite(v) ? round2(v) : '');
        rows.push([`debt.${i + 1}.${part}`, 'Itemized debts', `Debt ${i + 1}: ${label}`, cell]);
      }
    }

    // CRLF and a BOM: Excel on Windows mangles UTF-8 without the BOM.
    return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  /* ── Import ────────────────────────────────────────────────────── */

  const detectDelimiter = (text) => {
    const sample = text.split(/\r?\n/).slice(0, 10).join('\n');
    const counts = [',', ';', '\t'].map((d) => [d, sample.split(d).length - 1]);
    counts.sort((a, b) => b[1] - a[1]);
    return counts[0][1] > 0 ? counts[0][0] : ',';
  };

  /** RFC 4180-ish: quoted cells, doubled quotes, newlines in quotes. */
  const parseRows = (text, delim) => {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
        } else cell += ch;
      } else if (ch === '"' && cell === '') {
        quoted = true;
      } else if (ch === delim) {
        row.push(cell); cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i += 1;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
    return rows;
  };

  /**
   * Parse a CSV into a partial state. Returns
   *   { ok, error?, patch, debts, figures, skipped: [{key, reason}] }
   * `patch` only holds keys that had a value, so importing a half-filled
   * template leaves the rest of the picture alone. `debts` is null when
   * the file listed none, meaning "leave existing debts untouched".
   */
  function fromCSV(text) {
    const fail = (error) => ({ ok: false, error, patch: {}, debts: null, figures: 0, skipped: [] });
    if (typeof text !== 'string' || text.trim() === '') return fail('That file is empty.');

    const clean = text.replace(/^﻿/, '');
    const rows = parseRows(clean, detectDelimiter(clean));

    // Find the header so extra or reordered columns still work.
    let keyCol = 0;
    let valueCol = 3;
    let start = 0;
    for (let r = 0; r < Math.min(rows.length, 20); r += 1) {
      const lower = rows[r].map((c) => c.trim().toLowerCase());
      if (lower.includes('key') && lower.includes('value')) {
        keyCol = lower.indexOf('key');
        valueCol = lower.indexOf('value');
        start = r + 1;
        break;
      }
    }

    const patch = {};
    const debtSlots = new Map();
    const skipped = [];
    let figures = 0;
    let recognised = 0;

    for (let r = start; r < rows.length; r += 1) {
      const key = String(rows[r][keyCol] ?? '').trim();
      const raw = rows[r][valueCol] ?? '';
      if (key === '' || key.startsWith('#')) continue;

      const debtMatch = /^debt\.(\d{1,2})\.(name|balance|rate|minPayment)$/.exec(key);
      if (!debtMatch && !FIELD_KEYS.has(key)) {
        skipped.push({ key, reason: 'not a field we recognise' });
        continue;
      }
      recognised += 1;

      if (debtMatch && debtMatch[2] === 'name') {
        const name = String(raw).trim().replace(/^'/, '').slice(0, 60);
        if (name) {
          const slot = debtSlots.get(debtMatch[1]) ?? {};
          slot.name = name;
          debtSlots.set(debtMatch[1], slot);
        }
        continue;
      }

      const n = parseNumber(raw);
      if (n === null) continue;
      if (!Number.isFinite(n)) { skipped.push({ key, reason: `"${String(raw).trim()}" is not a number` }); continue; }
      if (n < 0) { skipped.push({ key, reason: 'negative amounts are not allowed' }); continue; }
      if (n > 1e10) { skipped.push({ key, reason: 'amount is too large' }); continue; }

      if (debtMatch) {
        const slot = debtSlots.get(debtMatch[1]) ?? {};
        slot[debtMatch[2]] = n;
        debtSlots.set(debtMatch[1], slot);
      } else {
        deepPut(patch, key, n);
        figures += 1;
      }
    }

    if (recognised === 0) {
      return fail('This does not look like a TechSavyMoney file. Download the template and fill in its Value column.');
    }

    const debts = [...debtSlots.entries()]
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([, d]) => d)
      .filter((d) => typeof d.balance === 'number' && d.balance > 0)
      .slice(0, MAX_DEBTS)
      .map((d) => ({
        name: d.name ?? '',
        balance: d.balance,
        rate: d.rate ?? null,
        minPayment: d.minPayment ?? null,
      }));

    return {
      ok: true,
      patch,
      debts: debts.length > 0 ? debts : null,
      figures,
      skipped,
    };
  }

  /** Which already-entered figures an import would change. */
  function conflicts(state, result) {
    const changed = [];
    for (const [key, , item] of FIELDS) {
      const incoming = deepGet(result.patch, key);
      const current = deepGet(state, key);
      if (typeof incoming === 'number' && typeof current === 'number' && incoming !== current) {
        changed.push(item);
      }
    }
    if (result.debts && Array.isArray(state?.debts) && state.debts.length > 0) {
      changed.push('your itemized debt list');
    }
    return changed;
  }

  /* ── Browser glue ──────────────────────────────────────────────── */

  /** Read a user-picked File locally. Rejects with a readable message. */
  function readFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) { reject(new Error('No file chosen.')); return; }
      if (file.size > MAX_BYTES) { reject(new Error('That file is too large to be a TechSavyMoney template.')); return; }
      if (/\.(xlsx|xls|numbers|ods)$/i.test(file.name)) {
        reject(new Error('That is a spreadsheet file, not a CSV. In Excel, Sheets or Numbers choose File → Save As / Download → CSV, then import that.'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read that file.'));
      reader.onload = () => {
        const text = String(reader.result ?? '');
        // Zip signature: an .xlsx renamed to .csv.
        if (text.startsWith('PK')) {
          reject(new Error('That is a spreadsheet file, not a CSV. Save it as CSV first, then import it.'));
          return;
        }
        resolve(text);
      };
      reader.readAsText(file);
    });
  }

  function download(text, filename) {
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const api = Object.freeze({ FIELDS, toCSV, fromCSV, conflicts, readFile, download });
  if (typeof window !== 'undefined') window.TSMTransfer = api;
  else globalThis.TSMTransfer = api;
})();
