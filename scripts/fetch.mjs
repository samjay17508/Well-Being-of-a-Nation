// Pulls the latest official figures and writes data/latest.json and
// data/status.json. Runs on a schedule in GitHub Actions (see
// .github/workflows/update-data.yml). Node 20+, no dependencies.
//
//   node scripts/fetch.mjs            fetch live
//   MOCK_DIR=path node scripts/fetch.mjs   read saved responses instead (for tests)

import { readFile, writeFile } from 'node:fs/promises';
import { SERIES, ORDER } from './series.mjs';
import { worldPulse, worldBudget } from './world.mjs';
import { COUNTRIES } from './countries.mjs';

const ROOT = new URL('..', import.meta.url);
const path = (p) => new URL(p, ROOT);
const MOCK = process.env.MOCK_DIR;
const HISTORY = 25; // monthly points kept for sparklines

// ---------- HTTP ----------
async function get(url, opts = {}, mockName) {
  if (MOCK) return readFile(`${MOCK}/${mockName}`, 'utf8');
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { ...opts, headers: { 'User-Agent': 'wellbeing-app data updater', ...(opts.headers || {}) } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (attempt === 3) throw new Error(`${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

// ---------- providers: each returns {title, points:[{date:'YYYY-MM-DD', value:Number}] } ascending ----------
async function statcan(cfg) {
  const base = 'https://www150.statcan.gc.ca/t1/wds/rest';
  const body = (n) => JSON.stringify([{ vectorId: cfg.vector, latestN: n }]);
  const info = JSON.parse(await get(`${base}/getSeriesInfoFromVector`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ vectorId: cfg.vector }]) }, `statcan-info-${cfg.vector}.json`));
  const data = JSON.parse(await get(`${base}/getDataFromVectorsAndLatestNPeriods`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(HISTORY + 13) }, `statcan-data-${cfg.vector}.json`));
  if (info[0]?.status !== 'SUCCESS') throw new Error(`StatCan v${cfg.vector}: series info ${info[0]?.status}`);
  if (data[0]?.status !== 'SUCCESS') throw new Error(`StatCan v${cfg.vector}: data ${data[0]?.status}`);
  const title = info[0].object.SeriesTitleEn || '';
  const points = data[0].object.vectorDataPoint
    .filter((p) => p.value !== null && p.value !== '')
    .map((p) => ({ date: p.refPer.slice(0, 10), value: +p.value }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return { title, points };
}

async function boc(cfg) {
  const j = JSON.parse(await get(`https://www.bankofcanada.ca/valet/observations/${cfg.series}/json?recent=${HISTORY * 5}`, {}, `boc-${cfg.series}.json`));
  const s = j.seriesDetail?.[cfg.series];
  const title = `${s?.label || ''} ${s?.description || ''}`;
  const points = (j.observations || [])
    .filter((o) => o[cfg.series] && o[cfg.series].v !== '' && o[cfg.series].v != null)
    .map((o) => ({ date: o.d, value: +o[cfg.series].v }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return { title, points };
}

function parseFred(text, id) {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(',');
  if (header[1]?.trim() !== id) throw new Error(`FRED ${id}: unexpected column "${header[1]}"`);
  const points = lines.slice(1).map((l) => l.split(',')).filter(([, v]) => v && v !== '.' && !isNaN(+v)).map(([d, v]) => ({ date: d, value: +v }));
  return { title: id, points };
}
const fredCsv = (id) => get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${startDate()}`, {}, `fred-${id}.csv`);
function startDate() { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - 4); return d.toISOString().slice(0, 10); }

async function fred(cfg) { return parseFred(await fredCsv(cfg.id), cfg.id); }
async function fredRange(cfg) {
  const up = parseFred(await fredCsv(cfg.upper), cfg.upper);
  const lo = parseFred(await fredCsv(cfg.lower), cfg.lower);
  const lower = new Map(lo.points.map((p) => [p.date, p.value]));
  const points = up.points.filter((p) => lower.has(p.date)).map((p) => ({ date: p.date, value: (p.value + lower.get(p.date)) / 2, display: `${lower.get(p.date).toFixed(2)}–${p.value.toFixed(2)}%` }));
  return { title: `${cfg.upper} ${cfg.lower}`, points };
}

const PROVIDERS = { statcan, boc, fred, 'fred-range': fredRange };

// ---------- transforms ----------
const monthKey = (d) => d.slice(0, 7);
const fmtPeriod = (d, daily) => {
  const dt = new Date(d + 'T00:00:00Z');
  return daily
    ? dt.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : dt.toLocaleDateString('en-CA', { month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;

function monthly(points) {
  // last observation in each month
  const m = new Map();
  points.forEach((p) => m.set(monthKey(p.date), p));
  return [...m.values()];
}

function yoySeries(points) {
  const byMonth = new Map(monthly(points).map((p) => [monthKey(p.date), p.value]));
  const out = [];
  for (const [k, v] of byMonth) {
    const [y, mo] = k.split('-');
    const prev = byMonth.get(`${+y - 1}-${mo}`);
    if (prev) out.push({ date: `${k}-01`, value: round((v / prev - 1) * 100, 1) });
  }
  return out;
}

function build(cfg, raw) {
  const daily = cfg.provider === 'boc' || cfg.provider === 'fred-range' || cfg.id === 'MORTGAGE30US';
  let series = cfg.transform === 'yoy' ? yoySeries(raw.points) : raw.points;
  if (!series.length) throw new Error('no usable observations');
  const last = series[series.length - 1];
  const ageDays = (Date.now() - Date.parse(last.date + 'T00:00:00Z')) / 864e5;
  const maxAge = daily ? 45 : 150;
  if (ageDays > maxAge) throw new Error(`newest figure is from ${last.date}; the series may be discontinued`);
  let prior;
  let since = null;
  if (cfg.stepwise) {
    // policy rates: compare with the level before the most recent change,
    // and date the current level from the day it took effect
    let i = series.length - 2;
    while (i >= 0 && series[i].value === last.value) i--;
    prior = i >= 0 ? series[i] : null;
    since = series[i + 1].date;
  } else {
    prior = series[series.length - 2];
  }
  const history = (daily ? monthly(series) : series).slice(-HISTORY).map((p) => ({ date: p.date, value: round(p.value) }));
  return {
    label: cfg.label, pillar: cfg.pillar, unit: cfg.unit, better: cfg.better,
    value: round(last.value), display: last.display || null,
    period: since ? `Since ${fmtPeriod(since, true)}` : fmtPeriod(last.date, daily), date: since || last.date,
    prior_value: prior ? round(prior.value) : null, prior_period: prior ? fmtPeriod(prior.date, daily) : null,
    yoy_pct: null, source: cfg.source, source_url: cfg.source_url, history, mode: 'auto',
  };
}

function titleOk(cfg, title) {
  const t = title.toLowerCase();
  return cfg.expect.every((w) => t.includes(w.toLowerCase()));
}

// ---------- main ----------
async function main() {
  const prev = JSON.parse(await readFile(path('data/latest.json'), 'utf8'));
  const manual = JSON.parse(await readFile(path('data/manual.json'), 'utf8'));
  const out = { generated: new Date().toISOString(), countries: {} };
  const status = { generated: out.generated, ok: [], kept: [], problems: [] };

  const countries = [...new Set([...Object.keys(SERIES), ...Object.keys(manual.countries)])];
  for (const country of countries) {
    out.countries[country] = {};
    for (const id of ORDER) {
      const cfg = SERIES[country]?.[id];
      const hand = manual.countries[country]?.[id];
      if (cfg) {
        try {
          const raw = await PROVIDERS[cfg.provider](cfg);
          if (!titleOk(cfg, raw.title)) throw new Error(`title check failed: got "${raw.title.trim()}", expected words ${JSON.stringify(cfg.expect)}`);
          out.countries[country][id] = build(cfg, raw);
          status.ok.push(`${country}/${id}`);
          continue;
        } catch (e) {
          status.problems.push({ indicator: `${country}/${id}`, error: String(e.message || e) });
        }
      }
      if (hand) { out.countries[country][id] = { ...hand, mode: 'manual' }; continue; }
      // Nothing yet: the OECD/BIS figures below fill the gap if they can,
      // and failing that the last value shown is kept.
    }
  }

  // Many more countries from the OECD and the BIS. A country's own official
  // feeds (Canada, USA) and hand-kept figures always win over these.
  const world = await worldPulse(status);
  for (const [name, recs] of Object.entries(world)) {
    const mine = (out.countries[name] ||= {});
    for (const [id, rec] of Object.entries(recs)) if (!mine[id]) mine[id] = rec;
  }
  // Anything shown before that no feed supplied this time stays, marked as last known.
  for (const [name, recs] of Object.entries(prev.countries || {})) {
    for (const [id, rec] of Object.entries(recs)) {
      if (out.countries[name]?.[id]) continue;
      (out.countries[name] ||= {})[id] = { ...rec, mode: rec.mode === 'auto' ? 'stale' : rec.mode };
      status.kept.push(`${name}/${id}`);
    }
  }
  // Canada and USA first, then the rest alphabetically; indicators in screen order.
  const names = Object.keys(out.countries).sort((a, b) => (a === 'Canada' ? -1 : b === 'Canada' ? 1 : a === 'USA' ? -1 : b === 'USA' ? 1 : a.localeCompare(b)));
  out.countries = Object.fromEntries(names.map((n) => [n, Object.fromEntries(ORDER.filter((id) => out.countries[n][id]).map((id) => [id, out.countries[n][id]]))]));

  // Household budget shares are yearly figures: fetch them at most once a week
  // (or whenever the file is missing) to stay within the OECD's request limit.
  let budgetAge = Infinity;
  try { budgetAge = (Date.now() - Date.parse(JSON.parse(await readFile(path('data/budget_world.json'), 'utf8')).generated)) / 864e5; } catch (e) {}
  if (budgetAge > 7 || process.env.FORCE_BUDGET) {
    const budget = await worldBudget(status);
    if (budget) await writeFile(path('data/budget_world.json'), JSON.stringify(budget) + '\n');
  } else status.ok.push(`OECD household budget shares (kept, ${Math.floor(budgetAge)} days old)`);

  // Country codes by name, so pages can match these figures with the budget file.
  out.codes = Object.fromEntries(Object.entries(COUNTRIES).map(([code, c]) => [c.name, code]));
  await writeFile(path('data/latest.json'), JSON.stringify(out, null, 1) + '\n');
  await writeFile(path('data/status.json'), JSON.stringify(status, null, 1) + '\n');
  console.log(`ok: ${status.ok.length}  kept: ${status.kept.length}  problems: ${status.problems.length}`);
  status.problems.forEach((p) => console.log(`  ! ${p.indicator}: ${p.error}`));
}

main().catch((e) => { console.error(e); process.exit(1); });
