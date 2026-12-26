// Many-country figures from the OECD and the Bank for International Settlements.
//
//  worldPulse()  -> { [countryName]: { indicatorId: record } } for the monthly pulse
//  worldBudget() -> data for the household budget comparison page
//
// Every call goes to a public statistics service with no key. Each one is
// made once per run for all countries together, with a pause between them.

import { readFile } from 'node:fs/promises';
import { COUNTRIES } from './countries.mjs';

const MOCK = process.env.MOCK_DIR;
const OECD = 'https://sdmx.oecd.org/public/rest/data';
const HISTORY = 25;

// ---------- fetching and CSV ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getText(url, mockName) {
  if (MOCK) return readFile(`${MOCK}/${mockName}`, 'utf8');
  // The OECD limits how many requests it takes from one network address in a
  // given period, and answers 500 once that is used up. GitHub's machines share
  // addresses, so one patient retry is all that helps; more would use up the
  // allowance faster.
  const waits = [65000];
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'wellbeing-app data updater', Accept: 'text/csv, */*' } });
      if (res.status === 404) return ''; // the service's way of saying "no rows"
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (attempt >= waits.length) throw new Error(`${url.split('?')[0]}: ${e.message} (after ${waits.length + 1} tries)`);
      await sleep(waits[attempt]);
    }
  }
}

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

async function oecd(flow, key, params, mockName) {
  const url = `${OECD}/${flow}/${key}?format=csvfile&${params}`;
  const text = await getText(url, mockName);
  await sleep(MOCK ? 0 : 4000);
  return parseCsv(text).filter((r) => r.OBS_VALUE !== '' && r.OBS_VALUE != null && !isNaN(+r.OBS_VALUE));
}


// Large all-country queries are often refused (HTTP 500) when sent from
// GitHub's machines, so ask for a few countries at a time. A chunk that fails
// is reported; the call fails only if every chunk does.
const CODES = Object.keys(COUNTRIES);
async function oecdChunked(flow, keyFor, params, mockName, status, label, size = 8) {
  const rows = []; const errs = [];
  for (let i = 0; i < CODES.length; i += size) {
    const part = CODES.slice(i, i + size);
    try {
      const got = await oecd(flow, keyFor(part.join('+')), params, mockName);
      rows.push(...got.filter((r) => part.includes(r.REF_AREA)));
    } catch (e) { errs.push(`${part[0]}…: ${e.message || e}`); }
  }
  if (!rows.length) throw new Error(errs[0] || 'no rows');
  if (errs.length) status.problems.push({ indicator: `Some countries/${label}`, error: `${errs.length} of ${Math.ceil(CODES.length / size)} groups refused; first: ${errs[0]}` });
  return rows;
}
const yearsAgo = (n) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - n); return d.toISOString().slice(0, 7); };

