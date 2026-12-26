/* Shared helpers for the Compare and Country pages. Plain JS + d3 v7. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const col = (i) => `var(--s${i + 1})`;
  const onCol = (i) => `var(--on-s${i + 1})`;
  const pct1 = (v) => (v == null || isNaN(v) ? '—' : (Math.round(v * 10) / 10).toFixed(1) + '%');
  const trim = (v) => String(Math.round(v * 100) / 100);
  const money = d3.format('$,.0f');

  // Monthly measures shown on both pages, in screen order.
  const METRICS = [
    { id: 'cpi', name: 'Inflation', short: 'Inflation', unit: '%', better: 'down' },
    { id: 'groceries', name: 'Food inflation', short: 'Food', unit: '%', better: 'down' },
    { id: 'shelter', name: 'Rent and shelter inflation', short: 'Rent', unit: '%', better: 'down' },
    { id: 'unemp', name: 'Unemployment rate', short: 'Unemployment', unit: '%', better: 'down' },
    { id: 'wages', name: 'Wage growth', short: 'Wages', unit: '%', better: 'up' },
    { id: 'policy', name: 'Central bank rate', short: 'Policy rate', unit: '%', better: 'down' },
    { id: 'mortgage', name: 'Mortgage rate', short: 'Mortgage', unit: '%', better: 'down' },
    { id: 'house_prices', name: 'House price growth', short: 'House prices', unit: '%', better: 'down' },
    { id: 'home_price', name: 'Home price', short: 'Home price', unit: '$', better: 'down' },
    { id: 'rent', name: 'Average rent', short: 'Rent ($)', unit: '$', better: 'down' },
    { id: 'confidence', name: 'Consumer confidence', short: 'Confidence', unit: 'index', better: 'up' },
  ];
  // Budget shares (of household disposable income).
  const PARTS = [['Housing', 'housing'], ['Food', 'food'], ['Transport', 'transport'], ['Health', 'health'], ['Other spending', 'other'], ['Saved', 'saved']];

  function fmt(r) {
    if (!r) return '—';
    if (r.display) return r.display;
    if (r.unit === '%') return trim(r.value) + '%';
    if (r.unit === '$') return money(r.value);
    return trim(r.value);
  }
  function change(r) {
    if (!r || r.prior_value == null) return null;
    const v = Math.round((r.value - r.prior_value) * 100) / 100;
    let verdict = 'unchanged';
    if (v !== 0) verdict = (r.better === 'up') === (v > 0) ? 'better' : 'worse';
    return { v, verdict, against: r.prior_period };
  }
  // OECD consumer confidence (100 = long-run average) is comparable across
  // countries; Canada (Nanos) and the US (Michigan) use their own scales.
  const comparableConfidence = (r) => r && /OECD/.test(r.source || '');

  const tip = () => $('#tip');
  function showTip(ev, nodes) {
    const t = tip();
    t.replaceChildren(...nodes);
    t.hidden = false;
    const tw = t.offsetWidth, th = t.offsetHeight;
    let x = ev.clientX + 14, y = ev.clientY - th - 10;
    if (x + tw > window.innerWidth - 8) x = ev.clientX - tw - 14;
    if (y < 8) y = ev.clientY + 16;
    t.style.left = Math.max(8, x) + 'px';
    t.style.top = y + 'px';
  }
  const hideTip = () => { tip().hidden = true; };
  window.addEventListener('scroll', hideTip, { passive: true });

  function swatchItem(label, color, dashed) {
    const s = el('span');
    const sw = el('span', dashed ? 'swatch dashed' : 'swatch-sq');
    if (dashed) sw.style.borderColor = color; else sw.style.background = color;
    s.append(sw, label);
    return s;
  }

  const load = (u) => fetch(u, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });

  // One list of countries across the monthly and budget files, keyed by code.
  function countryIndex(latest, budget) {
    const byCode = {};
    const codes = (latest && latest.codes) || {};
    if (budget) for (const [code, c] of Object.entries(budget.countries)) byCode[code] = { code, name: c.name, aggregate: c.aggregate, budget: c };
    if (latest) for (const [name, recs] of Object.entries(latest.countries)) {
      const code = codes[name] || name;
      (byCode[code] ||= { code, name, aggregate: /^(EA20|EU27_2020)$/.test(code) }).recs = recs;
    }
    return byCode;
  }
  // The budget's latest year, with "left after the four essentials".
  function budgetLatest(c) {
    if (!c || !c.budget) return null;
    const y = Object.keys(c.budget.years).sort().pop();
    const v = c.budget.years[y];
    return { year: +y, ...v, left: Math.round((v.other + v.saved) * 10) / 10 };
  }
  function budgetRows(c) {
    if (!c || !c.budget) return [];
    return Object.entries(c.budget.years).map(([y, v]) => ({ year: +y, ...v, left: Math.round((v.other + v.saved) * 10) / 10 })).sort((a, b) => a.year - b.year);
  }

  // Left axis that sizes its own margin; returns the left margin.
  function leftAxis(svg, y, W, mr, fmtTick, ticks) {
    const ya = svg.append('g').call(d3.axisLeft(y).ticks(ticks || 4).tickFormat(fmtTick));
    let ml = 0; ya.selectAll('text').each(function () { ml = Math.max(ml, this.getComputedTextLength()); });
    ml = Math.ceil(ml) + 10;
    ya.attr('transform', `translate(${ml},0)`); ya.select('.domain').remove(); ya.selectAll('.tick line').attr('x2', W - ml - mr);
    return ml;
  }

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');

  window.WB = { $, el, col, onCol, pct1, trim, money, METRICS, PARTS, fmt, change, comparableConfidence, showTip, hideTip, swatchItem, load, countryIndex, budgetLatest, budgetRows, leftAxis };
})();
