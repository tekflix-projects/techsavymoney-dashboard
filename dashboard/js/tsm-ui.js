/* ─── TSM · Shared-State UI ──────────────────────────────────────
 *
 * The visible half of Layer 1:
 *   1. Hydrates each tool's empty fields from the shared store.
 *   2. Tells the user when that happened, with a one-click undo.
 *   3. Gives them a permanent, honest control over the data —
 *      where it lives, when it expires, and how to erase it.
 *
 * (3) is not optional garnish. The moment a tool starts remembering
 * financial figures, the user is owed a visible way to see and revoke
 * that. It is also the product's whole positioning, so it should be
 * on screen rather than buried in a privacy policy nobody opens.
 * ──────────────────────────────────────────────────────────────── */

(() => {
  'use strict';

  if (!window.TSM) {
    console.error('[TSM] store.js must load before tsm-ui.js');
    return;
  }

  const TOOL = document.body?.dataset.tool ?? null;

  /* ── Small DOM helpers (no innerHTML with dynamic values) ─────── */

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v !== null && v !== undefined) {
        node.setAttribute(k, String(v));
      }
    }
    for (const child of children.flat()) {
      if (child == null) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  };

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const formatRemaining = (ms) => {
    if (ms == null) return null;
    const mins = Math.max(0, Math.round(ms / 60000));
    if (mins < 60) return `${plural(mins, 'minute')}`;
    const hours = Math.round(mins / 60);
    if (hours < 48) return `${plural(hours, 'hour')}`;
    return `${plural(Math.round(hours / 24), 'day')}`;
  };

  /* ── 1. Hydration + prefill banner ─────────────────────────────── */

  const undoPrefill = (fields) => {
    window.TSM.transact((store) => {
      for (const field of fields) {
        field.value = '';
        field.classList.remove('tsm-prefilled');
        if (field.dataset.tsmBucket) store.setBucket(field.dataset.tsmBucket, null);
        else if (field.dataset.tsm) store.set(field.dataset.tsm, null);
      }
    });
    window.update?.();
  };

  const showPrefillBanner = (fields) => {
    const anchor = document.querySelector('[data-tsm-banner]')
      ?? document.querySelector('.tool-header');
    if (!anchor) return;

    const banner = el('div', { class: 'tsm-banner', role: 'status' },
      el('span', { class: 'tsm-banner-icon', 'aria-hidden': 'true' }, '↩'),
      el('span', { class: 'tsm-banner-text' },
        el('strong', { text: `${plural(fields.length, 'field')} filled in` }),
        ' from numbers you entered in your other tools.'),
      el('button', {
        type: 'button',
        class: 'tsm-banner-undo',
        onClick: () => { undoPrefill(fields); banner.remove(); },
      }, 'Clear them'),
      el('button', {
        type: 'button',
        class: 'tsm-banner-close',
        'aria-label': 'Dismiss',
        onClick: () => banner.remove(),
      }, '×'),
    );
    anchor.after(banner);
  };

  /* ── 1b. Cross-tool summary strip ──────────────────────────────
   * The proof that these are one picture rather than five calculators:
   * figures computed from what you entered *elsewhere*, shown here. */

  const money = (n) => {
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(Math.round(n));
    return `${sign}$${abs.toLocaleString('en-US')}`;
  };

  const summaryItems = () => {
    const d = window.TSM.derived();
    const items = [];
    if (d.totalAssets > 0 || d.totalLiabilities > 0) {
      items.push(['Net worth', money(d.netWorth), d.netWorth >= 0 ? 'positive' : 'negative']);
    }
    if (d.totalIncome > 0) {
      items.push(['Monthly surplus', money(d.surplus), d.surplus >= 0 ? 'positive' : 'negative']);
    }
    if (d.runwayMonths != null && d.liquid > 0) {
      // Deliberately not called "runway": the Financial Runway tool reports a
      // different, larger figure because it also counts credit headroom and
      // debt minimums. Two numbers under one name would just confuse.
      items.push(['Savings cover', `${d.runwayMonths.toFixed(1)} mo`, null]);
    }
    if (d.debtMinimums > 0) {
      items.push(['Debt minimums', `${money(d.debtMinimums)}/mo`, null]);
    }
    return items;
  };

  const mountSummary = (anchor) => {
    const strip = el('div', { class: 'tsm-summary', hidden: 'hidden' });
    anchor.after(strip);

    const render = () => {
      const items = summaryItems();
      strip.hidden = items.length < 2;   // one lonely figure isn't a picture
      if (strip.hidden) return;
      strip.replaceChildren(
        ...items.map(([label, value, tone]) =>
          el('div', { class: 'tsm-summary-item' },
            el('span', { class: 'tsm-summary-label', text: label }),
            el('span', { class: `tsm-summary-value${tone ? ' ' + tone : ''}`, text: value }),
          ),
        ),
      );
    };

    render();
    return render;
  };

  /* ── 1c. Shareable scenarios (Layer 3) ─────────────────────────
   * The link carries the figures in its fragment, so nothing is stored
   * and no account is needed. That also means the link *is* the data —
   * which the UI says out loud rather than burying. */

  const buildShareLink = async () => {
    const token = await window.TSM.encodeScenario();
    const base = location.origin + location.pathname;
    return `${base}#s=${token}`;
  };

  const copyToClipboard = async (text, field) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Clipboard API needs a secure context and a user gesture; falling
      // back to a selection lets the user hit Cmd-C themselves.
      field?.select?.();
      return false;
    }
  };

  const mountShare = (panel) => {
    const wrap = el('div', { class: 'tsm-share' });
    const button = el('button', { type: 'button', class: 'tsm-share-btn' }, 'Share this scenario');
    const out = el('div', { class: 'tsm-share-out', hidden: 'hidden' });
    wrap.append(button, out);

    button.addEventListener('click', async () => {
      if (window.TSM.filledCount() === 0) {
        out.hidden = false;
        out.replaceChildren(el('p', { class: 'tsm-share-note',
          text: 'Enter some numbers first — there is nothing to share yet.' }));
        return;
      }
      button.disabled = true;
      button.textContent = 'Building link…';
      try {
        const url = await buildShareLink();
        const field = el('input', { class: 'tsm-share-field', readonly: 'readonly', value: url });
        const copied = await copyToClipboard(url, field);
        out.hidden = false;
        out.replaceChildren(
          el('p', { class: 'tsm-share-note' },
            el('strong', { text: copied ? 'Link copied. ' : 'Press Cmd/Ctrl-C to copy. ' }),
            'It carries your figures inside it, so anyone you send it to can see them. ',
            'The part after the # is never sent to a server — not ours, not anyone\u2019s.'),
          field,
        );
        field.focus();
        field.select();
      } catch (err) {
        console.error('[TSM] share failed', err);
        out.hidden = false;
        out.replaceChildren(el('p', { class: 'tsm-share-note',
          text: 'Could not build a link in this browser.' }));
      } finally {
        button.disabled = false;
        button.textContent = 'Share this scenario';
      }
    });

    panel.append(wrap);
  };

  /** Read an incoming #s= scenario, then strip it from the address bar. */
  const readIncomingScenario = async () => {
    const match = /[#&]s=([A-Za-z0-9_-]+)/.exec(location.hash);
    if (!match) return null;
    const scenario = await window.TSM.decodeScenario(match[1]);
    // Clear the fragment either way: a stale token in the URL would be
    // re-applied on every reload and shoulder-surfs in the address bar.
    history.replaceState(null, '', location.pathname + location.search);
    return scenario;
  };

  const showScenarioBanner = (scenario, applied) => {
    const anchor = document.querySelector('[data-tsm-banner]')
      ?? document.querySelector('.tool-header')
      ?? document.querySelector('.container');
    if (!anchor) return;

    const banner = el('div', { class: 'tsm-banner tsm-banner-share', role: 'status' },
      el('span', { class: 'tsm-banner-icon', 'aria-hidden': 'true' }, '\u2197'),
      el('span', { class: 'tsm-banner-text' },
        el('strong', { text: applied ? 'Viewing a shared scenario. ' : 'Someone shared a scenario with you. ' }),
        applied
          ? 'These figures came from the link you opened, not from us.'
          : 'Loading it will replace the numbers you already have here.'),
    );

    if (!applied) {
      banner.append(
        el('button', { type: 'button', class: 'tsm-banner-undo',
          onClick: () => { window.TSM.replace(scenario); location.reload(); } }, 'Load it'),
        el('button', { type: 'button', class: 'tsm-banner-close', 'aria-label': 'Dismiss',
          onClick: () => banner.remove() }, '\u00D7'),
      );
    } else {
      banner.append(el('button', { type: 'button', class: 'tsm-banner-close',
        'aria-label': 'Dismiss', onClick: () => banner.remove() }, '\u00D7'));
    }
    anchor.after(banner);
  };

  /** Apply an incoming scenario, or offer it if there is work to protect. */
  const applyIncoming = (scenario) => {
    const hadData = window.TSM.filledCount() > 0;
    if (hadData) {
      showScenarioBanner(scenario, false);
      return false;
    }
    window.TSM.replace(scenario);
    window.TSM.hydrate();
    window.update?.();
    showScenarioBanner(scenario, true);
    return true;
  };

  /* Pasting a share link while already on the site changes only the
     fragment, and a fragment-only navigation does not reload the page —
     so the load-time path would never see it. Catch it here too. */
  window.addEventListener('hashchange', async () => {
    try {
      const scenario = await readIncomingScenario();
      if (scenario) applyIncoming(scenario);
    } catch (err) {
      console.error('[TSM] could not read shared scenario', err);
    }
  });

  /* ── 1d. Import / export ───────────────────────────────────────
   * For people who would rather fill in a spreadsheet than type into
   * five tools. The file is read inside this tab and never uploaded,
   * and the copy says so at the moment it matters: next to the button. */

  const FLASH_KEY = 'tsm.flash.v1';

  const exportFilename = () => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `techsavymoney-numbers-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.csv`;
  };

  const downloadNumbers = () => {
    const T = window.TSMTransfer;
    T.download(T.toCSV(window.TSM.snapshot()), exportFilename());
  };

  /** Merge an import into the store, then reload so every tool (including
   *  the debt rows, which seed once at boot) redraws from it. */
  const applyImport = (result, filename) => {
    const before = window.TSM.snapshot();
    const patch = structuredClone(result.patch);
    // card.balance mirrors liabilities.creditCards only while it is empty,
    // so a mirror left over from the old figure would go stale. Move it too.
    const nextCards = patch.liabilities?.creditCards;
    if (nextCards != null && patch.card?.balance == null
        && before.card.balance === before.liabilities.creditCards) {
      patch.card = { ...patch.card, balance: nextCards };
    }
    window.TSM.patch(patch);
    if (result.debts) window.TSM.setDebts(result.debts);
    try {
      // Counts only — never figures — so nothing new lands in storage.
      sessionStorage.setItem(FLASH_KEY, JSON.stringify({
        figures: result.figures,
        debts: result.debts?.length ?? 0,
        name: String(filename ?? '').slice(0, 80),
      }));
    } catch { /* banner is a nicety */ }
    location.reload();
  };

  const mountTransfer = (container, { compact = false } = {}) => {
    const T = window.TSMTransfer;
    if (!T) return;

    const fileInput = el('input', {
      type: 'file', accept: '.csv,text/csv,text/plain', class: 'tsm-transfer-file',
      'aria-hidden': 'true', tabindex: '-1',
    });
    const out = el('div', { class: 'tsm-transfer-out', role: 'status', 'aria-live': 'polite' });
    const hasData = window.TSM.filledCount() > 0;

    const importBtn = el('button', { type: 'button', class: 'tsm-transfer-btn primary',
      onClick: () => fileInput.click() }, 'Import from a file');
    const exportBtn = el('button', { type: 'button', class: 'tsm-transfer-btn',
      onClick: downloadNumbers }, hasData ? 'Download my numbers' : 'Get the template');

    const showError = (message) => {
      out.replaceChildren(el('p', { class: 'tsm-transfer-msg error', text: message }));
    };

    const showPreview = (result, filename) => {
      const debtCount = result.debts?.length ?? 0;
      if (result.figures === 0 && debtCount === 0) {
        showError('No numbers found in that file. Fill in the Value column, save it, then import it again.');
        return;
      }
      const found = [plural(result.figures, 'figure'), debtCount ? plural(debtCount, 'debt') : null]
        .filter(Boolean).join(' and ');
      const changed = T.conflicts(window.TSM.snapshot(), result);
      const preview = el('div', { class: 'tsm-transfer-preview' },
        el('p', { class: 'tsm-transfer-msg' },
          el('strong', { text: `Found ${found}` }), ` in ${filename}.`),
        changed.length
          ? el('p', { class: 'tsm-transfer-msg warn',
              text: 'This will replace what you already entered for '
                + changed.slice(0, 4).join(', ') + (changed.length > 4 ? ', …' : '') + '.' })
          : '',
        result.skipped.length
          ? el('p', { class: 'tsm-transfer-msg muted',
              text: `${plural(result.skipped.length, 'row')} skipped (${result.skipped[0].key}: ${result.skipped[0].reason}${result.skipped.length > 1 ? ', …' : ''}).` })
          : '',
        el('div', { class: 'tsm-transfer-actions' },
          el('button', { type: 'button', class: 'tsm-transfer-btn primary',
            onClick: () => applyImport(result, filename) }, 'Fill in my tools'),
          el('button', { type: 'button', class: 'tsm-transfer-btn',
            onClick: () => out.replaceChildren() }, 'Cancel'),
        ),
      );
      out.replaceChildren(preview);
    };

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';          // allow re-picking the same file
      if (!file) return;
      try {
        const result = T.fromCSV(await T.readFile(file));
        if (!result.ok) showError(result.error);
        else showPreview(result, file.name);
      } catch (err) {
        showError(err?.message || 'Could not read that file.');
      }
    });

    const node = el('div', { class: 'tsm-transfer' + (compact ? ' compact' : '') },
      el('div', { class: 'tsm-transfer-row' },
        compact ? '' : el('span', { class: 'tsm-transfer-text' },
          el('strong', { text: 'Rather not type it all in? ' }),
          'Fill in our spreadsheet template and import it. It’s read in this tab, never uploaded.'),
        el('div', { class: 'tsm-transfer-actions' }, importBtn, exportBtn),
      ),
      compact ? el('p', { class: 'tsm-share-note',
        text: 'Import reads a CSV inside this tab; it is never uploaded. The download is built on this device.' }) : '',
      fileInput,
      out,
    );
    container.append(node);
    return node;
  };

  /** One-shot note left by applyImport just before it reloaded. */
  const takeImportFlash = () => {
    try {
      const flash = JSON.parse(sessionStorage.getItem(FLASH_KEY) ?? 'null');
      sessionStorage.removeItem(FLASH_KEY);
      return flash;
    } catch { return null; }
  };

  const showImportedBanner = (flash) => {
    if (!flash) return;
    const anchor = document.querySelector('[data-tsm-banner]')
      ?? document.querySelector('.tool-header')
      ?? document.querySelector('.container');
    if (!anchor) return;
    const what = [plural(flash.figures || 0, 'figure'), flash.debts ? plural(flash.debts, 'debt') : null]
      .filter(Boolean).join(' and ');
    anchor.after(el('div', { class: 'tsm-banner', role: 'status' },
      el('span', { class: 'tsm-banner-icon', 'aria-hidden': 'true' }, '⤓'),
      el('span', { class: 'tsm-banner-text' },
        el('strong', { text: `Imported ${what}` }),
        flash.name ? ` from ${flash.name}. ` : '. ',
        'The file was read in this tab and never uploaded. Every tool now uses these numbers.'),
      el('button', { type: 'button', class: 'tsm-banner-close', 'aria-label': 'Dismiss',
        onClick: (e) => e.currentTarget.parentElement.remove() }, '×'),
    ));
  };

  /* ── 2. Privacy control ────────────────────────────────────────── */

  let refreshPanel = () => {};

  const buildPrivacyBar = () => {
    const panel = el('div', {
      class: 'tsm-privacy-panel',
      id: 'tsmPrivacyPanel',
      hidden: 'hidden',
    });

    const pill = el('button', {
      type: 'button',
      class: 'tsm-privacy-pill',
      'aria-expanded': 'false',
      'aria-controls': 'tsmPrivacyPanel',
    },
      el('span', { class: 'tsm-privacy-dot', 'aria-hidden': 'true' }),
      el('span', { class: 'tsm-privacy-label' }),
    );

    const wrap = el('div', { class: 'tsm-privacy' }, panel, pill);

    const setOpen = (open) => {
      panel.hidden = !open;
      pill.setAttribute('aria-expanded', String(open));
      wrap.classList.toggle('open', open);
      if (open) refreshPanel();
    };

    pill.addEventListener('click', () => setOpen(panel.hidden));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !panel.hidden) { setOpen(false); pill.focus(); }
    });

    document.addEventListener('click', (e) => {
      if (!panel.hidden && !wrap.contains(e.target)) setOpen(false);
    });

    refreshPanel = () => {
      const count = window.TSM.filledCount();
      const tools = window.TSM.toolsUsed.length;
      const mode = window.TSM.mode;
      const remaining = formatRemaining(
        window.TSM.expiresAt ? window.TSM.expiresAt - Date.now() : null,
      );

      pill.querySelector('.tsm-privacy-label').textContent =
        count === 0 ? 'Private by default' : `${plural(count, 'figure')} · on this device only`;
      wrap.classList.toggle('has-data', count > 0);

      const counting = window.TSMAnalytics?.enabled === true;

      panel.replaceChildren(
        el('div', { class: 'tsm-privacy-head' },
          el('strong', { text: 'Your numbers never leave this device' }),
          el('span', { class: 'tsm-privacy-bytes',
                       text: `${window.TSM.figuresSent} figures sent` }),
        ),
        el('p', { class: 'tsm-privacy-copy' },
          count === 0
            ? 'Nothing is stored yet. When you enter numbers they stay in this browser — there is no account and no database behind these tools.'
            : `You've entered ${plural(count, 'figure')} across ${plural(tools || 1, 'tool')}. They are kept in your browser so you don't have to retype them, and nowhere else.`,
        ),
        el('div', { class: 'tsm-privacy-modes', role: 'radiogroup', 'aria-label': 'How long to keep your numbers' },
          [
            ['session', 'Until I close this tab', 'Cleared automatically when the tab closes.'],
            ['device', 'Save on this device', 'Kept in this browser for 90 days after your last visit, so you can come back to it.'],
          ].map(([value, label, hint]) =>
            el('label', { class: 'tsm-privacy-mode' + (mode === value ? ' active' : '') },
              el('input', {
                type: 'radio', name: 'tsm-mode', value,
                ...(mode === value ? { checked: 'checked' } : {}),
                onChange: () => { window.TSM.mode = value; refreshPanel(); },
              }),
              el('span', {},
                el('span', { class: 'tsm-privacy-mode-label', text: label }),
                el('span', { class: 'tsm-privacy-mode-hint', text: hint }),
              ),
            ),
          ),
        ),
        remaining && mode === 'device'
          ? el('p', { class: 'tsm-privacy-expiry', text: `Auto-clears in ${remaining}.` })
          : '',
        el('button', {
          type: 'button',
          class: 'tsm-privacy-clear',
          disabled: count === 0 ? 'disabled' : null,
          onClick: () => {
            window.TSM.clear();
            for (const field of document.querySelectorAll('[data-tsm], [data-tsm-bucket]')) {
              field.value = '';
              field.classList.remove('tsm-prefilled');
            }
            window.update?.();
            refreshPanel();
          },
        }, 'Erase everything now'),
        // Named out loud. Burying this would turn the DevTools dare into
        // a trap instead of an invitation.
        counting
          ? el('p', { class: 'tsm-privacy-note' },
              `We count anonymous page views through ${window.TSMAnalytics.vendor} — no cookies, `
              + 'no fingerprinting, no account — so we can tell which tools are worth building. '
              + 'It records that a page was opened. Never what you typed into it.')
          : '',
        el('p', { class: 'tsm-privacy-proof' },
          counting
            ? 'Check for yourself: open DevTools → Network and use any tool. The only thing that '
              + 'leaves is that one page-view ping — none of your figures are in it.'
            : 'Not taking our word for it? Open DevTools → Network and use any tool. Nothing leaves.'),
      );
      mountShare(panel);
      const transferSlot = el('div', { class: 'tsm-share' });
      panel.append(transferSlot);
      mountTransfer(transferSlot, { compact: true });
    };

    refreshPanel();
    return wrap;
  };

  /* ── 3. Boot ───────────────────────────────────────────────────── */

  const init = async () => {
    if (TOOL) window.TSM.markTool(TOOL);

    // A shared link is resolved first: if this browser is empty we adopt
    // it outright, otherwise we ask rather than overwriting their work.
    let incoming = null;
    try {
      incoming = await readIncomingScenario();
    } catch (err) {
      console.error('[TSM] could not read shared scenario', err);
    }
    // Adopted before hydration below, so the tool's fields fill from it.
    const adopted = incoming ? window.TSM.filledCount() === 0 : false;
    if (incoming && adopted) window.TSM.replace(incoming);

    // Let each tool adapt before generic hydration (the debt tool seeds
    // its rows here), then fill whatever is still empty.
    document.dispatchEvent(new CustomEvent('tsm:beforehydrate'));

    const imported = takeImportFlash();

    const filled = window.TSM.hydrate();
    if (filled.length > 0) {
      window.update?.();          // recompute once, not once per field
      // After an import the fields came from the file, not "your other
      // tools", so the import banner speaks for them instead.
      if (!incoming && !imported) showPrefillBanner(filled);
    }
    if (incoming) showScenarioBanner(incoming, adopted);
    showImportedBanner(imported);

    // A page can give the summary strip and import bar their own slot
    // (data-tsm-tools) so they don't sit between the header and the result.
    const anchor = document.querySelector('[data-tsm-tools]')
      ?? document.querySelector('[data-tsm-banner]')
      ?? document.querySelector('.tool-header');
    const renderSummary = anchor ? mountSummary(anchor) : () => {};
    if (anchor && TOOL) {
      // Inserted after the header, so it sits above the banners and strip.
      const frag = document.createDocumentFragment();
      mountTransfer(frag);
      anchor.after(frag);
    }

    document.body.append(buildPrivacyBar());
    for (const slot of document.querySelectorAll('[data-tsm-share]')) mountShare(slot);

    // Keep the pill and strip honest as the user types, without thrashing.
    // Deliberately a timer rather than requestAnimationFrame: rAF is paused
    // in a background tab, so a user typing in one tab and switching to
    // another would come back to stale figures.
    let queued = 0;
    window.TSM.subscribe(() => {
      if (queued) return;
      queued = setTimeout(() => { queued = 0; refreshPanel(); renderSummary(); }, 60);
    });

    document.dispatchEvent(new CustomEvent('tsm:ready'));
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();

/* ─── Scroll reveal ──────────────────────────────────────────────
 * Cards below the fold fade up as they arrive. Only elements that start
 * off-screen are hidden, so nothing visible on load ever blinks, and
 * the whole thing is skipped for reduced-motion users or old browsers. */
(() => {
  'use strict';
  if (!('IntersectionObserver' in window)) return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const run = () => {
    const targets = document.querySelectorAll(
      '.q-card, .step-card, .why, .asset, .signature-box, .runway-grid > .card, .tool-layout .card, .coming-box, .disc, .tcard, .console');
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('in');
        io.unobserve(e.target);
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    let i = 0;
    for (const el of targets) {
      if (el.getBoundingClientRect().top < window.innerHeight) continue;
      el.classList.add('reveal');
      el.style.transitionDelay = `${(i++ % 3) * 70}ms`;
      io.observe(el);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
  else run();
})();

/* ─── Site chrome: search, newsletter, contact ───────────────────
 * The search is a small command palette over the site's own tools and
 * topics. It runs entirely in the page — nothing typed into it is sent
 * anywhere, consistent with every other input on the site. */
(() => {
  'use strict';

  const ITEMS = [
    ['Money Checkup', 'One score, four vitals, your three next steps', 'checkup.html', 'start score health overview beginner where do i stand'],
    ['Financial Runway', 'How long you could last if income stopped', 'runway.html', 'job loss layoff emergency fund savings months unemployment'],
    ['Budget Planner', 'Where your money goes each month', 'budget.html', 'spending expenses cash flow 50/30/20 money management'],
    ['Debt Payoff', 'Avalanche vs snowball, and your debt-free date', 'debt-payoff.html', 'loans payoff credit debt free plan'],
    ['Credit Card Payoff', 'What the minimum really costs', 'credit-card.html', 'credit card interest apr balance minimum payment'],
    ['Compound Growth', 'What one habit grows into over time', 'spending-simulator.html', 'compound interest savings habit simulator invest growth'],
    ['Net Worth', 'What you own minus what you owe', 'net-worth.html', 'assets liabilities wealth getting ahead'],
    ['Investing Readiness', 'Am I ready to invest, and how much is safe?', 'invest.html', 'investing stocks index funds etf real estate business 401k match'],
    ['Money Management', 'Budgeting, cash flow and saving', 'index.html#money', 'topic category guides'],
    ['Investing & Wealth', 'Principles, risk and long-term wealth', 'index.html#investing', 'topic category guides'],
    ['Credit & Debt', 'Use credit intelligently, clear expensive debt', 'index.html#credit', 'topic category guides'],
    ['Banking & Rewards', 'Coming soon — rewards, points, banking', 'index.html#banking', 'topic category rewards points travel bank'],
    ['Technology & Money', 'Coming soon — AI and automation in personal finance', 'index.html#technology', 'topic category ai automation'],
    ['Privacy & Terms', 'Exactly what happens to your information', 'privacy.html', 'privacy data terms legal'],
    ['About', 'Financial literacy before financial freedom', 'about.html', 'about company mission'],
  ].map(([title, desc, href, kw]) => ({ title, desc, href, hay: `${title} ${desc} ${kw}`.toLowerCase() }));

  let overlay = null;
  let active = 0;
  let results = ITEMS;

  const build = () => {
    overlay = document.createElement('div');
    overlay.className = 'search-overlay';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="search-panel" role="dialog" aria-modal="true" aria-label="Search">
        <div class="search-field">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input type="search" placeholder="Search tools and topics…" aria-label="Search tools and topics" autocomplete="off" />
          <kbd>esc</kbd>
        </div>
        <ul class="search-results" role="listbox"></ul>
      </div>`;
    document.body.append(overlay);
    const input = overlay.querySelector('input');
    input.addEventListener('input', () => { filter(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter' && results[active]) { location.href = results[active].href; close(); }
    });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  };

  const render = () => {
    const list = overlay.querySelector('.search-results');
    list.replaceChildren(...(results.length ? results : [null]).map((it, i) => {
      const li = document.createElement('li');
      if (!it) { li.className = 'search-empty'; li.textContent = 'Nothing matches — try "debt", "invest" or "budget".'; return li; }
      const a = document.createElement('a');
      a.href = it.href;
      a.className = i === active ? 'on' : '';
      a.setAttribute('role', 'option');
      const t = document.createElement('strong'); t.textContent = it.title;
      const d = document.createElement('span'); d.textContent = it.desc;
      a.append(t, d);
      a.addEventListener('click', close);
      li.append(a);
      return li;
    }));
  };
  const filter = (q) => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    results = words.length ? ITEMS.filter((it) => words.every((w) => it.hay.includes(w))) : ITEMS;
    active = 0;
    render();
  };
  const move = (d) => { if (!results.length) return; active = (active + d + results.length) % results.length; render(); overlay.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); };
  const open = () => {
    if (!overlay) build();
    overlay.hidden = false;
    document.documentElement.classList.add('search-open');
    const input = overlay.querySelector('input');
    input.value = ''; filter('');
    requestAnimationFrame(() => input.focus());
  };
  const close = () => {
    if (!overlay) return;
    overlay.hidden = true;
    document.documentElement.classList.remove('search-open');
  };

  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    if (t.closest('[data-search-open]')) { e.preventDefault(); document.getElementById('mobileNav')?.classList.remove('open'); open(); }
    if (t.closest('[data-contact]')) { e.preventDefault(); document.getElementById('feedback-btn')?.click(); }
    if (t.closest('[data-scroll-letter]')) {
      e.preventDefault();
      const box = document.getElementById('letter');
      box?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => box?.querySelector('input[type=email]')?.focus({ preventScroll: true }), 500);
    }
  });
  document.addEventListener('keydown', (e) => {
    const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); open(); }
    else if (e.key === 'Escape' && overlay && !overlay.hidden) close();
  });

  // Footer newsletter → /api/form (the same endpoint as every other form).
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || !form.matches('[data-updates-form]')) return;
    e.preventDefault();
    const msg = form.parentElement.querySelector('.footer-form-msg');
    const body = new URLSearchParams({
      'form-name': 'updates',
      'bot-field': form.elements['bot-field']?.value || '',
      email: form.elements.email.value.trim(),
    });
    fetch('/api/form', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
      .then((r) => { if (!r.ok) throw new Error(r.status); form.hidden = true; if (msg) msg.textContent = '✓ You’re on the list. One email when something new ships.'; })
      .catch(() => { if (msg) msg.textContent = 'That didn’t go through — please try again.'; });
  });
})();

/* ─── Depth & motion ("4D") ──────────────────────────────────────
 * 3D that responds to the visitor, layered on top of static design so
 * nothing depends on it:
 *   • hero glass panels parallax with the pointer (and a moving glint)
 *   • cards lean toward the pointer with a soft glare
 *   • category artwork draws itself in when scrolled into view
 *   • key figures count up the first time they're seen
 * Pointer effects only run on devices with a real pointer; everything
 * is skipped for reduced-motion users. */
(() => {
  'use strict';
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

  const run = () => {
    /* Hero parallax */
    const art = document.querySelector('.hero-art');
    if (art && finePointer && !reduce) {
      const hero = art.closest('.hero') || art;
      let raf = 0, tx = 0, ty = 0, cx = 0, cy = 0;
      const tick = () => {
        cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08;
        art.style.setProperty('--mx', cx.toFixed(3));
        art.style.setProperty('--my', cy.toFixed(3));
        raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.001 ? requestAnimationFrame(tick) : 0;
      };
      hero.addEventListener('pointermove', (e) => {
        const r = art.getBoundingClientRect();
        tx = Math.max(-1, Math.min(1, ((e.clientX - (r.left + r.width / 2)) / (r.width / 2)) * 0.8));
        ty = Math.max(-1, Math.min(1, ((e.clientY - (r.top + r.height / 2)) / (r.height / 2)) * 0.8));
        if (!raf) raf = requestAnimationFrame(tick);
      });
      hero.addEventListener('pointerleave', () => { tx = 0; ty = 0; if (!raf) raf = requestAnimationFrame(tick); });
    }

    /* Tilt cards */
    if (finePointer && !reduce) {
      const MAX = 6;
      for (const card of document.querySelectorAll('.tcard, .disc, .console')) {
        card.setAttribute('data-tilt', '');
        const max = card.classList.contains('console') ? 4 : MAX;
        card.addEventListener('pointermove', (e) => {
          const r = card.getBoundingClientRect();
          const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
          card.classList.add('tilting');
          card.style.setProperty('--ry', `${((px - 0.5) * 2 * max).toFixed(2)}deg`);
          card.style.setProperty('--rx', `${((0.5 - py) * 2 * max).toFixed(2)}deg`);
          card.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
          card.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
          card.style.setProperty('--glare', '1');
          const artEl = card.querySelector('.disc-art');
          if (artEl) { artEl.style.setProperty('--lx', `${(px * 100).toFixed(1)}%`); artEl.style.setProperty('--ly', `${(py * 160).toFixed(1)}%`); }
        });
        card.addEventListener('pointerleave', () => {
          card.classList.remove('tilting');
          card.style.setProperty('--rx', '0deg'); card.style.setProperty('--ry', '0deg');
          card.style.setProperty('--glare', '0');
        });
      }
    }

    /* Category artwork: mark strokes to draw, nodes to twinkle */
    const discs = document.querySelectorAll('.disc');
    discs.forEach((disc) => {
      let i = 0;
      for (const el of disc.querySelectorAll('.disc-art svg path, .disc-art svg circle, .disc-art svg rect')) {
        const stroked = el.getAttribute('stroke') || el.closest('[stroke]');
        const fillAttr = el.getAttribute('fill') || el.parentElement.closest('[fill]')?.getAttribute('fill');
        const filled = !!fillAttr && fillAttr !== 'none';
        if (stroked && !filled) { el.setAttribute('pathLength', '1'); el.setAttribute('data-draw', ''); el.style.setProperty('--i', i++); }
        else if (el.tagName === 'circle' && filled) { el.setAttribute('data-twinkle', ''); el.style.setProperty('--i', i++); }
      }
    });
    const drawIO = 'IntersectionObserver' in window && !reduce
      ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.add('drawn'); drawIO.unobserve(e.target); } }, { threshold: 0.25 })
      : null;
    discs.forEach((d) => (drawIO ? drawIO.observe(d) : d.classList.add('drawn')));

    /* Count-up figures */
    const targets = [...document.querySelectorAll('.cp-big, .g-big')];
    const parseNum = (el) => {
      const node = el.firstChild;
      if (!node || node.nodeType !== 3) return null;
      const m = node.textContent.match(/^(\s*[+$−-]*\$?)([\d,]+(?:\.\d+)?)(.*)$/);
      return m ? { node, pre: m[1], val: parseFloat(m[2].replace(/,/g, '')), dec: (m[2].split('.')[1] || '').length, comma: m[2].includes(','), post: m[3] } : null;
    };
    const fmt = (v, p) => {
      let s = v.toFixed(p.dec);
      if (p.comma) s = Number(s).toLocaleString('en-US', { minimumFractionDigits: p.dec, maximumFractionDigits: p.dec });
      return p.pre + s + p.post;
    };
    const countIO = 'IntersectionObserver' in window && !reduce
      ? new IntersectionObserver((es) => {
          for (const e of es) {
            if (!e.isIntersecting) continue;
            countIO.unobserve(e.target);
            const p = parseNum(e.target); if (!p) continue;
            const t0 = performance.now(), dur = 1400;
            const step = (now) => {
              const k = Math.min(1, (now - t0) / dur), eased = 1 - Math.pow(1 - k, 4);
              p.node.textContent = fmt(p.val * eased, p);
              if (k < 1) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }
        }, { threshold: 0.6 })
      : null;
    if (countIO) targets.forEach((t) => { t.setAttribute('data-count', ''); countIO.observe(t); });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
  else run();
})();