// ---------- periods ----------
// '2026-11' (month), '2026-Q3' (quarter), '2026' (year) -> sortable date and label
function period(p) {
  let m;
  if ((m = /^(\d{4})-(\d{2})$/.exec(p))) return { date: `${p}-01`, label: new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' }), months: +m[1] * 12 + +m[2] };
  if ((m = /^(\d{4})-Q([1-4])$/.exec(p))) { const mo = String(m[2] * 3).padStart(2, '0'); return { date: `${m[1]}-${mo}-01`, label: `Q${m[2]} ${m[1]}`, months: +m[1] * 12 + m[2] * 3 }; }
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p))) return { date: p, label: new Date(`${p}T00:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }), months: +m[1] * 12 + +m[2] };
  if ((m = /^(\d{4})$/.exec(p))) return { date: `${p}-12-01`, label: p, months: +p * 12 + 12 };
  return null;
}
const nowMonths = () => { const d = new Date(); return d.getUTCFullYear() * 12 + d.getUTCMonth() + 1; };
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;

// Turn a list of {period, value} for one series into an app record.
function record(points, meta, { stepwise = false, maxAgeMonths = 8 } = {}) {
  const pts = points.map((p) => ({ ...period(p.period), value: +p.value, raw: p.period })).filter((p) => p.date).sort((a, b) => a.months - b.months);
  if (!pts.length) return null;
  const dp = meta.unit === '%' && !stepwise ? 1 : 2;
  const last = pts[pts.length - 1];
  if (nowMonths() - last.months > maxAgeMonths) return null; // stopped updating
  let prior, sinceLabel = null;
  if (stepwise) {
    let i = pts.length - 2;
    while (i >= 0 && pts[i].value === last.value) i--;
    prior = i >= 0 ? pts[i] : null;
    sinceLabel = `Since ${pts[i + 1].label}`;
  } else prior = pts[pts.length - 2] || null;
  return {
    label: meta.label, pillar: meta.pillar, unit: meta.unit, better: meta.better,
    value: round(last.value, dp), display: null, period: sinceLabel || last.label, date: last.date,
    prior_value: prior ? round(prior.value, dp) : null, prior_period: prior ? prior.label : null,
    yoy_pct: null, source: meta.source, source_url: meta.source_url,
    history: pts.slice(-HISTORY).map((p) => ({ date: p.date, value: round(p.value, dp) })), mode: 'auto',
  };
}

// group rows -> Map(code -> [{period, value}]) keeping only one series per country
function byCountry(rows, pick = () => true) {
  const m = new Map();
  rows.filter(pick).forEach((r) => {
    if (!COUNTRIES[r.REF_AREA]) return;
    if (!m.has(r.REF_AREA)) m.set(r.REF_AREA, []);
    m.get(r.REF_AREA).push({ period: r.TIME_PERIOD, value: r.OBS_VALUE, row: r });
  });
  return m;
}

// Prefer monthly over quarterly when a country has both.
function preferMonthly(list) {
  const monthly = list.filter((p) => /^\d{4}-\d{2}$/.test(p.period));
  return monthly.length ? monthly : list;
}

// ---------- monthly pulse ----------
const META = {
  cpi: { label: 'Headline inflation (12-month)', pillar: 'Cost of living', unit: '%', better: 'down', source: 'OECD consumer price indices', source_url: 'https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_PRICES%40DF_PRICES_ALL&df[ag]=OECD.SDD.TPS' },
  groceries: { label: 'Food inflation (12-month)', pillar: 'Cost of living', unit: '%', better: 'down', source: 'OECD consumer price indices, food and non-alcoholic beverages', source_url: 'https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_PRICES%40DF_PRICES_ALL&df[ag]=OECD.SDD.TPS' },
  shelter: { label: 'Rent inflation (12-month, CPI actual rentals)', pillar: 'Cost of living', unit: '%', better: 'down', source: 'OECD consumer price indices, actual rentals for housing', source_url: 'https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_PRICES%40DF_PRICES_ALL&df[ag]=OECD.SDD.TPS' },
  unemp: { label: 'Unemployment rate', pillar: 'Jobs and pay', unit: '%', better: 'down', source: 'OECD harmonised unemployment rates', source_url: 'https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_LFS%40DF_IALFS_UNE_M&df[ag]=OECD.SDD.TPS' },
  house_prices: { label: 'House price growth (12-month)', pillar: 'Housing and rates', unit: '%', better: 'down', source: 'OECD residential property prices', source_url: 'https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_RHPI_TARGET%40DF_RHPI_TARGET&df[ag]=OECD.SDD.TPS' },
  confidence: { label: 'Consumer confidence (OECD, 100 = long-run average)', pillar: 'Mood', unit: 'index', better: 'up', source: 'OECD consumer confidence index', source_url: 'https://data-explorer.oecd.org/vis?df[ds]=dsDisseminateFinalDMZ&df[id]=DSD_STES%40DF_CLI&df[ag]=OECD.SDD.STES' },
  policy: { label: 'Central bank policy rate', pillar: 'Housing and rates', unit: '%', better: 'down', source: 'Bank for International Settlements, central bank policy rates', source_url: 'https://data.bis.org/topics/CBPOL' },
};

export async function worldPulse(status) {
  const out = {};
  const put = (code, id, rec) => {
    if (!rec) return;
    const name = COUNTRIES[code].name;
    (out[name] ||= {})[id] = rec;
  };
  const attempt = async (what, fn) => {
    try { const n = await fn(); status.ok.push(`OECD/BIS ${what} (${n} countries)`); }
    catch (e) { status.problems.push({ indicator: `All countries/${what}`, error: String(e.message || e) }); }
  };

  await attempt('consumer prices', async () => {
    // Countries that have moved to the newer COICOP 2018 classification are
    // in a second dataset; for each country and item use whichever is newer.
    const key = '.M+Q.N.CPI.PA._T+CP01+CP041.N.GY';
    const params = `startPeriod=${yearsAgo(3)}`;
    let older = [], newer = [], errs = [];
    try { older = await oecd('OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL,1.0', key, params, 'oecd-cpi.csv'); } catch (e) { errs.push(e); }
    try { newer = await oecd('OECD.SDD.TPS,DSD_PRICES_COICOP2018@DF_PRICES_C2018_ALL,1.0', key, params, 'oecd-cpi2018.csv'); } catch (e) { errs.push(e); }
    if (errs.length === 2) throw errs[0];
    const ids = { _T: 'cpi', CP01: 'groceries', CP041: 'shelter' };
    let n = 0;
    for (const [exp, id] of Object.entries(ids)) {
      const a = byCountry(older, (r) => r.EXPENDITURE === exp), b = byCountry(newer, (r) => r.EXPENDITURE === exp);
      new Set([...a.keys(), ...b.keys()]).forEach((code) => {
        const recs = [a.get(code), b.get(code)].filter(Boolean).map((list) => record(preferMonthly(list), META[id], { maxAgeMonths: 8 })).filter(Boolean);
        if (!recs.length) return;
        recs.sort((x, y) => (x.date < y.date ? 1 : -1));
        put(code, id, recs[0]);
        if (id === 'cpi') n++;
      });
    }
    if (errs.length) status.problems.push({ indicator: 'All countries/consumer prices (one of two OECD price datasets)', error: String(errs[0].message || errs[0]) });
    return n;
  });

  await attempt('unemployment', async () => {
    const rows = await oecdChunked('OECD.SDD.TPS,DSD_LFS@DF_IALFS_UNE_M,1.0', (a) => `${a}.UNE_LF_M.PT_LF_SUB._Z.Y._T.Y_GE15._Z.M+Q`, `startPeriod=${yearsAgo(2)}`, 'oecd-unemp.csv', status, 'unemployment', 12);
    let n = 0;
    byCountry(rows).forEach((list, code) => { const rec = record(preferMonthly(list), META.unemp, { maxAgeMonths: 8 }); if (rec) { put(code, 'unemp', rec); n++; } });
    return n;
  });

  await attempt('house prices', async () => {
    const rows = await oecd('OECD.SDD.TPS,DSD_RHPI_TARGET@DF_RHPI_TARGET,1.1', 'COU..Q.RHPI.PA.N.GY..', `startPeriod=${yearsAgo(4)}`, 'oecd-rhpi.csv');
    let n = 0;
    byCountry(rows).forEach((list, code) => {
      // a country can publish several house price series; prefer all dwellings
      const score = (r) => (r.DWELLINGS === '_T' ? 2 : 0) + (r.VINTAGE === '_T' ? 1 : 0);
      const best = Math.max(...list.map((p) => score(p.row)));
      const keyOf = (r) => `${r.DWELLINGS}|${r.VINTAGE}`;
      const chosen = keyOf(list.find((p) => score(p.row) === best).row);
      const what = { '_T|_T': '', 'SINGLE_F|NEW': ', new single-family homes', 'SINGLE_F|_T': ', single-family homes', '_T|NEW': ', new homes', '_T|EXISTING': ', existing homes' }[chosen] ?? ', some dwelling types only';
      const meta = { ...META.house_prices, label: `House price growth (12-month${what})` };
      const rec = record(list.filter((p) => keyOf(p.row) === chosen), meta, { maxAgeMonths: 9 });
      if (rec) { put(code, 'house_prices', rec); n++; }
    });
    return n;
  });

  await attempt('consumer confidence', async () => {
    const rows = await oecd('OECD.SDD.STES,DSD_STES@DF_CLI,', '.M.CCICP.IX._Z.AA.IX._Z.H', `startPeriod=${yearsAgo(3)}`, 'oecd-cci.csv');
    let n = 0;
    byCountry(rows).forEach((list, code) => { const rec = record(list, META.confidence, { maxAgeMonths: 8 }); if (rec) { put(code, 'confidence', rec); n++; } });
    return n;
  });

  await attempt('policy rates', async () => {
    const start = yearsAgo(3);
    let text = '';
    const urls = [
      `https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/M.*?startPeriod=${start}&format=csv`,
      `https://stats.bis.org/api/v1/data/WS_CBPOL/M./all?startPeriod=${start}&format=csv`,
    ];
    let lastErr;
    for (const u of urls) {
      try { text = await getText(u, 'bis-cbpol.csv'); if (/REF_AREA/i.test(text.split('\n')[0] || '')) break; lastErr = new Error('unexpected answer'); text = ''; }
      catch (e) { lastErr = e; }
    }
    if (!text) throw lastErr || new Error('no data');
    const rows = parseCsv(text).filter((r) => r.OBS_VALUE !== '' && !isNaN(+r.OBS_VALUE));
    const byBis = new Map();
    rows.forEach((r) => { if (!byBis.has(r.REF_AREA)) byBis.set(r.REF_AREA, []); byBis.get(r.REF_AREA).push({ period: r.TIME_PERIOD, value: r.OBS_VALUE }); });
    let n = 0;
    Object.entries(COUNTRIES).forEach(([code, c]) => {
      const list = c.bis && byBis.get(c.bis);
      if (!list) return;
      const meta = c.bis === 'XM' ? { ...META.policy, source: 'European Central Bank policy rate, via the Bank for International Settlements' } : META.policy;
      const rec = record(list, meta, { stepwise: true, maxAgeMonths: 4 });
      if (rec) { put(code, 'policy', rec); n++; }
    });
    return n;
  });

  // Fill gaps from figures fetched through a home browser (data/oecd_seed.txt)
  // when the OECD refused GitHub's request. A seed series is used only if it is
  // newer than what came back live, and only while it is recent enough.
  try {
    const seed = parseSeed(await readFile(new URL('../data/oecd_seed.txt', import.meta.url), 'utf8'));
    const ids = { LFS: { '': 'unemp' }, CPI: { _T: 'cpi', CP01: 'groceries', CP041: 'shelter' } };
    let used = 0;
    for (const s of seed) {
      const id = ids[s.section]?.[s.item];
      if (!id || !COUNTRIES[s.area]) continue;
      const rec = record(s.points, { ...META[id], source: META[id].source + ' (saved Dec 26)' }, { maxAgeMonths: 8 });
      if (!rec) continue;
      const have = out[COUNTRIES[s.area].name]?.[id];
      if (have && have.date >= rec.date) continue;
      put(s.area, id, rec); used++;
    }
    if (used) status.ok.push(`OECD figures from the saved hand download (${used} series)`);
  } catch (e) { if (e.code !== 'ENOENT') status.problems.push({ indicator: 'All countries/saved OECD figures', error: String(e.message || e) }); }

  return out;
}

