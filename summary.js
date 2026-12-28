/* Summary tab: every country's major indicators and household budget. */
(function () {
  'use strict';
  const { $, el, col, onCol, pct1, fmt, change, comparableConfidence, showTip, hideTip, swatchItem, load, countryIndex, budgetLatest, METRICS, PARTS } = window.WB;

  const S = { idx: null, latest: null, budget: null, measure: 'cpi', agg: false, sortKey: 'cpi', sortDir: -1, q: '', bsort: 'left' };
  const TABLE_METRICS = ['cpi', 'groceries', 'shelter', 'unemp', 'policy', 'house_prices', 'confidence'];
  const BUDGET_COLS = [['housing', 'Housing'], ['food', 'Food'], ['transport', 'Transport'], ['health', 'Health'], ['left', 'Left over']];
  const profile = (code) => `trend.html#${encodeURIComponent(code)}`;
  // Links from the old one-page layout
  if (location.hash === '#long') location.replace('trend.html#CAN');

  // ---------- measure list ----------
  function measures() {
    const list = [];
    METRICS.forEach((m) => {
      const n = Object.values(S.idx).filter((c) => c.recs && c.recs[m.id]).length;
      if (n >= 5) list.push({ key: 'm:' + m.id, group: 'Monthly readings', label: `${m.name} (${n} countries)`, metric: m });
    });
    if (S.budget) {
      const n = Object.values(S.idx).filter((c) => c.budget && !c.aggregate).length;
      BUDGET_COLS.concat([['saved', 'Saved']]).forEach(([k, l]) => list.push({ key: 'b:' + k, group: 'Household budget, share of disposable income', label: `${l} (${n} countries)`, part: k }));
    }
    return list;
  }

  function fillMeasures() {
    const sel = $('#r-measure');
    const groups = {};
    measures().forEach((m) => { (groups[m.group] ||= []).push(m); });
    sel.replaceChildren(...Object.entries(groups).map(([g, ms]) => { const og = document.createElement('optgroup'); og.label = g; ms.forEach((m) => og.append(new Option(m.label, m.key))); return og; }));
    const want = decodeURIComponent(location.hash.slice(1));
    if (want && [...sel.options].some((o) => o.value === want)) S.measure = want;
    else if (![...sel.options].some((o) => o.value === S.measure)) S.measure = sel.options[0].value;
    sel.value = S.measure;
  }

  // ---------- ranking ----------
  function rankRows() {
    const [kind, k] = S.measure.split(':');
    const rows = [];
    Object.values(S.idx).forEach((c) => {
      if (c.aggregate && !S.agg) return;
      if (kind === 'm') {
        const r = c.recs && c.recs[k];
        if (!r) return;
        if (k === 'confidence' && !comparableConfidence(r)) return;
        rows.push({ code: c.code, name: c.name, value: r.value, label: fmt(r), sub: (r.mode === 'stale' ? 'last known · ' : '') + r.period, rec: r });
      } else {
        const b = budgetLatest(c);
        if (!b) return;
        rows.push({ code: c.code, name: c.name, value: b[k], label: pct1(b[k]), sub: String(b.year), b });
      }
    });
    return rows.sort((a, b) => b.value - a.value);
  }

  function renderRank() {
    const [kind, k] = S.measure.split(':');
    const m = kind === 'm' ? METRICS.find((x) => x.id === k) : null;
    const rows = rankRows();
    const desc = $('#r-desc');
    if (m) {
      const sample = rows[0] && rows[0].rec;
      desc.textContent = `${sample ? sample.label : m.name}. Highest first. ${m.better === 'down' ? 'Lower is better for households.' : 'Higher is better for households.'}${k === 'confidence' ? ' OECD scale only: 100 is each country’s long-run average.' : ''}`;
    } else {
      const names = { housing: 'Housing', food: 'Food', transport: 'Transport', health: 'Health', left: 'What is left after housing, food, transport and health', saved: 'What households save' };
      desc.textContent = `${names[k]}, as a share of household disposable income, in each country’s latest year. Highest first.`;
    }
    const box = $('#r-bars');
    box.replaceChildren();
    if (!rows.length) { box.textContent = 'No countries report this measure yet.'; return; }
    const W = Math.max(300, box.clientWidth);
    const narrow = W < 560;
    const labW = narrow ? 112 : 150, valW = narrow ? 64 : 128, rowH = 20, gap = 6, top = 22;
    const H = top + rows.length * (rowH + gap);
    const lo = Math.min(0, d3.min(rows, (r) => r.value)), hi = Math.max(0, d3.max(rows, (r) => r.value));
    const x = d3.scaleLinear().domain([lo, hi]).nice().range([labW, W - valW]);
    const svg = d3.select(box).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', `Countries ranked by ${desc.textContent}`);
    const unit = kind === 'b' || (m && m.unit === '%') ? '%' : '';
    svg.append('g').attr('transform', `translate(0,${top - 4})`).call(d3.axisTop(x).ticks(narrow ? 4 : 8).tickFormat((d) => d + unit).tickSize(-(H - top + 4)))
      .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('.tick line').attr('stroke', 'var(--line)'));
    if (lo < 0) svg.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', top - 4).attr('y2', H).attr('stroke', 'var(--muted)');
    rows.forEach((r, i) => {
      const y = top + i * (rowH + gap);
      const g = svg.append('g').style('cursor', 'pointer');
      const isCan = r.code === 'CAN';
      g.append('text').attr('x', 0).attr('y', y + rowH / 2 + 4).text(r.name).style('font-weight', isCan ? 700 : 400).style('fill', 'var(--ink)');
      const x0 = x(Math.min(0, r.value)), x1 = x(Math.max(0, r.value));
      g.append('rect').attr('x', x0).attr('y', y).attr('width', Math.max(1, x1 - x0)).attr('height', rowH).attr('rx', 3).attr('fill', col(0)).attr('opacity', isCan ? 1 : 0.85);
      // the value always sits right of the bar (right of zero for negative values), clear of the names
      const vt = g.append('text').attr('x', x1 + 4).attr('text-anchor', 'start').attr('y', y + rowH / 2 + 4).text(r.label).style('fill', 'var(--ink)').style('font-variant-numeric', 'tabular-nums');
      if (!narrow) vt.append('tspan').text(' · ' + r.sub).style('fill', 'var(--muted)').style('font-size', '11px');
      g.append('rect').attr('x', 0).attr('y', y - gap / 2).attr('width', W).attr('height', rowH + gap).attr('fill', 'transparent')
        .on('pointermove', (ev) => {
          const nodes = [el('b', null, r.name), el('div', null, `${r.label} · ${r.sub}`)];
          if (r.rec) { const ch = change(r.rec); if (ch) nodes.push(el('div', 'small', `${ch.v > 0 ? '+' : ''}${ch.v} pts vs ${ch.against} (${ch.verdict})`)); nodes.push(el('div', 'small', r.rec.source)); }
          if (r.b) PARTS.forEach(([l, kk]) => nodes.push(el('div', 'small', `${l}: ${pct1(r.b[kk])}`)));
          nodes.push(el('div', 'small', 'Tap to see its trends over time'));
          showTip(ev, nodes);
        })
        .on('pointerleave', hideTip)
        .on('click', () => { location.href = profile(r.code); });
    });
  }

  // ---------- table ----------
  function renderTable() {
    const tbl = $('#t-grid');
    tbl.replaceChildren();
    const cols = TABLE_METRICS.map((id) => ({ key: 'm:' + id, label: METRICS.find((m) => m.id === id).short }))
      .concat(S.budget ? BUDGET_COLS.map(([k, l]) => ({ key: 'b:' + k, label: l })) : []);
    const thead = el('thead');
    const g1 = el('tr');
    g1.append(el('th', 'grp', ''));
    const gm = el('th', 'grp', 'Latest monthly readings'); gm.colSpan = TABLE_METRICS.length; g1.append(gm);
    const yc = {}; Object.values(S.idx).forEach((c) => { const bl = budgetLatest(c); if (bl) yc[bl.year] = (yc[bl.year] || 0) + 1; });
    const usualYear = +(Object.entries(yc).sort((a, b) => b[1] - a[1])[0] || [0])[0];
    if (S.budget) { const gb = el('th', 'grp start', `Household budget, % of disposable income (${usualYear})`); gb.colSpan = BUDGET_COLS.length; g1.append(gb); }
    const htr = el('tr');
    const head = (key, label, cls) => {
      const th = el('th', cls || null, label);
      th.tabIndex = 0;
      if (S.sortKey === key) { th.setAttribute('aria-sort', S.sortDir < 0 ? 'descending' : 'ascending'); th.textContent = label + (S.sortDir < 0 ? ' ▼' : ' ▲'); }
      const go = () => { if (S.sortKey === key) S.sortDir *= -1; else { S.sortKey = key; S.sortDir = key === 'name' ? 1 : -1; } renderTable(); };
      th.addEventListener('click', go);
      th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      return th;
    };
    // the period most countries report for each monthly column goes in its heading;
    // a cell shows its own period only when it differs
    const usual = {};
    TABLE_METRICS.forEach((id) => {
      const n = {}; Object.values(S.idx).forEach((c) => { const r = c.recs && c.recs[id]; if (r) n[r.period] = (n[r.period] || 0) + 1; });
      usual[id] = Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    });
    htr.append(head('name', 'Country'));
    cols.forEach((c) => {
      const th = head(c.key, c.label, c.key === 'b:housing' ? 'start' : null);
      const id = c.key.slice(2);
      if (c.key.startsWith('m:') && usual[id]) th.append(el('span', 'per', usual[id]));
      htr.append(th);
    });
    thead.append(g1, htr);

    const val = (c, key) => {
      const [kind, k] = key.split(':');
      if (kind === 'm') { const r = c.recs && c.recs[k]; return r ? r.value : null; }
      const b = budgetLatest(c); return b ? b[k] : null;
    };
    const q = S.q.trim().toLowerCase();
    const list = Object.values(S.idx).filter((c) => !q || c.name.toLowerCase().includes(q));
    list.sort((a, b) => {
      if (S.sortKey === 'name') return S.sortDir * a.name.localeCompare(b.name);
      const va = val(a, S.sortKey), vb = val(b, S.sortKey);
      if (va == null && vb == null) return a.name.localeCompare(b.name);
      if (va == null) return 1; if (vb == null) return -1;
      return S.sortDir * (va - vb);
    });
    const tbody = el('tbody');
    list.forEach((c) => {
      const tr = el('tr');
      if (c.code === 'CAN') tr.className = 'picked';
      const nm = el('td'); const a = el('a', 'linky', c.name); a.href = profile(c.code); a.title = 'See this country’s trends'; nm.append(a); tr.append(nm);
      TABLE_METRICS.forEach((id) => {
        const r = c.recs && c.recs[id];
        const td = el('td');
        if (!r) { td.append(el('span', 'flat', '—')); tr.append(td); return; }
        const ch = change(r);
        td.append(el('span', ch && ch.verdict === 'worse' ? 'bad' : ch && ch.verdict === 'better' ? 'good' : '', fmt(r)));
        const odd = r.period !== usual[id];
        if (r.mode === 'stale') td.firstChild.textContent += '†';
        if (odd) td.append(el('span', 'per', r.period));
        td.title = `${r.label} · ${r.period}${ch ? ` · ${ch.v > 0 ? '+' : ''}${ch.v} pts vs ${ch.against} (${ch.verdict})` : ''} · ${r.source}`;
        tr.append(td);
      });
      if (S.budget) {
        const b = budgetLatest(c);
        BUDGET_COLS.forEach(([k], i) => {
          const td = el('td', i === 0 ? 'start' : null, b ? pct1(b[k]) : '—');
          if (!b) td.className = (td.className + ' flat').trim();
          else if (b.year !== usualYear) td.append(el('span', 'per', String(b.year)));
          tr.append(td);
        });
      }
      tbody.append(tr);
    });
    tbl.append(thead, tbody);
  }

  // ---------- budget bars ----------
  function renderBudget() {
    const legend = $('#b-legend');
    legend.replaceChildren(...PARTS.map(([l], i) => swatchItem(l, col(i))));
    const box = $('#b-bars');
    box.replaceChildren();
    if (!S.budget) { box.textContent = 'The budget comparison hasn’t loaded.'; return; }
    const rows = Object.values(S.idx).filter((c) => c.budget && (S.agg || !c.aggregate)).map((c) => ({ code: c.code, name: c.name, ...budgetLatest(c) }));
    const s = S.bsort;
    rows.sort((a, b) => (s === 'name' ? a.name.localeCompare(b.name) : b[s] - a[s]));
    const W = Math.max(300, box.clientWidth);
    const narrow = W < 560;
    const labW = narrow ? 118 : 170, rowH = 24, gap = 6, top = 22;
    const H = top + rows.length * (rowH + gap);
    const maxSum = d3.max(rows, (r) => PARTS.reduce((a, [, k]) => a + Math.max(0, r[k]), 0));
    const x = d3.scaleLinear().domain([0, Math.max(100, maxSum)]).range([labW, W - 8]);
    const svg = d3.select(box).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Share of household disposable income by use, latest year, for each country');
    svg.append('g').attr('transform', `translate(0,${top - 4})`).call(d3.axisTop(x).tickValues([0, 25, 50, 75, 100]).tickFormat((d) => d + '%').tickSize(-(H - top + 4)))
      .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('.tick line').attr('stroke', 'var(--line)'));
    rows.forEach((r, i) => {
      const y = top + i * (rowH + gap);
      const g = svg.append('g').style('cursor', 'pointer');
      g.append('text').attr('x', 0).attr('y', y + rowH / 2 + 4).text(r.name + ' ').style('font-weight', r.code === 'CAN' ? 700 : 400).style('fill', 'var(--ink)')
        .append('tspan').text(r.year).style('fill', 'var(--muted)').style('font-size', '11px');
      let acc = 0;
      PARTS.forEach(([, k], j) => {
        const v = Math.max(0, r[k]);
        const x0 = x(acc), x1 = x(acc + v); acc += v;
        const w = Math.max(0, x1 - x0 - 2);
        g.append('rect').attr('x', x0).attr('y', y).attr('width', w).attr('height', rowH).attr('rx', 2).attr('fill', col(j));
        if (w > 30) g.append('text').attr('class', 'in').attr('x', x0 + 5).attr('y', y + rowH / 2 + 4).text(Math.round(r[k])).style('fill', onCol(j)).style('pointer-events', 'none');
      });
      if (r.saved < 0) g.append('text').attr('x', x(acc) + 4).attr('y', y + rowH / 2 + 4).text('negative saving').style('fill', 'var(--muted)').style('font-size', '11px');
      g.append('rect').attr('x', 0).attr('y', y - gap / 2).attr('width', W).attr('height', rowH + gap).attr('fill', 'transparent')
        .on('pointermove', (ev) => {
          const nodes = [el('b', null, `${r.name} · ${r.year}`)];
          PARTS.forEach(([l, k], j) => { const d = el('div'); const sw = el('span', 'swatch-sq'); sw.style.background = col(j); d.append(sw, `${l}: ${pct1(r[k])}`); nodes.push(d); });
          nodes.push(el('div', 'small', `Left after the four essentials: ${pct1(r.left)}`), el('div', 'small', 'Tap to see its trends over time'));
          showTip(ev, nodes);
        })
        .on('pointerleave', hideTip)
        .on('click', () => { location.href = profile(r.code); });
    });
  }

  // ---------- wiring ----------
  function renderAll() { renderRank(); renderTable(); renderBudget(); }
  $('#r-measure').addEventListener('change', (e) => { S.measure = e.target.value; history.replaceState(null, '', '#' + S.measure); renderRank(); });
  $('#r-agg').addEventListener('change', (e) => { S.agg = e.target.checked; renderRank(); renderBudget(); });
  $('#t-search').addEventListener('input', (e) => { S.q = e.target.value; renderTable(); });
  $('#b-sort').addEventListener('change', (e) => { S.bsort = e.target.value; renderBudget(); });
  let lastW = window.innerWidth;
  window.addEventListener('resize', () => { if (Math.abs(window.innerWidth - lastW) < 30 || !S.idx) return; lastW = window.innerWidth; renderRank(); renderBudget(); });

  function renderStatus(st) {
    const box = $('#status');
    if (!box || !st || !st.problems || !st.problems.length) return;
    const div = el('div', 'problems');
    div.append(el('b', null, 'Feeds that need attention'), el('p', 'small', 'Figures from these feeds show their last known value, marked “last known”, until the publisher answers again.'));
    const ul = el('ul', 'plain');
    st.problems.forEach((p) => ul.append(el('li', null, p.indicator.replace('All countries/', 'Other countries: ') + ' (the publisher refused the request)')));
    div.append(ul); box.replaceChildren(div);
  }
  if (location.hash === '#about') requestAnimationFrame(() => document.getElementById('sources').scrollIntoView());
  load('data/status.json').then(renderStatus).catch(() => {});

  Promise.all([load('data/latest.json'), load('data/budget_world.json').catch(() => null)]).then(([latest, budget]) => {
    S.latest = latest; S.budget = budget;
    S.idx = countryIndex(latest, budget);
    const n = Object.values(S.idx).filter((c) => !c.aggregate).length;
    const when = new Date(latest.generated).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
    $('#updated').textContent = `${n} countries · figures checked ${when}`;
    fillMeasures();
    renderAll();
  }).catch((e) => { console.error(e); $('#updated').textContent = 'The figures haven’t loaded. Check your connection and reopen the page.'; });
})();
