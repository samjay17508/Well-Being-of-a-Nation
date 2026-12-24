/* Well-Being of a Nation — app logic. Plain JS + d3 v7, no build step. */
(function () {
  'use strict';

  // ---------- configuration ----------
  const ORDER = ['cpi', 'groceries', 'shelter', 'unemp', 'wages', 'policy', 'mortgage', 'home_price', 'house_prices', 'rent', 'confidence'];
  const NAMES = {
    cpi: 'Headline inflation', groceries: 'Food inflation', shelter: 'Shelter and rent inflation', house_prices: 'House price growth',
    unemp: 'Unemployment rate', wages: 'Wage growth',
    policy: 'Central bank rate', mortgage: 'Mortgage rate', home_price: 'Home price', rent: 'Rent',
    confidence: 'Consumer confidence',
  };
  const PILLARS = ['Cost of living', 'Jobs and pay', 'Housing and rates', 'Mood'];
  // Mortgage conventions by country. A new country without an entry uses DEFAULT.
  const MORTGAGE = {
    Canada: { down: 20, years: 25, perYear: 2, currency: 'CAD' },
    USA: { down: 20, years: 30, perYear: 12, currency: 'USD' },
  };
  const DEFAULT_MORTGAGE = { down: 20, years: 25, perYear: 12, currency: '' };
  const ERAS = [[1990, 1996], [1997, 2007], [2008, 2015], [2016, 2019], [2020, 2023], [2024, 2025]];

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const money = d3.format('$,.0f');
  const trim = (v) => String(Math.round(v * 100) / 100);
  const signed = (v, unit) => (v > 0 ? '+' : v < 0 ? '−' : '±') + trim(Math.abs(v)) + unit;

  const state = { latest: null, annual: null, status: null, selected: new Set(), metric: 'real_income' };

  // ---------- data ----------
  async function load(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(url + ': ' + r.status);
    return r.json();
  }

  function fmtValue(r) {
    if (r.display) return r.display;
    if (r.unit === '%') return trim(r.value) + '%';
    if (r.unit === '$') return money(r.value);
    return trim(r.value);
  }

  function change(r) {
    let v = null, unit = '', against = '';
    if (r.prior_value != null) { v = Math.round((r.value - r.prior_value) * 100) / 100; unit = r.unit === '$' ? '' : ' pts'; against = 'vs ' + r.prior_period; if (r.unit === '$') { v = Math.round(r.value - r.prior_value); } }
    else if (r.yoy_pct != null) { v = r.yoy_pct; unit = '% y/y'; against = 'vs a year earlier'; }
    if (v == null) return null;
    let verdict = 'unchanged';
    if (v !== 0) verdict = (r.better === 'up') === (v > 0) ? 'better' : 'worse';
    return { v, unit, against, verdict };
  }

  function countries() { return Object.keys(state.latest.countries); }
  function shown() { return countries().filter((c) => state.selected.has(c)); }

  // ---------- pulse ----------
  function saveSelection() { try { localStorage.setItem('wb-countries', JSON.stringify([...state.selected])); } catch (e) {} }
  function addCountry(c) { state.selected.add(c); saveSelection(); renderPulse(); }
  function renderChips() {
    const box = $('#country-chips');
    box.replaceChildren();
    shown().forEach((c) => {
      const b = el('button', 'chip', c);
      b.setAttribute('aria-pressed', 'true');
      b.setAttribute('aria-label', `Remove ${c}`);
      b.title = 'Remove from the pulse';
      if (state.selected.size > 1) b.append(el('span', 'x', '×'));
      b.addEventListener('click', () => {
        if (state.selected.size > 1) { state.selected.delete(c); saveSelection(); renderPulse(); }
      });
      box.append(b);
    });
    const add = $('#add-country');
    const rest = countries().filter((c) => !state.selected.has(c)).sort((a, b) => a.localeCompare(b));
    add.replaceChildren(new Option(`Add a country (${rest.length} more)`, ''), ...rest.map((c) => new Option(c, c)));
    add.hidden = !rest.length;
    add.onchange = () => { if (add.value) addCountry(add.value); };
  }

  function realPay(c) {
    const d = state.latest.countries[c];
    if (!d.wages || !d.cpi) return null;
    return { gap: Math.round((d.wages.value - d.cpi.value) * 10) / 10, wages: d.wages, cpi: d.cpi };
  }

  function payment(c) {
    const d = state.latest.countries[c];
    if (!d.home_price || !d.mortgage) return null;
    const a = MORTGAGE[c] || DEFAULT_MORTGAGE;
    const loan = d.home_price.value * (1 - a.down / 100);
    const i = Math.pow(1 + d.mortgage.value / 100 / a.perYear, a.perYear / 12) - 1;
    const n = a.years * 12;
    return { pay: Math.round(loan * i / (1 - Math.pow(1 + i, -n))), loan: Math.round(loan), a, price: d.home_price, rate: d.mortgage };
  }

  function renderSummary() {
    const box = $('#summary');
    box.replaceChildren();
    shown().forEach((c) => {
      const rp = realPay(c);
      if (!rp) return;
      const p = el('p');
      p.append(el('b', null, c + ': '), `wages up ${trim(rp.wages.value)}% against prices up ${trim(rp.cpi.value)}%, so real pay is `);
      p.append(el('span', rp.gap < 0 ? 'bad' : rp.gap > 0 ? 'good' : 'flat', rp.gap < 0 ? 'falling' : rp.gap > 0 ? 'rising' : 'flat'), '.');
      box.append(p);
    });
  }

  function renderRealPay() {
    const box = $('#realpay');
    box.replaceChildren();
    shown().forEach((c) => {
      const rp = realPay(c);
      if (!rp) return;
      const card = el('div', 'card');
      card.append(el('div', 'label', c));
      card.append(el('div', 'big ' + (rp.gap < 0 ? 'bad' : rp.gap > 0 ? 'good' : 'flat'), signed(rp.gap, ' pts')));
      card.append(el('div', 'small', `${rp.gap < 0 ? 'Falling' : rp.gap > 0 ? 'Rising' : 'Flat'} · wages +${trim(rp.wages.value)}% (${rp.wages.period}) vs inflation ${trim(rp.cpi.value)}% (${rp.cpi.period})`));
      box.append(card);
    });
  }

  function renderPayment() {
    const box = $('#payment');
    box.replaceChildren();
    shown().forEach((c) => {
      const p = payment(c);
      if (!p) return;
      const card = el('div', 'card');
      card.append(el('div', 'label', c + (p.a.currency ? ' · ' + p.a.currency : '')));
      card.append(el('div', 'big', money(p.pay) + '/mo'));
      card.append(el('div', 'small', `${money(p.loan)} loan on a ${money(p.price.value)} home (${p.price.period}) at ${trim(p.rate.value)}% (${p.rate.period}), ${p.a.years} years`));
      box.append(card);
    });
  }

  function sparkline(history, colorVar) {
    const W = 96, H = 32;
    const svg = d3.create('svg').attr('class', 'spark').attr('viewBox', `0 0 ${W} ${H}`).attr('aria-hidden', 'true');
    if (!history || history.length < 2) return svg.node();
    const x = d3.scaleLinear().domain([0, history.length - 1]).range([2, W - 4]);
    const ext = d3.extent(history, (d) => d.value);
    if (ext[0] === ext[1]) { ext[0] -= 1; ext[1] += 1; }
    const y = d3.scaleLinear().domain(ext).range([H - 3, 3]);
    svg.append('path').attr('d', d3.line().x((d, i) => x(i)).y((d) => y(d.value))(history))
      .attr('fill', 'none').attr('stroke', colorVar).attr('stroke-width', 1.8).attr('stroke-linejoin', 'round');
    const last = history[history.length - 1];
    svg.append('circle').attr('cx', x(history.length - 1)).attr('cy', y(last.value)).attr('r', 2.6).attr('fill', colorVar);
    return svg.node();
  }

  function renderIndicators() {
    const box = $('#indicators');
    box.replaceChildren();
    const cs = shown();
    PILLARS.forEach((pillar) => {
      const ids = ORDER.filter((id) => cs.some((c) => state.latest.countries[c][id]?.pillar === pillar));
      if (!ids.length) return;
      const sec = el('section', 'pillar');
      sec.append(el('h2', null, pillar));
      ids.forEach((id) => {
        const card = el('article', 'ind');
        card.id = 'ind-' + id;
        card.append(el('h3', null, NAMES[id] || id));
        const rows = el('div', 'rows');
        cs.forEach((c) => {
          const r = state.latest.countries[c][id];
          const row = el('div', 'row');
          row.append(el('div', 'country', c));
          if (!r) { row.append(el('div', 'val flat', '—')); row.append(el('div', 'meta', 'Not tracked yet')); rows.append(row); return; }
          row.append(el('div', 'val', fmtValue(r)));
          const ch = change(r);
          const color = ch && ch.verdict === 'worse' ? 'var(--bad)' : ch && ch.verdict === 'better' ? 'var(--good)' : 'var(--muted)';
          row.append(sparkline(r.history, color));
          if (ch) {
            const line = el('div', 'chg');
            const s = el('span', ch.verdict === 'better' ? 'good' : ch.verdict === 'worse' ? 'bad' : 'flat',
              (ch.v > 0 ? '▲ ' : ch.v < 0 ? '▼ ' : '■ ') + (r.unit === '$' && ch.unit === '' ? (ch.v >= 0 ? '+' : '−') + money(Math.abs(ch.v)) : signed(ch.v, ch.unit)) + ' · ' + ch.verdict);
            line.append(s, ' ' + ch.against);
            row.append(line);
          }
          const meta = el('div', 'meta');
          const mode = r.mode === 'auto' ? ['auto', 'Auto'] : r.mode === 'stale' ? ['stale', 'Last known'] : ['manual', 'By hand'];
          const badge = el('span', 'badge ' + mode[0], mode[1]);
          meta.append(badge, ' ' + r.period + ' · ');
          if (r.source_url) { const a = el('a', null, r.source); a.href = r.source_url; a.target = '_blank'; a.rel = 'noopener'; meta.append(a); } else meta.append(r.source);
          const detail = r.label && r.label.match(/\(([^)]*)\)/);
          if (detail && !/^12-month$/.test(detail[1])) meta.append(' · ' + detail[1].replace(/^12-month, /, ''));
          if (id === 'mortgage' || id === 'home_price' || id === 'rent') meta.append(' · ' + r.label.replace(/\s*\(.*\)$/, ''));
          row.append(meta);
          rows.append(row);
        });
        card.append(rows);
        sec.append(card);
      });
      box.append(sec);
    });
  }

  function renderPulse() {
    renderChips();
    renderSummary();
    renderRealPay();
    renderPayment();
    renderIndicators();
  }

  // ---------- long view ----------
  const DEFS = {
    real_income: { series: [['real_income', 'Real income (2002 $)']], fmt: (v) => money(v), zero: false, desc: 'Median household income divided by CPI (2002 = 100). It fell 17% in the early-1990s recession and hasn’t regained its 1990 level.' },
    home_income_ratio: { series: [['home_income_ratio', 'Home price ÷ income']], fmt: (v) => v.toFixed(1) + '×', zero: true, desc: 'Average home price (CREA) divided by median household income. Under 3 through the 1990s; peaked at 8 in 2022.' },
    years_to_save: { series: [['years_to_save', 'Years to save']], fmt: (v) => v.toFixed(1) + ' yrs', zero: true, desc: 'Years to save 20% of the average home price, setting aside 10% of after-tax income each year.' },
    shares: { series: [['mortgage_pct', 'New mortgage payment'], ['rent_pct', 'Average 1-bedroom rent']], fmt: (v) => v.toFixed(0) + '%', zero: true, desc: 'A new mortgage on the average home at the 5-year fixed rate, and the average 1-bedroom rent, each as a share of median take-home pay.' },
    disc: { series: [['disc_rent', 'Left after rent'], ['disc_mortgage', 'Left after a new mortgage']], fmt: (v) => money(v), zero: true, desc: 'Money left each month after housing, food, healthcare and transport, in nominal dollars.' },
    debt_gdp: { series: [['debt_gdp', 'Debt, % of GDP']], fmt: (v) => v.toFixed(0) + '%', zero: false, desc: 'Gross general government debt as a share of GDP (IMF, OECD).' },
    unemp: { series: [['unemp', 'Unemployment rate']], fmt: (v) => v.toFixed(1) + '%', zero: true, desc: 'Annual average unemployment rate (Statistics Canada).' },
    life_exp: { series: [['life_exp', 'Life expectancy']], fmt: (v) => v.toFixed(1) + ' yrs', zero: false, desc: 'Life expectancy at birth (WHO).' },
    happiness: { series: [['happiness', 'Happiness score']], fmt: (v) => v.toFixed(2), zero: false, desc: 'World Happiness Report score out of 10; the series starts in 2005.' },
  };
  const TILES = [
    ['real_income', 'Real median income (2002 $)', (v) => money(v), 'pct', true],
    ['home_income_ratio', 'Home price ÷ income', (v) => v.toFixed(1) + '×', 'pct', false],
    ['years_to_save', 'Years to save 20% down', (v) => v.toFixed(1) + ' yrs', 'pct', false],
    ['rent_pct', 'Rent share of take-home pay', (v) => v.toFixed(1) + '%', 'pts', false],
    ['debt_gdp', 'Government debt, % of GDP', (v) => v.toFixed(0) + '%', 'pts', false],
    ['life_exp', 'Life expectancy', (v) => v.toFixed(1) + ' yrs', 'yrs', true],
  ];

  function renderTiles() {
    const rows = state.annual.rows;
    const a = rows.find((r) => r.year === 1990), b = rows.find((r) => r.year === 2025);
    const box = $('#tiles');
    box.replaceChildren();
    TILES.forEach(([k, label, fmt, basis, upGood]) => {
      const ch = basis === 'pct' ? (b[k] / a[k] - 1) * 100 : b[k] - a[k];
      const card = el('div', 'card');
      card.append(el('div', 'label', label));
      card.append(el('div', 'big', fmt(b[k])));
      const s = el('div', 'small', 'from ' + fmt(a[k]) + ' in 1990 · ');
      s.append(el('span', (ch > 0) === upGood ? 'good' : 'bad', signed(Math.round(ch * 10) / 10, basis === 'pct' ? '%' : basis === 'pts' ? ' pts' : ' yrs')));
      card.append(s);
      box.append(card);
    });
  }

  const tip = () => $('#tip');
  function renderChart() {
    const def = DEFS[state.metric];
    $('#lr-desc').textContent = def.desc;
    const colors = ['var(--red)', 'var(--blue)'];
    const leg = $('#lr-legend');
    leg.replaceChildren();
    if (def.series.length > 1) def.series.forEach(([, label], i) => { const s = el('span'); const sw = el('span', 'swatch'); sw.style.background = colors[i]; s.append(sw, label); leg.append(s); });

    const box = $('#lr-chart');
    box.replaceChildren();
    const rows = state.annual.rows;
    const W = Math.max(280, box.clientWidth), H = W < 500 ? 300 : 360;
    const vals = rows.flatMap((r) => def.series.map(([f]) => r[f])).filter((v) => v != null);
    let lo = d3.min(vals), hi = d3.max(vals);
    if (def.zero) lo = Math.min(0, lo); else { const p = (hi - lo) * 0.08; lo -= p; hi += p; }
    const y = d3.scaleLinear().domain([lo, hi]).nice().range([H - 28, 10]);
    const svg = d3.select(box).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', def.series.map((s) => s[1]).join(' and ') + ', Canada, 1990 to 2025');
    const yAxis = svg.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(def.fmt));
    let ml = 0; yAxis.selectAll('text').each(function () { ml = Math.max(ml, this.getComputedTextLength()); });
    ml = Math.ceil(ml) + 12;
    const mr = 10;
    const x = d3.scaleLinear().domain([1990, 2025]).range([ml, W - mr]);
    yAxis.attr('transform', `translate(${ml},0)`);
    yAxis.selectAll('.tick line').attr('x2', W - ml - mr);
    yAxis.select('.domain').remove();
    const bands = svg.insert('g', ':first-child');
    ERAS.forEach(([a, b], i) => { if (i % 2) bands.append('rect').attr('x', x(Math.max(1990, a - 0.5))).attr('width', x(Math.min(2025, b + 0.5)) - x(Math.max(1990, a - 0.5))).attr('y', 10).attr('height', H - 38).attr('fill', 'var(--band)'); });
    svg.append('g').attr('transform', `translate(0,${H - 28})`)
      .call(d3.axisBottom(x).tickValues(d3.range(1990, 2026, W < 520 ? 10 : 5)).tickFormat(d3.format('d')).tickSizeOuter(0));
    def.series.forEach(([f], i) => {
      svg.append('path').datum(rows).attr('fill', 'none').attr('stroke', colors[i]).attr('stroke-width', 2.5).attr('stroke-linejoin', 'round')
        .attr('d', d3.line().defined((r) => r[f] != null).x((r) => x(r.year)).y((r) => y(r[f])));
      const last = rows.filter((r) => r[f] != null).slice(-1)[0];
      if (last) svg.append('circle').attr('cx', x(last.year)).attr('cy', y(last[f])).attr('r', 4).attr('fill', colors[i]);
    });
    const guide = svg.append('line').attr('y1', 10).attr('y2', H - 28).attr('stroke', 'var(--muted)').attr('stroke-dasharray', '3 3').style('opacity', 0);
    const dots = def.series.map((s, i) => svg.append('circle').attr('r', 5).attr('fill', colors[i]).style('opacity', 0));
    const t = tip();
    function move(ev) {
      const [mx] = d3.pointer(ev, svg.node());
      const yr = Math.max(1990, Math.min(2025, Math.round(x.invert(mx))));
      const r = rows.find((q) => q.year === yr); if (!r) return;
      guide.attr('x1', x(yr)).attr('x2', x(yr)).style('opacity', 1);
      def.series.forEach(([f], i) => dots[i].attr('cx', x(yr)).attr('cy', r[f] != null ? y(r[f]) : -99).style('opacity', r[f] != null ? 1 : 0));
      t.replaceChildren(el('b', null, yr + (r.status === 'Partial year' ? ' (partial)' : '')));
      def.series.forEach(([f, label]) => t.append(el('div', null, label + ': ' + (r[f] == null ? 'n/a' : def.fmt(r[f])))));
      if (r.pm) t.append(el('div', 'small', 'PM: ' + r.pm));
      t.hidden = false;
      const rect = svg.node().getBoundingClientRect();
      const px = rect.left + x(yr), tw = t.offsetWidth;
      t.style.left = Math.max(8, Math.min(window.innerWidth - tw - 8, px + 14 + tw > window.innerWidth ? px - tw - 14 : px + 14)) + 'px';
      t.style.top = Math.max(8, rect.top + 8) + 'px';
    }
    function leave() { guide.style('opacity', 0); dots.forEach((d) => d.style('opacity', 0)); t.hidden = true; }
    svg.append('rect').attr('x', ml).attr('y', 0).attr('width', W - ml - mr).attr('height', H).attr('fill', 'transparent')
      .on('pointermove', move).on('pointerdown', move).on('pointerleave', leave);
  }

  // ---------- about ----------
  function renderStatus() {
    const box = $('#status');
    box.replaceChildren();
    const s = state.status;
    if (!s || !s.problems || !s.problems.length) return;
    const div = el('div', 'problems');
    div.append(el('b', null, 'Feeds that need attention'), el('p', 'small', 'These figures show their last known value until the feed is fixed.'));
    const ul = el('ul', 'plain');
    s.problems.forEach((p) => ul.append(el('li', null, p.indicator + ': ' + p.error)));
    div.append(ul);
    box.append(div);
  }

  // ---------- compare countries ----------
  const CMP = [['cpi', 'Inflation'], ['groceries', 'Food'], ['shelter', 'Rent / shelter'], ['unemp', 'Unemployment'], ['policy', 'Policy rate'], ['house_prices', 'House prices'], ['confidence', 'Confidence']];
  const cmpState = { key: 'cpi', dir: -1, q: '' };
  function renderCompare() {
    const tbl = $('#cmp-table');
    tbl.replaceChildren();
    const thead = el('thead'); const htr = el('tr');
    const head = (key, label) => {
      const th = el('th', null, label);
      th.tabIndex = 0;
      if (cmpState.key === key) { th.setAttribute('aria-sort', cmpState.dir < 0 ? 'descending' : 'ascending'); th.textContent = label + (cmpState.dir < 0 ? ' ▼' : ' ▲'); }
      const go = () => { if (cmpState.key === key) cmpState.dir *= -1; else { cmpState.key = key; cmpState.dir = key === 'name' ? 1 : -1; } renderCompare(); };
      th.addEventListener('click', go);
      th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      return th;
    };
    htr.append(head('name', 'Country'), ...CMP.map(([k, l]) => head(k, l)));
    thead.append(htr);
    const q = cmpState.q.trim().toLowerCase();
    let names = countries().filter((c) => !q || c.toLowerCase().includes(q));
    const val = (c, k) => { const r = state.latest.countries[c][k]; return r ? r.value : null; };
    names.sort((a, b) => {
      if (cmpState.key === 'name') return cmpState.dir * a.localeCompare(b);
      const va = val(a, cmpState.key), vb = val(b, cmpState.key);
      if (va == null && vb == null) return a.localeCompare(b);
      if (va == null) return 1; if (vb == null) return -1;
      return cmpState.dir * (va - vb);
    });
    const tbody = el('tbody');
    names.forEach((c) => {
      const tr = el('tr');
      if (state.selected.has(c)) tr.className = 'picked';
      const nm = el('td');
      const btn = el('button', 'linky', c);
      btn.title = state.selected.has(c) ? 'Shown on the Monthly pulse' : 'Add to the Monthly pulse';
      btn.addEventListener('click', () => { state.selected.add(c); saveSelection(); renderPulse(); renderCompare(); history.replaceState(null, '', '#pulse'); show('pulse'); window.scrollTo(0, 0); });
      nm.append(btn);
      tr.append(nm);
      CMP.forEach(([k]) => {
        const r = state.latest.countries[c][k];
        const td = el('td');
        if (!r) { td.append(el('span', 'flat', '—')); tr.append(td); return; }
        const ch = change(r);
        const v = el('span', ch && ch.verdict === 'worse' ? 'bad' : ch && ch.verdict === 'better' ? 'good' : '', fmtValue(r));
        td.append(v, el('span', 'per', (r.mode === 'stale' ? 'last known · ' : '') + r.period));
        td.title = `${r.label} · ${r.period}${ch ? ` · ${ch.v > 0 ? '+' : ''}${ch.v}${ch.unit} ${ch.against} (${ch.verdict})` : ''} · ${r.source}`;
        tr.append(td);
      });
      tbody.append(tr);
    });
    tbl.append(thead, tbody);
  }

  // ---------- navigation ----------
  function show(view) {
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.view === view));
    document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== 'view-' + view; });
    if (view === 'long' && state.annual) { renderTiles(); renderChart(); }
    if (view === 'compare' && state.latest) renderCompare();
    tip().hidden = true;
  }

  function init() {
    document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
      history.replaceState(null, '', '#' + b.dataset.view);
      show(b.dataset.view);
    }));
    $('#lr-metric').addEventListener('change', (e) => { state.metric = e.target.value; renderChart(); });
    $('#cmp-search').addEventListener('input', (e) => { cmpState.q = e.target.value; renderCompare(); });
    let w = window.innerWidth;
    window.addEventListener('resize', () => { if (Math.abs(window.innerWidth - w) > 30 && !$('#view-long').hidden) { w = window.innerWidth; renderChart(); } });
    window.addEventListener('scroll', () => { tip().hidden = true; }, { passive: true });

    Promise.all([load('data/latest.json'), load('data/annual.json'), load('data/status.json').catch(() => null)])
      .then(([latest, annual, status]) => {
        state.latest = latest; state.annual = annual; state.status = status;
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem('wb-countries') || 'null'); } catch (e) {}
        countries().forEach((c) => { if (saved ? saved.includes(c) : (c === 'Canada' || c === 'USA')) state.selected.add(c); });
        if (!state.selected.size) countries().slice(0, 2).forEach((c) => state.selected.add(c));
        const when = new Date(latest.generated);
        $('#updated').textContent = `${countries().length} countries · figures checked ` + when.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
        renderPulse();
        renderStatus();
        const v = (location.hash || '#pulse').slice(1);
        show(['pulse', 'compare', 'long', 'about'].includes(v) ? v : 'pulse');
      })
      .catch((e) => { $('#updated').textContent = 'Couldn’t load the figures. Check your connection and reopen the app.'; console.error(e); });

    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
  }

  init();
})();