function parseSeed(text) {
  const out = []; let section = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^[A-Z]+$/.test(line)) { section = line; continue; }
    const [key, freq, first, vals] = line.split('|');
    const [area, item = ''] = key.split('/');
    const values = vals.split(',').map(Number);
    let y, k;
    if (freq === 'M') { [y, k] = first.split('-').map(Number); } else { y = +first.slice(0, 4); k = +first.slice(-1); }
    const points = values.map((value, i) => {
      if (freq === 'M') { const m = (k - 1 + i); return { period: `${y + Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, '0')}`, value }; }
      const q = (k - 1 + i); return { period: `${y + Math.floor(q / 4)}-Q${q % 4 + 1}`, value };
    });
    out.push({ section, area, item, points });
  }
  return out;
}

// ---------- household budget comparison ----------
// Shares of household gross disposable income spent on food, housing, health
// and transport, from the OECD national accounts, for every country and year
// available since 1995.
export async function worldBudget(status) {
  const start = 'startPeriod=2000';
  const cats = { CP01: 'food', CP04: 'housing', CP06: 'health', CP07: 'transport', _T: 'total' };
  const spend = {}; // code -> year -> {food,...,src}
  const add = (rows, src) => rows.forEach((r) => {
    if (!COUNTRIES[r.REF_AREA] || !cats[r.EXPENDITURE]) return;
    const y = (spend[r.REF_AREA] ||= {})[r.TIME_PERIOD] ||= {};
    const slot = (y[src] ||= {});
    slot[cats[r.EXPENDITURE]] = +r.OBS_VALUE * 10 ** (+r.UNIT_MULT || 0);
  });
  try {
    const spendKey = (a) => `A.${a}.S14..P31DC...CP01+CP04+CP06+CP07+_T.XDC.V.N.`;
    add(await oecdChunked('OECD.SDD.NAD,DSD_NAMAIN10@DF_TABLE5_T501,1.0', spendKey, start, 'oecd-t5.csv', status, 'household spending'), 'c1999');
    try {
      add(await oecdChunked('OECD.SDD.NAD,DSD_NAMAIN10@DF_TABLE5A_T501,2.0', spendKey, start, 'oecd-t5a.csv', status, 'household spending, newer classification'), 'c2018');
    } catch (e) {
      status.problems.push({ indicator: 'All countries/household spending, newer classification (latest years may be missing)', error: String(e.message || e) });
    }
    const inc = await oecdChunked('OECD.SDD.NAD,DSD_NASEC10@DF_TABLE14,1.1', (a) => `A.${a}.S1M..C.B6G...XDC....`, start, 'oecd-t14.csv', status, 'household income');
    const income = {};
    inc.forEach((r) => { if (COUNTRIES[r.REF_AREA]) (income[r.REF_AREA] ||= {})[r.TIME_PERIOD] = +r.OBS_VALUE * 10 ** (+r.UNIT_MULT || 0); });

    const countries = {};
    for (const [code, years] of Object.entries(spend)) {
      const ys = {};
      for (const [y, srcs] of Object.entries(years)) {
        const s = ['c2018', 'c1999'].map((k) => srcs[k]).find((v) => v && v.food && v.housing && v.health && v.transport && v.total);
        const inc = income[code]?.[y];
        if (!s || !inc) continue;
        const pct = (v) => Math.round((v / inc) * 1000) / 10;
        const four = s.food + s.housing + s.health + s.transport;
        ys[y] = { food: pct(s.food), housing: pct(s.housing), health: pct(s.health), transport: pct(s.transport), other: pct(s.total - four), saved: pct(inc - s.total) };
      }
      if (Object.keys(ys).length) countries[code] = { name: COUNTRIES[code].name, aggregate: !!COUNTRIES[code].aggregate, years: ys };
    }
    const n = Object.keys(countries).length;
    if (n < 10) throw new Error(`only ${n} countries had complete figures`);
    status.ok.push(`OECD household budget shares (${n} countries)`);
    return {
      generated: new Date().toISOString(),
      source: 'OECD national accounts: household final consumption expenditure by purpose (tables 5 and 5A, COICOP) and gross disposable income of households and non-profits serving households (table 14).',
      source_url: 'https://data-explorer.oecd.org/',
      countries,
    };
  } catch (e) {
    status.problems.push({ indicator: 'All countries/household budget shares', error: String(e.message || e) });
    return null;
  }
}
