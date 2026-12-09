/* ─── Chart theming · "luxe" ─────────────────────────────────────
 *
 * One place that makes every chart on the site look like the brand:
 *
 *   • Chrome (grid, ticks, tooltip) follows the CSS tokens, so dark
 *     mode just works.
 *   • Depth: a soft, colour-matched drop shadow under every line, bar
 *     and ring; doughnut slices are shaded inner→outer so they read as
 *     raised; bars catch light on their top edge; area fills glow and
 *     fade to nothing.
 *   • Motion: lines draw in left→right, rings sweep, bars rise in
 *     sequence — the FIRST time a chart appears only. Tools rebuild
 *     their chart on every keystroke, and replaying an entrance on each
 *     keypress would be maddening, so later builds get a quick morph.
 *   • A glass tooltip and a champagne crosshair on line charts.
 *
 * Each tool still chooses its own data colours (they identify a
 * category and must match the HTML legend beside the chart); this file
 * only decides how those colours are rendered.
 * ──────────────────────────────────────────────────────────────── */

(() => {
  'use strict';
  if (typeof Chart === 'undefined') return;

  const token = (name, fallback = '') =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    return t === 'dark' || (t !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  };
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── Colour helpers ──────────────────────────────────────────── */
  const parse = (c) => {
    if (typeof c !== 'string') return null;
    c = c.trim();
    let m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (m) {
      let h = m[1];
      if (h.length === 3) h = [...h].map((x) => x + x).join('');
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    }
    m = c.match(/^rgba?\(([^)]+)\)$/i);
    if (m) return m[1].split(',').slice(0, 3).map((v) => parseFloat(v));
    return null;
  };
  const rgba = (rgb, a) => `rgba(${rgb.map(Math.round).join(',')},${a})`;
  const mix = (rgb, target, t) => rgb.map((v, i) => v + (target[i] - v) * t);
  const lighten = (rgb, t) => mix(rgb, [255, 255, 255], t);
  const darken = (rgb, t) => mix(rgb, [0, 0, 0], t);

  /** The dataset's identifying colour, remembered across re-renders. */
  const baseOf = (ds, index = 0) => {
    const pick = (v) => (Array.isArray(v) ? v[index] : v);
    const src = ds._luxe?.base?.[index]
      ?? parse(pick(ds._luxe?.rawBorder)) ?? parse(pick(ds._luxe?.rawBg));
    return src || [47, 191, 138];
  };

  /* ── Chrome ──────────────────────────────────────────────────── */
  function applyTheme() {
    const dark = isDark();
    Chart.defaults.color = token('--muted', '#646B78');
    Chart.defaults.borderColor = dark ? 'rgba(248,247,242,0.07)' : 'rgba(17,24,39,0.06)';
    Chart.defaults.font.family = token('--font-sans', 'Inter, system-ui, sans-serif');
    Chart.defaults.font.size = 11.5;

    const tt = Chart.defaults.plugins.tooltip;
    tt.backgroundColor = dark ? 'rgba(22,25,28,0.92)' : 'rgba(16,18,20,0.88)';
    tt.titleColor = '#D9BC86';
    tt.titleFont = { weight: '600', size: 11.5 };
    tt.bodyColor = '#F2F0EA';
    tt.bodyFont = { weight: '500', size: 12.5 };
    tt.borderColor = 'rgba(200,174,128,0.35)';
    tt.borderWidth = 1;
    tt.padding = { x: 12, y: 10 };
    tt.cornerRadius = 12;
    tt.caretSize = 6;
    tt.displayColors = true;
    tt.usePointStyle = true;
    tt.boxPadding = 5;
    // Swatches show the series colour, not the white hover dot.
    tt.callbacks = tt.callbacks || {};
    tt.callbacks.labelColor = (c) => {
      const round = c.chart.config.type === 'doughnut' || c.chart.config.type === 'pie';
      const col = rgba(baseOf(c.dataset, round ? c.dataIndex : 0), 1);
      return { borderColor: col, backgroundColor: col, borderWidth: 0, borderRadius: 4 };
    };

    Chart.defaults.plugins.legend.labels.usePointStyle = true;
    Chart.defaults.plugins.legend.labels.pointStyle = 'circle';
    Chart.defaults.plugins.legend.labels.boxWidth = 8;
    Chart.defaults.plugins.legend.labels.boxHeight = 8;
    Chart.defaults.plugins.legend.labels.padding = 16;
    Chart.defaults.plugins.legend.labels.font = { weight: '600', size: 12 };

    Chart.defaults.elements.line.borderCapStyle = 'round';
    Chart.defaults.elements.line.borderJoinStyle = 'round';
    Chart.defaults.elements.point.hoverBorderWidth = 3;
    Chart.defaults.interaction = { mode: 'index', intersect: false };
  }

  /* ── The plugin ──────────────────────────────────────────────── */
  const luxe = {
    id: 'tsmLuxe',

    beforeInit(chart) {
      const canvas = chart.canvas;
      const first = !canvas.dataset.luxeShown && !reduced();
      canvas.dataset.luxeShown = '1';
      const type = chart.config.type;
      const o = chart.config.options;   // raw config: resolved before the first draw
      // Room for the drop shadow and the hover lift, so nothing is clipped.
      const pad = (type === 'doughnut' || type === 'pie') ? 22 : { top: 14, right: 6, bottom: 4, left: 2 };
      o.layout = { ...(o.layout || {}), padding: pad };

      if (!first) {
        o.animation = reduced() ? false : { duration: 280, easing: 'easeOutCubic' };
        if (o.animations) o.animations = {};
        return;
      }
      if (type === 'line') {
        // Progressive draw: each point waits its turn along the x-axis.
        const n = Math.max(1, chart.data.labels?.length || 1);
        const step = Math.min(28, 1100 / n);
        o.animations = {
          x: { type: 'number', easing: 'linear', duration: step, from: NaN,
               delay: (c) => (c.type === 'data' && !c.xStarted ? (c.xStarted = true, c.index * step) : 0) },
          y: { type: 'number', easing: 'linear', duration: step,
               from: (c) => (c.index === 0 ? c.chart.scales.y.getPixelForValue(c.chart.scales.y.min ?? 0)
                 : c.chart.getDatasetMeta(c.datasetIndex).data[c.index - 1]?.getProps(['y'], true).y),
               delay: (c) => (c.type === 'data' && !c.yStarted ? (c.yStarted = true, c.index * step) : 0) },
        };
      } else if (type === 'bar') {
        // Whole cascade stays under ~1s no matter how many bars there are.
        const n = Math.max(1, chart.data.labels?.length || 1);
        const step = Math.min(45, 700 / n);
        o.animation = { duration: 800, easing: 'easeOutQuart',
          delay: (c) => (c.type === 'data' && c.mode === 'default' ? c.dataIndex * step + c.datasetIndex * 90 : 0) };
      } else if (type === 'doughnut' || type === 'pie') {
        o.animation = { duration: 1200, easing: 'easeOutQuart', animateRotate: true, animateScale: true };
      }
    },

    beforeUpdate(chart) {
      const type = chart.config.type;
      const surface = token('--surface', '#fff');

      chart.data.datasets.forEach((ds) => {
        if (!ds._luxe) {
          ds._luxe = { rawBorder: ds.borderColor, rawBg: ds.backgroundColor };
          const raw = Array.isArray(ds.backgroundColor) ? ds.backgroundColor : null;
          if (raw) ds._luxe.base = raw.map((c) => parse(c) || [47, 191, 138]);
        }

        if (type === 'line') {
          const base = baseOf(ds);
          ds.borderWidth = 3;
          // Smooth but honest: monotone interpolation never invents a rise
          // or dip that isn't in the data (plain tension overshoots).
          ds.cubicInterpolationMode = 'monotone';
          ds.tension = 0.4;
          ds.pointRadius = 0;
          ds.pointHoverRadius = 6;
          ds.pointHitRadius = 12;
          ds.pointHoverBackgroundColor = surface;
          ds.pointHoverBorderColor = rgba(base, 1);
          ds.borderColor = (c) => {
            const a = c.chart.chartArea;
            if (!a || c.type === 'dataset' && !c.element) return rgba(base, 1);
            const g = c.chart.ctx.createLinearGradient(a.left, 0, a.right, 0);
            g.addColorStop(0, rgba(lighten(base, 0.25), 1));
            g.addColorStop(1, rgba(base, 1));
            return g;
          };
          if (ds.fill) {
            ds.backgroundColor = (c) => {
              const a = c.chart.chartArea;
              if (!a) return rgba(base, 0.15);
              const g = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
              g.addColorStop(0, rgba(base, isDark() ? 0.42 : 0.32));
              g.addColorStop(0.6, rgba(base, 0.08));
              g.addColorStop(1, rgba(base, 0));
              return g;
            };
          }
        } else if (type === 'bar') {
          const base = baseOf(ds);
          ds.borderWidth = 0;
          ds.borderRadius = 2;          // crisp blocks so the 3D faces meet cleanly
          ds.borderSkipped = false;
          ds.maxBarThickness = 46;
          ds.backgroundColor = (c) => {
            const el = c.element;
            const a = c.chart.chartArea;
            // Legend swatches and the first layout pass get a solid colour.
            if (!a || !el || !Number.isFinite(el.y) || !Number.isFinite(el.base) || el.y === el.base) return rgba(base, 1);
            const top = el.y;
            const bottom = el.base;
            const g = c.chart.ctx.createLinearGradient(0, Math.min(top, bottom), 0, Math.max(top, bottom));
            g.addColorStop(0, rgba(lighten(base, 0.32), 1));   // lit top edge
            g.addColorStop(0.22, rgba(lighten(base, 0.08), 1));
            g.addColorStop(1, rgba(darken(base, 0.12), 1));
            return g;
          };
          ds.hoverBackgroundColor = (c) => rgba(lighten(base, 0.15), 1);
        } else if (type === 'doughnut' || type === 'pie') {
          ds.borderColor = surface;
          ds.borderWidth = 2;
          ds.borderRadius = 6;
          ds.spacing = 2;
          ds.hoverOffset = 12;
          ds.backgroundColor = (c) => {
            const base = baseOf(ds, c.dataIndex);
            const el = c.element;
            if (!el || !Number.isFinite(el.outerRadius) || el.outerRadius <= 0) return rgba(base, 1);
            const inner = Math.max(0, el.innerRadius || 0);
            const g = c.chart.ctx.createRadialGradient(el.x, el.y, inner, el.x, el.y, el.outerRadius);
            g.addColorStop(0, rgba(darken(base, 0.30), 1));    // shaded inner wall
            g.addColorStop(0.45, rgba(base, 1));
            g.addColorStop(0.82, rgba(lighten(base, 0.26), 1)); // lit outer rim
            g.addColorStop(1, rgba(lighten(base, 0.05), 1));
            return g;
          };
        }
      });
    },

    // Colour-matched drop shadow → the "lifted" look, plus real depth:
    // doughnuts are extruded into a thick ring and lines get a ribbon.
    beforeDatasetDraw(chart, args) {
      const ds = chart.data.datasets[args.index];
      const type = chart.config.type;
      const ctx = chart.ctx;
      const meta = args.meta;

      if ((type === 'doughnut' || type === 'pie') && meta?.data?.length) {
        const depth = Math.max(6, Math.min(14, (meta.data[0].outerRadius || 100) * 0.08));
        ctx.save();
        ctx.shadowColor = isDark() ? 'rgba(0,0,0,0.6)' : 'rgba(17,24,39,0.25)';
        ctx.shadowBlur = 24; ctx.shadowOffsetY = depth + 8;
        for (let d = depth; d >= 1; d--) {
          ctx.save();
          ctx.translate(0, d);
          meta.data.forEach((el, i) => {
            if (!el || !(el.outerRadius > 0) || el.hidden) return;
            const base = baseOf(ds, i);
            const o = el.options;
            const keep = [o.backgroundColor, o.borderColor];
            o.backgroundColor = rgba(darken(base, 0.28 + 0.18 * (d / depth)), 1);
            o.borderColor = rgba(darken(base, 0.45), 1);
            el.draw(ctx);
            [o.backgroundColor, o.borderColor] = keep;
          });
          ctx.restore();
          if (d === depth) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; }
        }
        ctx.restore();
      }

      if (type === 'line' && meta?.dataset) {
        const base = baseOf(ds);
        const line = meta.dataset;
        const o = line.options;
        const keep = [o.borderColor, o.borderWidth];
        ctx.save();
        ctx.translate(0, 5);
        o.borderColor = rgba(darken(base, 0.25), isDark() ? 0.5 : 0.28);
        o.borderWidth = 5;
        line.draw(ctx, chart.chartArea);
        ctx.restore();
        [o.borderColor, o.borderWidth] = keep;
      }

      ctx.save();
      const base = baseOf(ds);
      const dark = isDark();
      if (type === 'line') {
        ctx.shadowColor = rgba(base, dark ? 0.55 : 0.35);
        ctx.shadowBlur = 14; ctx.shadowOffsetY = 8;
      } else if (type === 'bar') {
        ctx.shadowColor = rgba(darken(base, 0.3), dark ? 0.5 : 0.28);
        ctx.shadowBlur = 12; ctx.shadowOffsetY = 6;
      } else {
        ctx.shadowColor = dark ? 'rgba(0,0,0,0.55)' : 'rgba(17,24,39,0.22)';
        ctx.shadowBlur = 22; ctx.shadowOffsetY = 10;
      }
    },
    afterDatasetDraw(chart, args) {
      chart.ctx.restore();
      if (chart.config.type !== 'bar') return;
      const ds = chart.data.datasets[args.index];
      const base = baseOf(ds);
      const ctx = chart.ctx;
      const stacked = !!chart.options.scales?.x?.stacked;
      const lastVisible = chart.data.datasets.reduce((m, d, i) => (chart.isDatasetVisible(i) ? i : m), 0);
      ctx.save();
      for (const el of args.meta.data) {
        const { x, y, base: b, width: w } = el.getProps(['x', 'y', 'base', 'width'], true);
        if (![x, y, b, w].every(Number.isFinite) || Math.abs(b - y) < 0.5) continue;
        const d = Math.max(2, Math.min(9, w * 0.45));
        const L = x - w / 2, R = x + w / 2, top = Math.min(y, b), bot = Math.max(y, b);
        // right side face — in shadow
        const side = ctx.createLinearGradient(R, 0, R + d, 0);
        side.addColorStop(0, rgba(darken(base, 0.32), 1));
        side.addColorStop(1, rgba(darken(base, 0.48), 1));
        ctx.fillStyle = side;
        ctx.beginPath(); ctx.moveTo(R, top); ctx.lineTo(R + d, top - d); ctx.lineTo(R + d, bot - d); ctx.lineTo(R, bot); ctx.closePath(); ctx.fill();
        // top face — catching the light (only where nothing is stacked on it)
        if (!stacked || args.index === lastVisible) {
          ctx.fillStyle = rgba(lighten(base, 0.42), 1);
          ctx.beginPath(); ctx.moveTo(L, top); ctx.lineTo(L + d, top - d); ctx.lineTo(R + d, top - d); ctx.lineTo(R, top); ctx.closePath(); ctx.fill();
        }
      }
      ctx.restore();
    },

    // Champagne crosshair that follows the cursor on line charts.
    afterDatasetsDraw(chart) {
      if (chart.config.type !== 'line') return;
      const active = chart.tooltip?.getActiveElements?.() || [];
      if (!active.length) return;
      const x = active[0].element.x;
      const { top, bottom } = chart.chartArea;
      const ctx = chart.ctx;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(200,174,128,0.7)';
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
      ctx.restore();
    },
  };

  // Quiet axes: no vertical grid, dashed horizontal grid, no axis border.
  const quietScales = {
    id: 'tsmQuietScales',
    beforeInit(chart) {
      const scales = chart.config.options.scales || {};
      for (const [id, s] of Object.entries(scales)) {
        // Chart.js v4: grid-line dashes live under border.dash.
        s.border = { display: false, ...(id === 'x' ? {} : { dash: [3, 5] }), ...(s.border || {}) };
        s.grid = { ...(s.grid || {}) };
        if (id === 'x') s.grid.display = false;
        s.ticks = { padding: 8, ...(s.ticks || {}) };
      }
    },
  };

  Chart.register(luxe, quietScales);
  applyTheme();

  const refresh = () => {
    applyTheme();
    window.update?.();   // each tool rebuilds its chart inside update()
  };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', refresh);
  document.addEventListener('tsm:themechange', refresh);
})();
