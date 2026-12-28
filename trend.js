/* Country Trend tab: one country's key summary and its trends over time. */
(function () {
  'use strict';
  const { $, el, col, onCol, pct1, trim, money, fmt, change, showTip, hideTip, swatchItem, load, countryIndex, budgetLatest, budgetRows, leftAxis, METRICS, PARTS } = window.WB;

  const S = { idx: null, code: 'CAN', cmp: '', annual: null, lvMetric: 'real_income' };
  const TSERIES = [['Housing', 'housing', 0], ['Food', 'food', 1], ['Transport', 'transport', 2], ['Health', 'health', 3], ['Left after the four essentials', 'left', 5]];
  const MAIN = col(0), OTHER = col(1);

  // ---------- selection ----------
  function readHash() {
    const [a, b] = decodeURIComponent(location.hash.slice(1)).split('~');
    if (a && S.idx[a]) S.code = a;
    S.cmp = b && S.idx[b] && b !== S.code ? b : '';
  }
  function writeHash() { history.replaceState(null, '', '#' + S.code + (S.cmp ? '~' + S.cmp : '')); }
  function fillPickers() {
    const opts = Object.values(S.idx).sort((a, b) => (a.aggregate - b.aggregate) || a.name.localeCompare(b.name));
    const mk = (c) => new Option(c.name, c.code);
    $('#c-country').replaceChildren(...opts.map(mk));
    $('#c-compare').replaceChildren(new Option('No comparison', ''), ...opts.filter((c) => c.code !== S.code).map(mk));
    $('#c-country').value = S.code; $('#c-compare').value = S.cmp;
  }

  // ---------- summary ----------
  function renderLede() {
    const c = S.idx[S.code];
    $('#c-name').textContent = c.name;
    document.title = `${c.name} · Country Trend · Well-Being of a Nation`;
    const lede = $('#c-lede'); lede.replaceChildren();
    const r = c.recs || {};
    const bits = [];
    const part = (txt, val, tail) => { const s = el('span'); s.append(txt, el('b', null, val), tail || ''); return s; };
    if (r.cpi) bits.push(part('prices are up ', fmt(r.cpi), ` on a year earlier (${r.cpi.period})`));
    if (r.unemp) bits.push(part('unemployment is ', fmt(r.unemp), ` (${r.unemp.period})`));
    if (r.policy) bits.push(part('the central bank rate is ', fmt(r.policy), ''));
    if (r.house_prices) bits.push(part('house prices are ', (r.house_prices.value >= 0 ? 'up ' : 'down ') + trim(Math.abs(r.house_prices.value)) + '%', ` over 12 months (${r.house_prices.period})`));
    const p = el('p');
    if (bits.length) {
      p.append(`In ${c.name}, `);
      bits.forEach((b, i) => { p.append(b); p.append(i < bits.length - 2 ? ', ' : i === bits.length - 2 ? ' and ' : '.'); });
      lede.append(p);
    }
    const b = budgetLatest(c);
    if (b) {
      const q = el('p');
      q.append(`In ${b.year}, households spent `, el('b', null, pct1(b.housing)), ' of their disposable income on housing, ', el('b', null, pct1(b.food)), ' on food, ', el('b', null, pct1(b.transport)), ' on transport and ', el('b', null, pct1(b.health)), ' on health, leaving ', el('b', null, pct1(b.left)), ' for everything else and saving.');
      lede.append(q);
    }
    if (!lede.childNodes.length) lede.append(el('p', 'note', 'Few figures are available for this country yet.'));
  }

  // ---------- metric cards with trend charts ----------
  function renderMetrics() {
    const c = S.idx[S.code], o = S.cmp ? S.idx[S.cmp] : null;
    const leg = $('#m-legend');
    leg.replaceChildren(...(o ? [swatchItem(c.name, MAIN), swatchItem(o.name, OTHER, true)] : []));
    const box = $('#m-cards'); box.replaceChildren();
    const ms = METRICS.filter((m) => (c.recs && c.recs[m.id]) || (o && o.recs && o.recs[m.id]));
    if (!ms.length) { box.append(el('p', 'note', 'No monthly readings for this country yet.')); return; }
    ms.forEach((m) => {
      const r = c.recs && c.recs[m.id], q = o && o.recs && o.recs[m.id];
      const card = el('div', 'mcard');
      card.append(el('div', 'label', m.name));
      const top = el('div', 'mtop');
      const v = el('div', 'big', r ? fmt(r) : '—');
      top.append(v);
      if (q) { const ov = el('div', 'mother'); ov.append(el('span', 'small', o.name + ' '), el('span', null, fmt(q))); top.append(ov); }
      card.append(top);
      if (r) {
        const ch = change(r);
        if (ch) card.append(el('div', 'chg ' + (ch.verdict === 'worse' ? 'bad' : ch.verdict === 'better' ? 'good' : 'flat'), `${ch.v > 0 ? '+' : ch.v < 0 ? '−' : '±'}${trim(Math.abs(ch.v))}${r.unit === '$' ? '' : ' pts'} vs ${ch.against}`));
        const meta = el('div', 'small');
        meta.append((r.mode === 'stale' ? 'Last known · ' : '') + r.period + ' · ');
        const a = el('a', null, r.source); a.href = r.source_url || '#'; a.target = '_blank'; a.rel = 'noopener'; meta.append(a);
        card.append(meta);
        if (r.label && r.label !== m.name) card.append(el('div', 'small', r.label));
      } else card.append(el('div', 'small', `Not published for ${c.name}`));
      if (m.id === 'confidence' && r && q && r.source !== q.source) card.append(el('div', 'small warn', `Different scales (${r.source} vs ${q.source}): compare each with its own past, not with each other.`));
      const chart = el('div', 'mchart');
      card.append(chart);
      box.append(card);
      requestAnimationFrame(() => drawTrend(chart, m, r, q, c.name, o && o.name));
    });
  }

  function drawTrend(box, m, r, q, name, oname) {
    const a = (r && r.history) || [], b = (q && q.history) || [];
    if (a.length + b.length < 2) { box.append(el('div', 'small', 'Not enough history for a trend yet.')); return; }
    const parse = (d) => new Date(d + 'T00:00:00Z');
    const A = a.map((p) => ({ t: parse(p.date), v: p.value })), B = b.map((p) => ({ t: parse(p.date), v: p.value }));
    const all = A.concat(B);
    const W = Math.max(220, box.clientWidth), H = 130, mt = 8, mb = 20, mr = 8;
    const ext = d3.extent(all, (p) => p.v);
    const pad = (ext[1] - ext[0]) * 0.12 || Math.abs(ext[0]) * 0.1 || 1;
    const y = d3.scaleLinear().domain([ext[0] - pad, ext[1] + pad]).nice(4).range([H - mb, mt]);
    const svg = d3.select(box).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', `${m.name}, ${name}${oname ? ' and ' + oname : ''}, recent history`);
    const tf = m.unit === '%' ? (d) => d + '%' : m.unit === '$' ? d3.format('$~s') : (d) => d;
    const ml = leftAxis(svg, y, W, mr, tf, 3);
    const x = d3.scaleUtc().domain(d3.extent(all, (p) => p.t)).range([ml, W - mr]);
    // at most four date labels, whatever interval d3 picks
    let tv = x.ticks(4); const every = Math.ceil(tv.length / (W < 300 ? 3 : 4)); tv = tv.filter((_, i) => i % every === 0);
    svg.append('g').attr('transform', `translate(0,${H - mb})`).call(d3.axisBottom(x).tickValues(tv).tickFormat(d3.utcFormat('%b %y')).tickSizeOuter(0));
    if (y.domain()[0] < 0 && y.domain()[1] > 0) svg.append('line').attr('x1', ml).attr('x2', W - mr).attr('y1', y(0)).attr('y2', y(0)).attr('stroke', 'var(--muted)').attr('stroke-width', 1);
    const step = m.id === 'policy' || m.id === 'mortgage';
    const line = d3.line().x((p) => x(p.t)).y((p) => y(p.v)).curve(step ? d3.curveStepAfter : d3.curveMonotoneX);
    if (B.length) svg.append('path').datum(B).attr('d', line).attr('fill', 'none').attr('stroke', OTHER).attr('stroke-width', 2).attr('stroke-dasharray', '5 4');
    if (A.length) {
      svg.append('path').datum(A).attr('d', line).attr('fill', 'none').attr('stroke', MAIN).attr('stroke-width', 2).attr('stroke-linejoin', 'round');
      const last = A[A.length - 1];
      svg.append('circle').attr('cx', x(last.t)).attr('cy', y(last.v)).attr('r', 4).attr('fill', MAIN).attr('stroke', 'var(--panel)').attr('stroke-width', 2);
    }
    const guide = svg.append('line').attr('y1', mt).attr('y2', H - mb).attr('stroke', 'var(--muted)').attr('stroke-dasharray', '3 3').style('opacity', 0);
    const dot = svg.append('circle').attr('r', 4).attr('fill', MAIN).attr('stroke', 'var(--panel)').attr('stroke-width', 2).style('opacity', 0);
    const near = (arr, t) => { if (!arr.length) return null; const i = d3.bisector((p) => p.t).center(arr, t); return arr[i]; };
    const vf = (v) => (m.unit === '%' ? trim(v) + '%' : m.unit === '$' ? money(v) : trim(v));
    svg.append('rect').attr('x', ml).attr('y', 0).attr('width', W - ml - mr).attr('height', H).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg.node());
        const t = x.invert(mx);
        const pa = near(A, t), pb = near(B, t);
        const ref = pa || pb;
        guide.attr('x1', x(ref.t)).attr('x2', x(ref.t)).style('opacity', 1);
        if (pa) dot.attr('cx', x(pa.t)).attr('cy', y(pa.v)).style('opacity', 1);
        const lbl = d3.utcFormat(step ? '%b %-d, %Y' : '%b %Y');
        const nodes = [el('b', null, m.name)];
        if (pa) nodes.push(el('div', null, `${name}: ${vf(pa.v)} · ${lbl(pa.t)}`));
        if (pb) nodes.push(el('div', null, `${oname}: ${vf(pb.v)} · ${lbl(pb.t)}`));
        showTip(ev, nodes);
      })
      .on('pointerleave', () => { guide.style('opacity', 0); dot.style('opacity', 0); hideTip(); });
  }

  // ---------- budget ----------
  function renderBudget() {
    const c = S.idx[S.code], o = S.cmp ? S.idx[S.cmp] : null;
    const sec = $('#budget');
    const bars = $('#b-bars'), chart = $('#t-chart');
    bars.replaceChildren(); chart.replaceChildren();
    $('#b-legend').replaceChildren(...PARTS.map(([l], i) => swatchItem(l, col(i))));
    const list = [c, o].filter((x) => x && x.budget);
    if (!list.length) {
      $('#t-legend').replaceChildren();
      bars.classList.add('empty'); bars.textContent = `The OECD has no household budget figures for ${c.name}${o ? ' or ' + o.name : ''}.`;
      return;
    }
    bars.classList.remove('empty');
    // latest-year bars
    const W = Math.max(300, bars.clientWidth), barH = 34, gap = 28, labW = Math.min(170, W * 0.3);
    const H = list.length * (barH + gap);
    const svg = d3.select(bars).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Share of household disposable income by use, latest year');
    const maxSum = d3.max(list, (x) => { const b = budgetLatest(x); return PARTS.reduce((a, [, k]) => a + Math.max(0, b[k]), 0); });
    const x = d3.scaleLinear().domain([0, Math.max(100, maxSum)]).range([labW, W - 4]);
    list.forEach((cc, row) => {
      const b = budgetLatest(cc); const yy = row * (barH + gap);
      svg.append('text').attr('x', 0).attr('y', yy + barH / 2 + 4).text(cc.name + ' ').style('fill', 'var(--ink)').style('font-weight', 600)
        .append('tspan').text(b.year).style('fill', 'var(--muted)').style('font-weight', 400).style('font-size', '11px');
      let acc = 0;
      PARTS.forEach(([label, k], i) => {
        const v = Math.max(0, b[k]); const x0 = x(acc), x1 = x(acc + v); acc += v;
        const w = Math.max(0, x1 - x0 - 2);
        svg.append('rect').attr('x', x0).attr('y', yy).attr('width', w).attr('height', barH).attr('rx', 3).attr('fill', col(i))
          .on('pointermove', (ev) => showTip(ev, [el('b', null, `${cc.name} · ${b.year}`), el('div', null, `${label}: ${pct1(b[k])} of disposable income`)]))
          .on('pointerleave', hideTip);
        if (w > 34) svg.append('text').attr('class', 'in').attr('x', x0 + 5).attr('y', yy + barH / 2 + 4).text(w > 70 ? pct1(b[k]) : Math.round(b[k])).style('fill', onCol(i)).style('pointer-events', 'none');
      });
      if (b.saved < 0) svg.append('text').attr('x', labW).attr('y', yy + barH + 15).text(`Spending exceeded disposable income by ${pct1(-b.saved)} (negative saving)`).style('font-size', '11px');
      else svg.append('text').attr('x', labW).attr('y', yy + barH + 15).text(`Left after the four essentials: ${pct1(b.left)}`).style('font-size', '11px');
    });
    // trend lines
    const rows = budgetRows(c), cmp = o ? budgetRows(o) : [];
    const leg = TSERIES.map(([l, , ci]) => swatchItem(l, col(ci)));
    if (rows.length && cmp.length) leg.push(el('span', 'small', `Solid: ${c.name} · dashed: ${o.name}`));
    else if (!rows.length && cmp.length) leg.push(el('span', 'small', `${c.name} has no budget figures; dashed lines show ${o.name}`));
    $('#t-legend').replaceChildren(...leg);
    const all = rows.concat(cmp);
    const W2 = Math.max(300, chart.clientWidth), H2 = W2 < 520 ? 300 : 360, mb = 26, mt = 10;
    const endLabels = rows.length && W2 >= 520, mr = endLabels ? 84 : 12;
    const y = d3.scaleLinear().domain([0, Math.max(10, d3.max(all, (r) => d3.max(TSERIES, ([, k]) => r[k])))]).nice().range([H2 - mb, mt]);
    const svg2 = d3.select(chart).append('svg').attr('width', W2).attr('height', H2).attr('role', 'img').attr('aria-label', `Shares of household disposable income in ${c.name} over time`);
    const ml = leftAxis(svg2, y, W2, mr, (d) => d + '%', 5);
    const x2 = d3.scaleLinear().domain(d3.extent(all, (r) => r.year)).range([ml, W2 - mr]);
    svg2.append('g').attr('transform', `translate(0,${H2 - mb})`).call(d3.axisBottom(x2).ticks(W2 < 520 ? 4 : 8).tickFormat(d3.format('d')).tickSizeOuter(0));
    const line = (k) => d3.line().x((r) => x2(r.year)).y((r) => y(r[k])).curve(d3.curveMonotoneX);
    TSERIES.forEach(([, k, ci]) => {
      if (cmp.length) svg2.append('path').datum(cmp).attr('d', line(k)).attr('fill', 'none').attr('stroke', col(ci)).attr('stroke-width', 1.6).attr('stroke-dasharray', '5 4').attr('opacity', 0.85);
      if (rows.length) svg2.append('path').datum(rows).attr('d', line(k)).attr('fill', 'none').attr('stroke', col(ci)).attr('stroke-width', 2.2).attr('stroke-linejoin', 'round');
    });
    // end labels for the main country's lines, nudged apart
    if (endLabels) {
      const last = rows[rows.length - 1];
      const labels = TSERIES.map(([l, k]) => ({ l: k === 'left' ? 'Left over' : l, y: y(last[k]) })).sort((a, b) => a.y - b.y);
      for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 13) labels[i].y = labels[i - 1].y + 13;
      labels.forEach((lb) => svg2.append('text').attr('x', x2(last.year) + 6).attr('y', lb.y + 4).text(lb.l).style('fill', 'var(--ink)'));
    }
    const guide = svg2.append('line').attr('y1', mt).attr('y2', H2 - mb).attr('stroke', 'var(--muted)').attr('stroke-dasharray', '3 3').style('opacity', 0);
    svg2.append('rect').attr('x', ml).attr('y', 0).attr('width', W2 - ml - mr).attr('height', H2).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg2.node());
        const yr = Math.round(x2.invert(mx));
        const r = rows.find((z) => z.year === yr), q = cmp.find((z) => z.year === yr);
        if (!r && !q) return;
        guide.attr('x1', x2(yr)).attr('x2', x2(yr)).style('opacity', 1);
        const nodes = [el('b', null, String(yr))];
        TSERIES.forEach(([label, k, ci]) => {
          const d = el('div'); const sw = el('span', 'swatch-sq'); sw.style.background = col(ci);
          d.append(sw, `${label}: ${r ? pct1(r[k]) : '—'}${q ? ` · ${o.name} ${pct1(q[k])}` : ''}`); nodes.push(d);
        });
        showTip(ev, nodes);
      })
      .on('pointerleave', () => { guide.style('opacity', 0); hideTip(); });
  }


  // ---------- key summary ----------
  const MS = (id) => METRICS.find((m) => m.id === id);
  const parseD = (d) => new Date(d + 'T00:00:00Z');
  const monthLbl = d3.utcFormat('%b %Y');
  const vfmt = (m, v) => (m.unit === '%' ? trim(Math.round(v * 10) / 10) + '%' : m.unit === '$' ? money(v) : trim(Math.round(v * 10) / 10));
  // The reading about a year before the latest one (within ~45 days), if the history reaches back that far.
  function yearAgo(r) {
    const h = (r && r.history) || [];
    if (h.length < 2) return null;
    const last = parseD(h[h.length - 1].date);
    const target = new Date(Date.UTC(last.getUTCFullYear() - 1, last.getUTCMonth(), last.getUTCDate()));
    let best = null;
    h.forEach((p) => { const dd = Math.abs(parseD(p.date) - target); if (dd < 46 * 864e5 && (!best || dd < best.dd)) best = { ...p, dd }; });
    return best;
  }
  const verdict = (better, delta) => (Math.abs(delta) < 1e-9 ? 'flat' : (delta > 0) === (better === 'up') ? 'good' : 'bad');
  const signedPts = (v, unit) => (v > 0 ? '+' : v < 0 ? '−' : '±') + trim(Math.round(Math.abs(v) * 10) / 10) + unit;

  function renderKeySummary() {
    const c = S.idx[S.code], o = S.cmp ? S.idx[S.cmp] : null;
    const box = $('#ks-tiles'); box.replaceChildren();
    const tile = (label, value, sub, cls, other) => {
      const d = el('div', 'card');
      d.append(el('div', 'label', label), el('div', 'big', value));
      if (sub) { const p = el('div', 'small'); p.append(...sub); d.append(p); }
      if (other) d.append(el('div', 'small', other));
      box.append(d);
    };
    ['cpi', 'unemp', 'policy', 'house_prices'].forEach((id) => {
      const m = MS(id), r = c.recs && c.recs[id], q = o && o.recs && o.recs[id];
      if (!r && !q) return;
      let sub = null;
      if (r) {
        const ya = yearAgo(r);
        if (ya) { const dlt = r.value - ya.value; sub = [el('span', verdict(m.better, dlt), signedPts(dlt, m.unit === '%' ? ' pts' : '')), ` vs a year earlier · ${r.period}`]; }
        else sub = [r.period];
      }
      tile(m.name, r ? fmt(r) : '—', sub, null, q ? `${o.name}: ${fmt(q)}` : null);
    });
    const rows = budgetRows(c), cmpRows = o ? budgetRows(o) : [];
    [['housing', 'Housing share of income', 'down'], ['left', 'Left after the four essentials', 'up']].forEach(([k, label, better]) => {
      if (!rows.length && !cmpRows.length) return;
      let sub = null, val = '—';
      if (rows.length) {
        const a = rows[0], b = rows[rows.length - 1];
        val = pct1(b[k]);
        sub = [el('span', verdict(better, b[k] - a[k]), signedPts(b[k] - a[k], ' pts')), ` since ${a.year} · ${b.year}`];
      }
      tile(label, val, sub, null, cmpRows.length ? `${o.name}: ${pct1(cmpRows[cmpRows.length - 1][k])} (${cmpRows[cmpRows.length - 1].year})` : null);
    });
    if (!box.childNodes.length) box.append(el('p', 'note', 'Few figures are available for this country yet.'));
    renderChanges(c);
  }

  // Plain-language notes on the biggest moves in each series.
  function renderChanges(c) {
    const ul = $('#ks-changes'); ul.replaceChildren();
    const items = [];
    const add = (weight, parts) => items.push({ weight, parts });
    const B = (txt, cls) => el('b', cls || null, txt);
    // monthly series: peaks, lows and rate moves over the history window
    ['cpi', 'groceries', 'shelter', 'unemp', 'wages', 'mortgage', 'house_prices', 'policy', 'confidence'].forEach((id) => {
      const r = c.recs && c.recs[id]; const m = MS(id);
      const h = ((r && r.history) || []).map((p) => ({ t: parseD(p.date), v: p.value }));
      if (h.length < 6) return;
      const name = m.name.charAt(0).toUpperCase() + m.name.slice(1);
      const first = h[0], last = h[h.length - 1];
      const span = `since ${monthLbl(first.t)}`;
      if (id === 'policy') {
        let ups = 0, downs = 0; for (let i = 1; i < h.length; i++) { if (h[i].v > h[i - 1].v) ups++; else if (h[i].v < h[i - 1].v) downs++; }
        if (!ups && !downs) { add(0.2, [`The central bank rate has held at `, B(vfmt(m, last.v)), ` ${span}.`]); return; }
        const moves = [downs ? `cut ${downs} time${downs > 1 ? 's' : ''}` : '', ups ? `raised ${ups} time${ups > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ');
        add(Math.abs(last.v - first.v) + 0.5, [`The central bank has ${moves} ${span}, taking its rate from ${vfmt(m, first.v)} to `, B(vfmt(m, last.v), verdict(m.better, last.v - first.v)), '.']);
        return;
      }
      const hi = h.reduce((a, b) => (b.v > a.v ? b : a)), lo = h.reduce((a, b) => (b.v < a.v ? b : a));
      const range = hi.v - lo.v;
      const unitMin = m.unit === 'index' ? 3 : 0.6;
      if (range < unitMin) { add(0.1, [`${name} has held steady at around `, B(vfmt(m, last.v)), ` ${span}.`]); return; }
      const nearHi = hi.v - last.v <= range * 0.1, nearLo = last.v - lo.v <= range * 0.1;
      const cls = (target) => verdict(m.better, last.v - target);
      if (nearHi && hi.t >= lo.t) add(range, [`${name} is at or near its highest ${span}: `, B(vfmt(m, last.v), cls(lo.v)), ` in ${monthLbl(last.t)}, up from ${vfmt(m, lo.v)} in ${monthLbl(lo.t)}.`]);
      else if (nearLo && lo.t >= hi.t) add(range, [`${name} is at or near its lowest ${span}: `, B(vfmt(m, last.v), cls(hi.v)), ` in ${monthLbl(last.t)}, down from ${vfmt(m, hi.v)} in ${monthLbl(hi.t)}.`]);
      else if (hi.t > lo.t) add(range * 0.8, [`${name} peaked at ${vfmt(m, hi.v)} in ${monthLbl(hi.t)} and is now `, B(vfmt(m, last.v), cls(hi.v)), ` (${monthLbl(last.t)}).`]);
      else add(range * 0.8, [`${name} bottomed at ${vfmt(m, lo.v)} in ${monthLbl(lo.t)} and is now `, B(vfmt(m, last.v), cls(lo.v)), ` (${monthLbl(last.t)}).`]);
    });
    // household budget since the first year on record
    const rows = budgetRows(c);
    if (rows.length >= 5) {
      const a = rows[0], b = rows[rows.length - 1];
      const shift = [['housing', 'Housing', 'down'], ['food', 'Food', 'down'], ['transport', 'Transport', 'down'], ['health', 'Health', 'down']]
        .map(([k, l, better]) => ({ k, l, better, d: b[k] - a[k] })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
      shift.slice(0, 2).forEach((x) => add(Math.abs(x.d) * 1.2 + 0.5, [`${x.l} took ${pct1(a[x.k])} of household disposable income in ${a.year} and `, B(pct1(b[x.k]), verdict(x.better, x.d)), ` in ${b.year} (${signedPts(x.d, ' pts')}).`]));
      add(Math.abs(b.left - a.left) + 0.6, [`After housing, food, transport and health, households had `, B(pct1(b.left), verdict('up', b.left - a.left)), ` of their income left in ${b.year}, against ${pct1(a.left)} in ${a.year}.`]);
      const peak = rows.reduce((p, r) => (r.saved > p.saved ? r : p));
      if (peak.year !== b.year && peak.saved - b.saved >= 3) add(peak.saved - b.saved, [`Saving peaked at ${pct1(peak.saved)} of income in ${peak.year}${peak.year === 2020 || peak.year === 2021 ? ' (pandemic)' : ''} and was `, B(pct1(b.saved)), ` in ${b.year}.`]);
      if (b.saved < 0) add(4, ['Household spending inside the country exceeded household income in ', B(String(b.year), 'bad'), ': visitors’ spending counts in consumption but not in residents’ income.']);
    }
    // Canada's 35-year workbook
    if (S.code === 'CAN' && S.annual) {
      const ar = S.annual.rows, a = ar.find((r) => r.year === 1990), z = ar[ar.length - 1];
      const ratioPk = ar.reduce((p, r) => (r.home_income_ratio > p.home_income_ratio ? r : p));
      add(9, ['Since 1990 the average home went from ', B(a.home_income_ratio.toFixed(1) + '×'), ' the median household income to a peak of ', B(ratioPk.home_income_ratio.toFixed(1) + '×', 'bad'), ` in ${ratioPk.year}; it is ${z.home_income_ratio.toFixed(1)}× in ${z.year}.`]);
      const ri = (z.real_income / a.real_income - 1) * 100;
      add(8, ['Real median household income (2002 dollars) is ', B((ri >= 0 ? 'up ' : 'down ') + Math.abs(ri).toFixed(0) + '%', ri >= 0 ? 'good' : 'bad'), ` since 1990: ${money(a.real_income)} then, ${money(z.real_income)} in ${z.year}.`]);
      add(7, ['The average 1-bedroom rent took ', B(a.rent_pct.toFixed(0) + '%'), ' of median take-home pay in 1990 and ', B(z.rent_pct.toFixed(0) + '%', z.rent_pct > a.rent_pct ? 'bad' : 'good'), ` in ${z.year}.`]);
    }
    items.sort((x, y) => y.weight - x.weight).slice(0, 8).forEach((it) => { const li = el('li'); li.append(...it.parts); ul.append(li); });
    if (!ul.childNodes.length) ul.append(el('li', 'note', 'Not enough history for this country yet.'));
  }

  // ---------- Canada over 35 years (the workbook) ----------
  const ERAS = [[1990, 1996], [1997, 2007], [2008, 2015], [2016, 2019], [2020, 2023], [2024, 2025]];
  const LV = {
    real_income: { series: [['real_income', 'Real income (2002 $)']], fmt: (v) => money(v), zero: false, desc: 'Median household income divided by CPI (2002 = 100). It fell in the early-1990s recession and hasn’t regained its 1990 level.' },
    home_income_ratio: { series: [['home_income_ratio', 'Home price ÷ income']], fmt: (v) => v.toFixed(1) + '×', zero: true, desc: 'Average home price (CREA) divided by median household income.' },
    years_to_save: { series: [['years_to_save', 'Years to save']], fmt: (v) => v.toFixed(1) + ' yrs', zero: true, desc: 'Years to save 20% of the average home price, setting aside 10% of after-tax income each year.' },
    shares: { series: [['mortgage_pct', 'New mortgage payment'], ['rent_pct', 'Average 1-bedroom rent']], fmt: (v) => v.toFixed(0) + '%', zero: true, desc: 'A new mortgage on the average home at the 5-year fixed rate, and the average 1-bedroom rent, each as a share of median take-home pay.' },
    disc: { series: [['disc_rent', 'Left after rent'], ['disc_mortgage', 'Left after a new mortgage']], fmt: (v) => money(v), zero: true, desc: 'Money left each month after housing, food, healthcare and transport, in nominal dollars.' },
    debt_gdp: { series: [['debt_gdp', 'Debt, % of GDP']], fmt: (v) => v.toFixed(0) + '%', zero: false, desc: 'Gross general government debt as a share of GDP (IMF, OECD).' },
    unemp: { series: [['unemp', 'Unemployment rate']], fmt: (v) => v.toFixed(1) + '%', zero: true, desc: 'Annual average unemployment rate (Statistics Canada).' },
    life_exp: { series: [['life_exp', 'Life expectancy']], fmt: (v) => v.toFixed(1) + ' yrs', zero: false, desc: 'Life expectancy at birth (WHO).' },
    happiness: { series: [['happiness', 'Happiness score']], fmt: (v) => v.toFixed(2), zero: false, desc: 'World Happiness Report score out of 10; the series starts in 2005.' },
  };
  const LV_TILES = [
    ['real_income', 'Real median income (2002 $)', (v) => money(v), 'pct', true],
    ['home_income_ratio', 'Home price ÷ income', (v) => v.toFixed(1) + '×', 'pct', false],
    ['years_to_save', 'Years to save 20% down', (v) => v.toFixed(1) + ' yrs', 'pct', false],
    ['rent_pct', 'Rent share of take-home pay', (v) => v.toFixed(1) + '%', 'pts', false],
    ['debt_gdp', 'Government debt, % of GDP', (v) => v.toFixed(0) + '%', 'pts', false],
    ['life_exp', 'Life expectancy', (v) => v.toFixed(1) + ' yrs', 'yrs', true],
  ];
  function renderLong() {
    const sec = $('#long');
    sec.hidden = S.code !== 'CAN' || !S.annual;
    if (sec.hidden) return;
    const rows = S.annual.rows;
    const a = rows.find((r) => r.year === 1990), b = rows[rows.length - 1];
    const tb = $('#lv-tiles'); tb.replaceChildren();
    LV_TILES.forEach(([k, label, f, basis, upGood]) => {
      const ch = basis === 'pct' ? (b[k] / a[k] - 1) * 100 : b[k] - a[k];
      const d = el('div', 'card'); d.append(el('div', 'label', label), el('div', 'big', f(b[k])));
      const sm = el('div', 'small', `from ${f(a[k])} in 1990 · `);
      sm.append(el('span', (ch > 0) === upGood ? 'good' : 'bad', signedPts(ch, basis === 'pct' ? '%' : basis === 'pts' ? ' pts' : ' yrs')));
      d.append(sm); tb.append(d);
    });
    const def = LV[S.lvMetric];
    $('#lv-desc').textContent = def.desc;
    $('#lv-legend').replaceChildren(...(def.series.length > 1 ? def.series.map(([, l], i) => swatchItem(l, col(i))) : []));
    const box = $('#lv-chart'); box.replaceChildren();
    const W = Math.max(280, box.clientWidth), H = W < 500 ? 300 : 360, mb = 28, mt = 10, mr = 10;
    const vals = rows.flatMap((r) => def.series.map(([f]) => r[f])).filter((v) => v != null);
    let lo = d3.min(vals), hi = d3.max(vals);
    if (def.zero) lo = Math.min(0, lo); else { const pd = (hi - lo) * 0.08; lo -= pd; hi += pd; }
    const y = d3.scaleLinear().domain([lo, hi]).nice().range([H - mb, mt]);
    const svg = d3.select(box).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', def.series.map((x) => x[1]).join(' and ') + ', Canada, 1990 to 2025');
    const ml = leftAxis(svg, y, W, mr, def.fmt, 5);
    const x = d3.scaleLinear().domain([1990, b.year]).range([ml, W - mr]);
    const bands = svg.insert('g', ':first-child');
    ERAS.forEach(([e0, e1], i) => { if (i % 2) bands.append('rect').attr('x', x(Math.max(1990, e0 - 0.5))).attr('width', x(Math.min(b.year, e1 + 0.5)) - x(Math.max(1990, e0 - 0.5))).attr('y', mt).attr('height', H - mb - mt).attr('fill', 'var(--band)'); });
    svg.append('g').attr('transform', `translate(0,${H - mb})`).call(d3.axisBottom(x).tickValues(d3.range(1990, b.year + 1, W < 520 ? 10 : 5)).tickFormat(d3.format('d')).tickSizeOuter(0));
    def.series.forEach(([f], i) => {
      svg.append('path').datum(rows).attr('fill', 'none').attr('stroke', col(i)).attr('stroke-width', 2.2).attr('stroke-linejoin', 'round')
        .attr('d', d3.line().defined((r) => r[f] != null).x((r) => x(r.year)).y((r) => y(r[f])));
      const last = rows.filter((r) => r[f] != null).slice(-1)[0];
      if (last) svg.append('circle').attr('cx', x(last.year)).attr('cy', y(last[f])).attr('r', 4).attr('fill', col(i)).attr('stroke', 'var(--paper)').attr('stroke-width', 2);
    });
    const guide = svg.append('line').attr('y1', mt).attr('y2', H - mb).attr('stroke', 'var(--muted)').attr('stroke-dasharray', '3 3').style('opacity', 0);
    const dots = def.series.map((_, i) => svg.append('circle').attr('r', 5).attr('fill', col(i)).attr('stroke', 'var(--paper)').attr('stroke-width', 2).style('opacity', 0));
    svg.append('rect').attr('x', ml).attr('y', 0).attr('width', W - ml - mr).attr('height', H).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg.node()); const yr = Math.max(1990, Math.min(b.year, Math.round(x.invert(mx))));
        const r = rows.find((q) => q.year === yr); if (!r) return;
        guide.attr('x1', x(yr)).attr('x2', x(yr)).style('opacity', 1);
        def.series.forEach(([f], i) => dots[i].attr('cx', x(yr)).attr('cy', r[f] != null ? y(r[f]) : -99).style('opacity', r[f] != null ? 1 : 0));
        const nodes = [el('b', null, yr + (r.status === 'Partial year' ? ' (partial)' : ''))];
        def.series.forEach(([f, l], i) => { const d = el('div'); if (def.series.length > 1) { const sw = el('span', 'swatch-sq'); sw.style.background = col(i); d.append(sw); } d.append(`${l}: ${r[f] == null ? 'n/a' : def.fmt(r[f])}`); nodes.push(d); });
        if (r.pm) nodes.push(el('div', 'small', 'Prime minister: ' + r.pm));
        showTip(ev, nodes);
      })
      .on('pointerleave', () => { guide.style('opacity', 0); dots.forEach((d) => d.style('opacity', 0)); hideTip(); });
  }

  // ---------- Canada in detail (from the workbook) ----------
  const K = { rows: null, mode: 'rent', year: null, base: null, ready: false };
  const KITEMS = [['housing', 'Housing'], ['food', 'Food'], ['transport', 'Transport'], ['healthcare', 'Healthcare'], ['left', 'Left over']];
  const kField = (k) => (k === 'housing' ? (K.mode === 'rent' ? 'rent' : 'mortgage') : k === 'left' ? (K.mode === 'rent' ? 'left_after_rent' : 'left_after_mortgage') : k);
  const kName = (k, label) => (k === 'housing' ? (K.mode === 'rent' ? 'Rent' : 'Mortgage') : label);
  const kColor = (i) => col([0, 1, 2, 3, 5][i]);
  const kOn = (i) => onCol([0, 1, 2, 3, 5][i]);
  const real = (r, f) => (r[f] / r.cpi) * 100;

  function renderCanada() {
    const sec = $('#canada');
    sec.hidden = S.code !== 'CAN' || !K.rows;
    if (sec.hidden) return;
    const rows = K.rows;
    const A = rows.find((r) => r.year === K.base), B = rows.find((r) => r.year === K.year);
    const lede = $('#k-lede'); lede.replaceChildren();
    const p = el('p');
    p.append(`In ${B.year}, the median household took home `, el('b', null, money(B.net_monthly)), ' a month. After ', K.mode === 'rent' ? 'rent on a 1-bedroom' : 'a new mortgage on the average home', ` (${money(B[kField('housing')])}), food, healthcare and transport, `, el('b', null, money(B[kField('left')])), ' was left: ', el('b', null, pct1((B[kField('left')] / B.net_monthly) * 100)), ` of take-home pay, against ${pct1((A[kField('left')] / A.net_monthly) * 100)} in ${A.year}.`);
    const q = el('p');
    q.append('Adjusted for prices, that is ', el('b', null, money(real(B, kField('left')))), ` a month in 2002 dollars, against ${money(real(A, kField('left')))} in ${A.year}.`);
    lede.append(p, q);
    $('#k-legend').replaceChildren(...KITEMS.map(([k, label], i) => swatchItem(kName(k, label), kColor(i))));
    // two bars
    const box = $('#k-bars'); box.replaceChildren();
    const Wd = Math.max(300, box.clientWidth), barH = 38, gap = 30, labW = 46;
    const svg = d3.select(box).append('svg').attr('width', Wd).attr('height', 2 * (barH + gap)).attr('role', 'img').attr('aria-label', `Share of take-home pay by expense in ${A.year} and ${B.year}`);
    const x = d3.scaleLinear().domain([0, 1]).range([labW, Wd - 4]);
    [A, B].forEach((r, row) => {
      const yy = row * (barH + gap);
      svg.append('text').attr('x', 0).attr('y', yy + barH / 2 + 4).text(r.year).style('fill', 'var(--ink)');
      let acc = 0;
      KITEMS.forEach(([k, label], i) => {
        const v = r[kField(k)] / r.net_monthly; const x0 = x(acc), x1 = x(acc + v); acc += v;
        const w = Math.max(0, x1 - x0 - 2);
        svg.append('rect').attr('x', x0).attr('y', yy).attr('width', w).attr('height', barH).attr('rx', 3).attr('fill', kColor(i))
          .on('pointermove', (ev) => showTip(ev, [el('b', null, `${r.year} · ${kName(k, label)}`), el('div', null, `${money(r[kField(k)])} a month · ${pct1(v * 100)} of take-home pay`)]))
          .on('pointerleave', hideTip);
        if (w > 44) svg.append('text').attr('class', 'in').attr('x', x0 + 6).attr('y', yy + barH / 2 + 4).style('fill', kOn(i)).style('pointer-events', 'none').text(w > 110 ? `${money(r[kField(k)])} · ${Math.round(v * 100)}%` : `${Math.round(v * 100)}%`);
      });
      svg.append('text').attr('x', labW).attr('y', yy + barH + 17).text(`Take-home ${money(r.net_monthly)} a month`);
    });
    // table
    const tbl = $('#k-table'); tbl.replaceChildren();
    const thead = el('thead'); const htr = el('tr');
    ['Monthly', String(A.year), 'Share', String(B.year), 'Share', 'Change', 'Share change'].forEach((t) => htr.append(el('th', null, t)));
    thead.append(htr);
    const tbody = el('tbody');
    const sgn = (v, f) => (v > 0 ? '+' : v < 0 ? '−' : '±') + f(Math.abs(v));
    [['net_monthly', 'Take-home pay']].concat(KITEMS).forEach(([k, label], i) => {
      const f = k === 'net_monthly' ? k : kField(k);
      const tr = el('tr'); const nm = el('td');
      if (i > 0) { const sw = el('span', 'swatch-sq'); sw.style.background = kColor(i - 1); nm.append(sw); }
      nm.append(k === 'housing' ? (K.mode === 'rent' ? 'Rent (1-bedroom)' : 'Mortgage (new, average home)') : label);
      const sa = (A[f] / A.net_monthly) * 100, sb = (B[f] / B.net_monthly) * 100;
      tr.append(nm, el('td', null, money(A[f])), el('td', null, k === 'net_monthly' ? '100%' : pct1(sa)), el('td', null, money(B[f])), el('td', null, k === 'net_monthly' ? '100%' : pct1(sb)),
        el('td', null, sgn(B[f] - A[f], money)), el('td', null, k === 'net_monthly' ? '' : sgn(sb - sa, (v) => v.toFixed(1) + ' pts')));
      if (k === 'left') tr.style.fontWeight = '600';
      tbody.append(tr);
    });
    tbl.append(thead, tbody);
    // 35 columns
    const cbox = $('#k-cols'); cbox.replaceChildren();
    const W2 = Math.max(300, cbox.clientWidth), H2 = 320, mb = 26, ml = 40, mt = 8, mr = 16;
    const svg2 = d3.select(cbox).append('svg').attr('width', W2).attr('height', H2).attr('role', 'img').attr('aria-label', 'Share of take-home pay by expense for each year, 1990 to 2025');
    const xb = d3.scaleBand().domain(rows.map((r) => r.year)).range([ml, W2 - mr]).paddingInner(0.12);
    const yb = d3.scaleLinear().domain([0, 1]).range([H2 - mb, mt]);
    svg2.append('g').attr('transform', `translate(${ml},0)`).call(d3.axisLeft(yb).ticks(4).tickFormat(d3.format('.0%')).tickSize(-(W2 - mr - ml))).call((g) => g.select('.domain').remove());
    svg2.append('g').attr('transform', `translate(0,${H2 - mb})`).call(d3.axisBottom(xb).tickValues(rows.map((r) => r.year).filter((v) => v % (W2 < 520 ? 10 : 5) === 0)).tickSizeOuter(0));
    rows.forEach((r) => {
      let acc = 0; const picked = r.year === K.year || r.year === K.base;
      KITEMS.forEach(([k], i) => {
        const v = r[kField(k)] / r.net_monthly; const y0 = yb(acc), y1 = yb(acc + v); acc += v;
        svg2.append('rect').attr('x', xb(r.year)).attr('width', xb.bandwidth()).attr('y', y1 + 1).attr('height', Math.max(0, y0 - y1 - 2)).attr('fill', kColor(i)).attr('opacity', picked ? 1 : 0.6);
      });
      if (picked) svg2.append('rect').attr('x', xb(r.year) - 2).attr('width', xb.bandwidth() + 4).attr('y', mt - 2).attr('height', H2 - mb - mt + 4).attr('rx', 3).attr('fill', 'none').attr('stroke', 'var(--ink)').attr('stroke-width', 1.5);
      svg2.append('rect').attr('x', xb(r.year) - (xb.step() - xb.bandwidth()) / 2).attr('width', xb.step()).attr('y', mt).attr('height', H2 - mb - mt).attr('fill', 'transparent')
        .on('pointermove', (ev) => {
          const nodes = [el('b', null, `${r.year}${r.status === 'Partial year' ? ' (partial)' : ''} · take-home ${money(r.net_monthly)}`)];
          KITEMS.forEach(([k, label], i) => { const d = el('div'); const sw = el('span', 'swatch-sq'); sw.style.background = kColor(i); d.append(sw, `${kName(k, label)}: ${money(r[kField(k)])} (${Math.round((r[kField(k)] / r.net_monthly) * 100)}%)`); nodes.push(d); });
          showTip(ev, nodes);
        })
        .on('pointerleave', hideTip)
        .on('click', () => { K.year = r.year; $('#k-year').value = String(r.year); renderCanada(); });
    });
    // real left-over: renting vs buying
    const ser = [['left_after_rent', 'Renting a 1-bedroom', 0], ['left_after_mortgage', 'Buying the average home', 1]];
    $('#k-real-legend').replaceChildren(...ser.map(([, t, ci]) => swatchItem(t, col(ci))));
    const rbox = $('#k-real'); rbox.replaceChildren();
    const W3 = Math.max(300, rbox.clientWidth), H3 = 300, mr3 = 18;
    const y3 = d3.scaleLinear().domain([0, d3.max(rows, (r) => Math.max(real(r, 'left_after_rent'), real(r, 'left_after_mortgage')))]).nice().range([H3 - mb, mt]);
    const svg3 = d3.select(rbox).append('svg').attr('width', W3).attr('height', H3).attr('role', 'img').attr('aria-label', 'Money left each month in 2002 dollars, renting versus buying, 1990 to 2025');
    const ml3 = leftAxis(svg3, y3, W3, mr3, d3.format('$,.0f'), 5);
    const x3 = d3.scaleLinear().domain(d3.extent(rows, (r) => r.year)).range([ml3, W3 - mr3]);
    svg3.append('g').attr('transform', `translate(0,${H3 - mb})`).call(d3.axisBottom(x3).ticks(W3 < 520 ? 4 : 8).tickFormat(d3.format('d')).tickSizeOuter(0));
    [K.base, K.year].forEach((yr) => svg3.append('line').attr('x1', x3(yr)).attr('x2', x3(yr)).attr('y1', mt).attr('y2', H3 - mb).attr('stroke', 'var(--muted)').attr('stroke-dasharray', '3 3'));
    ser.forEach(([f, , ci]) => {
      svg3.append('path').datum(rows).attr('d', d3.line().x((r) => x3(r.year)).y((r) => y3(real(r, f)))).attr('fill', 'none').attr('stroke', col(ci)).attr('stroke-width', 2.2);
      [A, B].forEach((r) => svg3.append('circle').attr('cx', x3(r.year)).attr('cy', y3(real(r, f))).attr('r', 4).attr('fill', col(ci)).attr('stroke', 'var(--paper)').attr('stroke-width', 2));
    });
    const g3 = svg3.append('line').attr('y1', mt).attr('y2', H3 - mb).attr('stroke', 'var(--muted)').style('opacity', 0);
    svg3.append('rect').attr('x', ml3).attr('y', 0).attr('width', W3 - ml3 - mr3).attr('height', H3).attr('fill', 'transparent')
      .on('pointermove', (ev) => {
        const [mx] = d3.pointer(ev, svg3.node()); const yr = Math.round(x3.invert(mx)); const r = rows.find((z) => z.year === yr); if (!r) return;
        g3.attr('x1', x3(yr)).attr('x2', x3(yr)).style('opacity', 1);
        showTip(ev, [el('b', null, String(yr))].concat(ser.map(([f, label]) => el('div', null, `${label}: ${money(real(r, f))}`))));
      })
      .on('pointerleave', () => { g3.style('opacity', 0); hideTip(); });
  }
  function fillYears() {
    const ys = K.rows.map((r) => r.year).reverse();
    const mk = (sel, v) => { sel.replaceChildren(...ys.map((y) => new Option(y + (K.rows.find((r) => r.year === y).status === 'Partial year' ? ' (partial)' : ''), y))); sel.value = String(v); };
    mk($('#k-year'), K.year); mk($('#k-base'), K.base);
  }

  // ---------- wiring ----------
  function renderAll() { renderLede(); renderKeySummary(); renderMetrics(); renderBudget(); renderLong(); renderCanada(); }
  $('#c-country').addEventListener('change', (e) => { S.code = e.target.value; if (S.cmp === S.code) S.cmp = ''; writeHash(); fillPickers(); renderAll(); });
  $('#c-compare').addEventListener('change', (e) => { S.cmp = e.target.value; writeHash(); renderAll(); });
  window.addEventListener('hashchange', () => { if (!S.idx) return; readHash(); fillPickers(); renderAll(); });
  $('#k-year').addEventListener('change', (e) => { K.year = +e.target.value; renderCanada(); });
  $('#k-base').addEventListener('change', (e) => { K.base = +e.target.value; renderCanada(); });
  document.querySelectorAll('.toggle button').forEach((b) => b.addEventListener('click', () => {
    K.mode = b.dataset.mode;
    document.querySelectorAll('.toggle button').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    renderCanada();
  }));
  let lastW = window.innerWidth;
  window.addEventListener('resize', () => { if (Math.abs(window.innerWidth - lastW) < 30 || !S.idx) return; lastW = window.innerWidth; renderMetrics(); renderBudget(); renderLong(); renderCanada(); });
  $('#lv-metric').addEventListener('change', (e) => { S.lvMetric = e.target.value; renderLong(); });

  Promise.all([load('data/latest.json'), load('data/budget_world.json').catch(() => null), load('data/budget_canada.json').catch(() => null), load('data/annual.json').catch(() => null)]).then(([latest, budget, canada, annual]) => {
    S.annual = annual;
    S.idx = countryIndex(latest, budget);
    if (canada) { K.rows = canada.rows; K.year = d3.max(canada.rows, (r) => r.year); K.base = d3.min(canada.rows, (r) => r.year); fillYears(); }
    const when = new Date(latest.generated).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
    $('#updated').textContent = `${Object.values(S.idx).filter((c) => !c.aggregate).length} countries · figures checked ${when}`;
    readHash(); writeHash(); fillPickers(); renderAll();
  }).catch((e) => { console.error(e); $('#updated').textContent = 'The figures haven’t loaded. Check your connection and reopen the page.'; });
})();
