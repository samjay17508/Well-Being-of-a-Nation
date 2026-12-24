/* Household budget page. Plain JS + d3 v7. */
(function () {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const money = d3.format('$,.0f');
  const pct1 = (v) => (Math.round(v * 10) / 10).toFixed(1) + '%';
  const col = (i) => `var(--s${i + 1})`;
  const onCol = (i) => `var(--on-s${i + 1})`;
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
  function legend(box, items) {
    box.replaceChildren(...items.map(([label], i) => { const s = el('span'); const sw = el('span', 'swatch-sq'); sw.style.background = col(i); s.append(sw, label); return s; }));
  }

  // ---------- 1. country comparison ----------
  const PARTS = [['Housing', 'housing'], ['Food', 'food'], ['Transport', 'transport'], ['Health', 'health'], ['Other spending', 'other'], ['Saved', 'saved']];
  const W = { data: null, sort: 'left', agg: false };

  function latestRows() {
    return Object.entries(W.data.countries)
      .filter(([, c]) => W.agg || !c.aggregate)
      .map(([code, c]) => {
        const y = Object.keys(c.years).sort().pop();
        const v = c.years[y];
        return { code, name: c.name, aggregate: c.aggregate, year: y, ...v, left: Math.round((v.other + v.saved) * 10) / 10 };
      });
  }

  function renderWorld() {
    legend($('#w-legend'), PARTS);
    const box = $('#w-bars');
    box.replaceChildren();
    let rows = latestRows();
    const s = W.sort;
    rows.sort((a, b) => (s === 'name' ? a.name.localeCompare(b.name) : s === 'left' || s === 'saved' ? b[s] - a[s] : b[s] - a[s]));
    const Wd = Math.max(300, box.clientWidth);
    const narrow = Wd < 560;
    const labW = narrow ? 118 : 170, rowH = 24, gap = 6, top = 22;
    const H = top + rows.length * (rowH + gap);
    // shares can sum past 100% (dissaving) or a part can be negative; draw the stack from 0 to the sum of positives
    const maxSum = d3.max(rows, (r) => PARTS.reduce((a, [, k]) => a + Math.max(0, r[k]), 0));
    const x = d3.scaleLinear().domain([0, Math.max(100, maxSum)]).range([labW, Wd - 8]);
    const svg = d3.select(box).append('svg').attr('width', Wd).attr('height', H).attr('role', 'img')
      .attr('aria-label', 'Share of household disposable income by use, latest year, for each country');
    svg.append('g').attr('transform', `translate(0,${top - 4})`).call(d3.axisTop(x).tickValues([0, 25, 50, 75, 100]).tickFormat((d) => d + '%').tickSize(-(H - top + 4)))
      .call((g) => g.select('.domain').remove()).call((g) => g.selectAll('.tick line').attr('stroke', 'var(--line)'));
    rows.forEach((r, i) => {
      const y = top + i * (rowH + gap);
      const g = svg.append('g');
      const isCan = r.code === 'CAN';
      g.append('text').attr('x', 0).attr('y', y + rowH / 2 + 4).text(r.name + ' ').style('font-weight', isCan ? 700 : 400).style('fill', 'var(--ink)')
        .append('tspan').text(r.year).style('fill', 'var(--muted)').style('font-size', '11px');
      let acc = 0;
      PARTS.forEach(([label, k], j) => {
        const v = Math.max(0, r[k]);
        const x0 = x(acc), x1 = x(acc + v); acc += v;
        const w = Math.max(0, x1 - x0 - 2);
        g.append('rect').attr('x', x0).attr('y', y).attr('width', w).attr('height', rowH).attr('rx', 2).attr('fill', col(j));
        if (w > 30) g.append('text').attr('class', 'in').attr('x', x0 + 5).attr('y', y + rowH / 2 + 4).text(Math.round(r[k])).style('fill', onCol(j)).style('pointer-events', 'none');
      });
      if (r.saved < 0) g.append('text').attr('x', x(acc) + 4).attr('y', y + rowH / 2 + 4).text('dissaving').style('fill', 'var(--muted)').style('font-size', '11px');
      g.append('rect').attr('x', 0).attr('y', y - gap / 2).attr('width', Wd).attr('height', rowH + gap).attr('fill', 'transparent')
        .on('pointermove', (ev) => {
          const nodes = [el('b', null, `${r.name} · ${r.year}`)];
          PARTS.forEach(([label, k], j) => { const d = el('div'); const sw = el('span', 'swatch-sq'); sw.style.background = col(j); d.append(sw, `${label}: ${pct1(r[k])}`); nodes.push(d); });
          nodes.push(el('div', 'small', `Left after the four essentials: ${pct1(r.left)}`));
          showTip(ev, nodes);
        })
        .on('pointerleave', hideTip)
        .on('click', () => { $('#t-country').value = r.code; T.code = r.code; renderTrend(); $('#trend').scrollIntoView({ behavior: 'smooth' }); });
    });
  }

  // ---------- 2. one country over time ----------
  const T = { code: 'CAN', cmp: '' };
  const TSERIES = [['Housing', 'housing'], ['Food', 'food'], ['Transport', 'transport'], ['Health', 'health'], ['Left after the four essentials', 'left']];

  function trendRows(code) {
    const c = W.data.countries[code];
    if (!c) return [];
    return Object.entries(c.years).map(([y, v]) => ({ year: +y, ...v, left: Math.round((v.other + v.saved) * 10) / 10 })).sort((a, b) => a.year - b.year);
  }

  function renderTrend() {
    const rows = trendRows(T.code);
    const cmp = T.cmp ? trendRows(T.cmp) : [];
    const name = W.data.countries[T.code]?.name || T.code;
    const cname = T.cmp ? W.data.countries[T.cmp]?.name : '';
    legend($('#t-legend'), TSERIES);
    const lede = $('#t-lede');
    lede.replaceChildren();
    if (rows.length) {
      const a = rows[0], b = rows[rows.length - 1];
      const p = el('p');
      p.append(`In ${b.year}, households in ${name} spent `, el('b', null, pct1(b.housing)), ' of their disposable income on housing, ', el('b', null, pct1(b.food)), ' on food, ', el('b', null, pct1(b.transport)), ' on transport and ', el('b', null, pct1(b.health)), ' on health, leaving ', el('b', null, pct1(b.left)), ` for everything else and saving, against ${pct1(a.left)} in ${a.year}.`);
      lede.append(p);
      if (cmp.length) {
        const cb = cmp[cmp.length - 1];
        const q = el('p', 'note');
        q.textContent = `${cname} (dashed lines), ${cb.year}: housing ${pct1(cb.housing)}, food ${pct1(cb.food)}, transport ${pct1(cb.transport)}, health ${pct1(cb.health)}, left ${pct1(cb.left)}.`;
        lede.append(q);
      }
    }
    const box = $('#t-chart');
    box.replaceChildren();
    if (!rows.length) { box.textContent = 'No figures for this country.'; return; }
    const Wd = Math.max(300, box.clientWidth), H = Wd < 520 ? 300 : 360, mb = 26, mt = 10, mr = 12;
    const all = rows.concat(cmp);
    const x = d3.scaleLinear().domain(d3.extent(all, (r) => r.year)).range([0, 1]);
    const y = d3.scaleLinear().domain([0, Math.max(10, d3.max(all, (r) => d3.max(TSERIES, ([, k]) => r[k])))]).nice().range([H - mb, mt]);
    const svg = d3.select(box).append('svg').attr('width', Wd).attr('height', H).attr('role', 'img').attr('aria-label', `Shares of household disposable income in ${name} over time`);
    const ya = svg.append('g').call(d3.axisLeft(y).ticks(5).tickFormat((d) => d + '%'));
    let ml = 0; ya.selectAll('text').each(function () { ml = Math.max(ml, this.getComputedTextLength()); });
    ml = Math.ceil(ml) + 12;
    x.range([ml, Wd - mr]);
    ya.attr('transform', `translate(${ml},0)`); ya.select('.domain').remove(); ya.selectAll('.tick line').attr('x2', Wd - ml - mr);
    svg.append('g').attr('transform', `translate(0,${H - mb})`).call(d3.axisBottom(x).ticks(Wd < 520 ? 4 : 8).tickFormat(d3.format('d')).tickSizeOuter(0));
    const line = (k) => d3.line().defined((r) => r[k] != null).x((r) => x(r.year)).y((r) => y(r[k]));
    TSERIES.forEach(([, k], i) => {
      svg.append('path').datum(rows).attr('d', line(k)).attr('fill', 'none').attr('stroke', col(i)).attr('stroke-width', 2.2).attr('stroke-linejoin', 'round');
      if (cmp.length) svg.append('path').datum(cmp).attr('d', line(k)).attr('fill', 'none').attr('stroke', col(i)).attr('stroke-width', 1.6).attr('stroke-dasharray', '5 4').attr('opacity', 0.85);
    });
    const guide = svg.append('line').attr('y1', mt).attr('y2', H - mb).attr('stroke', 'var(--muted)').attr('stroke-dasharray', '3 3').style('opacity', 0);
    svg.append('rect').attr('x', ml).attr('y', 0).attr('width', Wd - ml - mr).attr('height', H).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg.node());
        const yr = Math.round(x.invert(mx));
        const r = rows.find((q) => q.year === yr), c = cmp.find((q) => q.year === yr);
        if (!r && !c) return;
        guide.attr('x1', x(yr)).attr('x2', x(yr)).style('opacity', 1);
        const nodes = [el('b', null, String(yr))];
        TSERIES.forEach(([label, k], i) => {
          const d = el('div'); const sw = el('span', 'swatch-sq'); sw.style.background = col(i);
          d.append(sw, `${label}: ${r ? pct1(r[k]) : '—'}${c ? ` · ${cname} ${pct1(c[k])}` : ''}`); nodes.push(d);
        });
        showTip(ev, nodes);
      })
      .on('pointerleave', () => { guide.style('opacity', 0); hideTip(); });
  }

  // ---------- 3. Canada in detail ----------
  const C = { rows: null, mode: 'rent', year: null, base: null };
  const CITEMS = [['housing', 'Housing'], ['food', 'Food'], ['transport', 'Transport'], ['healthcare', 'Healthcare'], ['left', 'Left over']];
  const cField = (k) => (k === 'housing' ? (C.mode === 'rent' ? 'rent' : 'mortgage') : k === 'left' ? (C.mode === 'rent' ? 'left_after_rent' : 'left_after_mortgage') : k);
  const cName = (k, label) => (k === 'housing' ? (C.mode === 'rent' ? 'Rent' : 'Mortgage') : label);
  // Canada's colours follow the country chart: housing, food, transport, health, then left over in the "saved" slot
  const cColor = (i) => col([0, 1, 2, 3, 5][i]);
  const cOn = (i) => onCol([0, 1, 2, 3, 5][i]);
  const real = (r, k) => (r[cField(k)] / r.cpi) * 100;

  function cLegend(box) {
    box.replaceChildren(...CITEMS.map(([k, label], i) => { const s = el('span'); const sw = el('span', 'swatch-sq'); sw.style.background = cColor(i); s.append(sw, cName(k, label)); return s; }));
  }

  function renderCanada() {
    const rows = C.rows;
    const A = rows.find((r) => r.year === C.base), B = rows.find((r) => r.year === C.year);
    // lede
    const lede = $('#c-lede'); lede.replaceChildren();
    const p = el('p');
    p.append(`In ${B.year}, the median household took home `, el('b', null, money(B.net_monthly)), ' a month. After ', C.mode === 'rent' ? 'rent on a 1-bedroom' : 'a new mortgage on the average home', ` (${money(B[cField('housing')])}), food, healthcare and transport, `, el('b', null, money(B[cField('left')])), ' was left: ', el('b', null, pct1((B[cField('left')] / B.net_monthly) * 100)), ` of take-home pay, against ${pct1((A[cField('left')] / A.net_monthly) * 100)} in ${A.year}.`);
    const q = el('p');
    q.append('Adjusted for prices, that is ', el('b', null, money(real(B, 'left'))), ` a month in 2002 dollars, against ${money(real(A, 'left'))} in ${A.year}.`);
    lede.append(p, q);
    cLegend($('#c-legend'));
    // two bars
    const box = $('#c-bars'); box.replaceChildren();
    const Wd = Math.max(300, box.clientWidth), barH = 38, gap = 30, labW = 46;
    const H = 2 * (barH + gap);
    const svg = d3.select(box).append('svg').attr('width', Wd).attr('height', H).attr('role', 'img').attr('aria-label', `Share of take-home pay by expense in ${A.year} and ${B.year}`);
    const x = d3.scaleLinear().domain([0, 1]).range([labW, Wd - 4]);
    [A, B].forEach((r, row) => {
      const yy = row * (barH + gap);
      svg.append('text').attr('x', 0).attr('y', yy + barH / 2 + 4).text(r.year).style('fill', 'var(--ink)');
      let acc = 0;
      CITEMS.forEach(([k, label], i) => {
        const v = r[cField(k)] / r.net_monthly;
        const x0 = x(acc), x1 = x(acc + v); acc += v;
        const w = Math.max(0, x1 - x0 - 2);
        svg.append('rect').attr('x', x0).attr('y', yy).attr('width', w).attr('height', barH).attr('rx', 3).attr('fill', cColor(i))
          .on('pointermove', (ev) => showTip(ev, [el('b', null, `${r.year} · ${cName(k, label)}`), el('div', null, `${money(r[cField(k)])} a month · ${pct1(v * 100)} of take-home pay`)]))
          .on('pointerleave', hideTip);
        if (w > 44) svg.append('text').attr('class', 'in').attr('x', x0 + 6).attr('y', yy + barH / 2 + 4).style('fill', cOn(i)).style('pointer-events', 'none')
          .text(w > 110 ? `${money(r[cField(k)])} · ${Math.round(v * 100)}%` : `${Math.round(v * 100)}%`);
      });
      svg.append('text').attr('x', labW).attr('y', yy + barH + 17).text(`Take-home ${money(r.net_monthly)} a month`);
    });
    // table
    const tbl = $('#c-table'); tbl.replaceChildren();
    const thead = el('thead'); const htr = el('tr');
    ['Monthly', String(A.year), 'Share', String(B.year), 'Share', 'Change', 'Share change'].forEach((t) => htr.append(el('th', null, t)));
    thead.append(htr);
    const tbody = el('tbody');
    const sgn = (v, f) => (v > 0 ? '+' : v < 0 ? '−' : '±') + f(Math.abs(v));
    [['net_monthly', 'Take-home pay']].concat(CITEMS).forEach(([k, label], i) => {
      const f = k === 'net_monthly' ? k : cField(k);
      const tr = el('tr');
      const name = el('td');
      if (i > 0) { const sw = el('span', 'swatch-sq'); sw.style.background = cColor(i - 1); name.append(sw); }
      name.append(k === 'housing' ? (C.mode === 'rent' ? 'Rent (1-bedroom)' : 'Mortgage (new, average home)') : label);
      const sa = (A[f] / A.net_monthly) * 100, sb = (B[f] / B.net_monthly) * 100;
      tr.append(name, el('td', null, money(A[f])), el('td', null, k === 'net_monthly' ? '100%' : pct1(sa)), el('td', null, money(B[f])), el('td', null, k === 'net_monthly' ? '100%' : pct1(sb)),
        el('td', null, sgn(B[f] - A[f], money)), el('td', null, k === 'net_monthly' ? '' : sgn(sb - sa, (v) => v.toFixed(1) + ' pts')));
      if (k === 'left') tr.style.fontWeight = '600';
      tbody.append(tr);
    });
    tbl.append(thead, tbody);
    // 35 columns
    const cbox = $('#c-cols'); cbox.replaceChildren();
    const W2 = Math.max(300, cbox.clientWidth), H2 = 320, mb = 26, ml = 40, mt = 8, mr = 16;
    const svg2 = d3.select(cbox).append('svg').attr('width', W2).attr('height', H2).attr('role', 'img').attr('aria-label', 'Share of take-home pay by expense for each year, 1990 to 2025');
    const xb = d3.scaleBand().domain(rows.map((r) => r.year)).range([ml, W2 - mr]).paddingInner(0.12);
    const yb = d3.scaleLinear().domain([0, 1]).range([H2 - mb, mt]);
    svg2.append('g').attr('transform', `translate(${ml},0)`).call(d3.axisLeft(yb).ticks(4).tickFormat(d3.format('.0%')).tickSize(-(W2 - mr - ml))).call((g) => g.select('.domain').remove());
    svg2.append('g').attr('transform', `translate(0,${H2 - mb})`).call(d3.axisBottom(xb).tickValues(rows.map((r) => r.year).filter((v) => v % (W2 < 520 ? 10 : 5) === 0)).tickSizeOuter(0));
    rows.forEach((r) => {
      let acc = 0; const picked = r.year === C.year || r.year === C.base;
      CITEMS.forEach(([k], i) => {
        const v = r[cField(k)] / r.net_monthly; const y0 = yb(acc), y1 = yb(acc + v); acc += v;
        svg2.append('rect').attr('x', xb(r.year)).attr('width', xb.bandwidth()).attr('y', y1 + 1).attr('height', Math.max(0, y0 - y1 - 2)).attr('fill', cColor(i)).attr('opacity', picked ? 1 : 0.6);
      });
      if (picked) svg2.append('rect').attr('x', xb(r.year) - 2).attr('width', xb.bandwidth() + 4).attr('y', mt - 2).attr('height', H2 - mb - mt + 4).attr('rx', 3).attr('fill', 'none').attr('stroke', 'var(--ink)').attr('stroke-width', 1.5);
      svg2.append('rect').attr('x', xb(r.year) - (xb.step() - xb.bandwidth()) / 2).attr('width', xb.step()).attr('y', mt).attr('height', H2 - mb - mt).attr('fill', 'transparent')
        .on('pointermove', (ev) => {
          const nodes = [el('b', null, `${r.year}${r.status === 'Partial year' ? ' (partial)' : ''} · take-home ${money(r.net_monthly)}`)];
          CITEMS.forEach(([k, label], i) => { const d = el('div'); const sw = el('span', 'swatch-sq'); sw.style.background = cColor(i); d.append(sw, `${cName(k, label)}: ${money(r[cField(k)])} (${Math.round((r[cField(k)] / r.net_monthly) * 100)}%)`); nodes.push(d); });
          showTip(ev, nodes);
        })
        .on('pointerleave', hideTip)
        .on('click', () => { C.year = r.year; $('#c-year').value = String(r.year); renderCanada(); });
    });
    // real left-over: renting vs buying
    const rl = $('#c-real-legend');
    rl.replaceChildren(...[['Renting a 1-bedroom', 0], ['Buying the average home', 1]].map(([t, i]) => { const s = el('span'); const sw = el('span', 'swatch-sq'); sw.style.background = col(i === 0 ? 0 : 1); s.append(sw, t); return s; }));
    const rbox = $('#c-real'); rbox.replaceChildren();
    const W3 = Math.max(300, rbox.clientWidth), H3 = 300, mr3 = 18;
    const ser = [['left_after_rent', 'Renting a 1-bedroom', 0], ['left_after_mortgage', 'Buying the average home', 1]];
    const rv = (r, f) => (r[f] / r.cpi) * 100;
    const y3 = d3.scaleLinear().domain([0, d3.max(rows, (r) => Math.max(rv(r, 'left_after_rent'), rv(r, 'left_after_mortgage')))]).nice().range([H3 - mb, mt]);
    const svg3 = d3.select(rbox).append('svg').attr('width', W3).attr('height', H3).attr('role', 'img').attr('aria-label', 'Money left each month in 2002 dollars, renting versus buying, 1990 to 2025');
    const ya3 = svg3.append('g').call(d3.axisLeft(y3).ticks(5).tickFormat(d3.format('$,.0f')));
    let ml3 = 0; ya3.selectAll('text').each(function () { ml3 = Math.max(ml3, this.getComputedTextLength()); }); ml3 = Math.ceil(ml3) + 12;
    ya3.attr('transform', `translate(${ml3},0)`); ya3.select('.domain').remove(); ya3.selectAll('.tick line').attr('x2', W3 - ml3 - mr3);
    const x3 = d3.scaleLinear().domain(d3.extent(rows, (r) => r.year)).range([ml3, W3 - mr3]);
    svg3.append('g').attr('transform', `translate(0,${H3 - mb})`).call(d3.axisBottom(x3).ticks(W3 < 520 ? 4 : 8).tickFormat(d3.format('d')).tickSizeOuter(0));
    [C.base, C.year].forEach((yr) => svg3.append('line').attr('x1', x3(yr)).attr('x2', x3(yr)).attr('y1', mt).attr('y2', H3 - mb).attr('stroke', 'var(--muted)').attr('stroke-dasharray', '3 3'));
    ser.forEach(([f, , ci]) => {
      svg3.append('path').datum(rows).attr('d', d3.line().x((r) => x3(r.year)).y((r) => y3(rv(r, f)))).attr('fill', 'none').attr('stroke', col(ci)).attr('stroke-width', 2.2);
      [A, B].forEach((r) => svg3.append('circle').attr('cx', x3(r.year)).attr('cy', y3(rv(r, f))).attr('r', 4).attr('fill', col(ci)).attr('stroke', 'var(--paper)').attr('stroke-width', 2));
    });
    const g3 = svg3.append('line').attr('y1', mt).attr('y2', H3 - mb).attr('stroke', 'var(--muted)').style('opacity', 0);
    svg3.append('rect').attr('x', ml3).attr('y', 0).attr('width', W3 - ml3 - mr3).attr('height', H3).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg3.node()); const yr = Math.round(x3.invert(mx)); const r = rows.find((q) => q.year === yr); if (!r) return;
        g3.attr('x1', x3(yr)).attr('x2', x3(yr)).style('opacity', 1);
        showTip(ev, [el('b', null, String(yr))].concat(ser.map(([f, label]) => el('div', null, `${label}: ${money(rv(r, f))}`))));
      })
      .on('pointerleave', () => { g3.style('opacity', 0); hideTip(); });
  }

  // ---------- wiring ----------
  function fillCountrySelects() {
    const opts = Object.entries(W.data.countries).sort((a, b) => a[1].name.localeCompare(b[1].name));
    const t = $('#t-country'), c = $('#t-compare');
    t.replaceChildren(...opts.map(([code, v]) => new Option(v.name, code)));
    c.replaceChildren(new Option('No comparison', ''), ...opts.map(([code, v]) => new Option(v.name, code)));
    if (!W.data.countries[T.code]) T.code = opts[0][0];
    t.value = T.code; c.value = T.cmp;
  }

  function fillYearSelects() {
    const ys = C.rows.map((r) => r.year).reverse();
    const mk = (sel, v) => { sel.replaceChildren(...ys.map((y) => new Option(y + (C.rows.find((r) => r.year === y).status === 'Partial year' ? ' (partial)' : ''), y))); sel.value = String(v); };
    mk($('#c-year'), C.year); mk($('#c-base'), C.base);
  }

  let lastW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (Math.abs(window.innerWidth - lastW) < 30) return;
    lastW = window.innerWidth;
    if (W.data) { renderWorld(); renderTrend(); }
    if (C.rows) renderCanada();
  });

  $('#w-sort').addEventListener('change', (e) => { W.sort = e.target.value; renderWorld(); });
  $('#w-agg').addEventListener('change', (e) => { W.agg = e.target.checked; renderWorld(); });
  $('#t-country').addEventListener('change', (e) => { T.code = e.target.value; renderTrend(); });
  $('#t-compare').addEventListener('change', (e) => { T.cmp = e.target.value; renderTrend(); });
  $('#c-year').addEventListener('change', (e) => { C.year = +e.target.value; renderCanada(); });
  $('#c-base').addEventListener('change', (e) => { C.base = +e.target.value; renderCanada(); });
  document.querySelectorAll('.toggle button').forEach((b) => b.addEventListener('click', () => {
    C.mode = b.dataset.mode;
    document.querySelectorAll('.toggle button').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    renderCanada();
  }));

  const load = (u) => fetch(u, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
  load('data/budget_world.json').then((d) => {
    W.data = d;
    const when = new Date(d.generated);
    $('#updated').textContent = `${Object.values(d.countries).filter((c) => !c.aggregate).length} countries · OECD figures checked ` + when.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
    fillCountrySelects(); renderWorld(); renderTrend();
  }).catch((e) => {
    console.error(e);
    const missing = /\s404$/.test(e.message);
    $('#updated').textContent = missing
      ? 'The country comparison is still being collected from the OECD. It appears after the next successful update; the Canada section below works now.'
      : 'The country figures haven’t loaded. Check your connection and reopen the page.';
    $('#w-bars').textContent = missing ? 'Country comparison coming after the next OECD update.' : 'Country figures unavailable.';
  });
  load('data/budget_canada.json').then((d) => {
    C.rows = d.rows; C.year = d3.max(d.rows, (r) => r.year); C.base = d3.min(d.rows, (r) => r.year);
    fillYearSelects(); renderCanada();
  }).catch((e) => { console.error(e); $('#c-lede').textContent = 'Canada’s figures haven’t loaded.'; });

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
})();
