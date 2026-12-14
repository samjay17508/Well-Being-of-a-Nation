# Well-Being of a Nation

An installable web app (works on iPhone, Android and Mac, and offline) showing:

- **Monthly pulse** — inflation, jobs, housing and mood for Canada and the US, with real pay and a new-buyer mortgage payment.
- **Long view** — Canada 1990–2025 from `canada_wellbeing_1990_2025.xlsx`.

Plain HTML, CSS and JavaScript. When the site is built, d3 is downloaded from npm into `vendor/` and the app icons are drawn by `scripts/make_icons.py`, so neither is stored in the repository.

## How the figures update

`.github/workflows/update-data.yml` runs `scripts/fetch.mjs` every weekday at 15:17 UTC (after the 8:30 a.m. ET releases). It pulls:

| Country | Feed | Indicators |
|---|---|---|
| Canada | Statistics Canada Web Data Service | CPI, groceries, shelter, unemployment, wages |
| Canada | Bank of Canada Valet API | policy rate, posted 5-year mortgage rate |
| USA | FRED (St. Louis Fed) | CPI, food at home, shelter, unemployment, wages, Fed target range, Freddie Mac 30-year rate, U. of Michigan sentiment |

Before using a series, the updater checks the publisher's own title against `expect` in `scripts/series.mjs`. If a check or a download fails, the last good value stays on screen marked **Last known**, and the problem is listed in `data/status.json` and on the app's About tab.

Home prices, rents and Canadian consumer confidence have no free official feed. Edit them in `data/manual.json`; they show as **By hand**.

## Add a country

1. Add a block for it in `scripts/series.mjs` (same indicator ids).
2. Add any hand-kept indicators under its name in `data/manual.json`.
3. Optionally add its mortgage conventions to `MORTGAGE` in `app.js`.

The app picks the new country up automatically.

## Run it locally

```
npm pack d3@7.9.0 && tar -xzf d3-7.9.0.tgz package/dist/d3.min.js && mkdir -p vendor && mv package/dist/d3.min.js vendor/
pip install pillow && python3 scripts/make_icons.py icons
python3 -m http.server 8000      # open http://localhost:8000
node scripts/fetch.mjs           # refresh figures (needs internet)
```

## Publish (GitHub Pages)

The workflow also builds and publishes the site, so every run refreshes the figures and redeploys.

1. Settings › Pages › Build and deployment › Source: **GitHub Actions**.
2. Actions tab › “Update data and publish” › Run workflow.
