// Which official series feed each indicator.
// Every series is checked against `expect` (words that must appear in the
// publisher's own title for it) before its numbers are used. If a check
// fails, the app keeps the last good value and lists the problem in
// data/status.json, so a wrong code can never put a wrong number on screen.
//
// A series whose newest figure is too old (more than ~5 months for monthly
// data, 6 weeks for daily or weekly data) is treated as discontinued.
//
// transform:
//   yoy   – 12-month % change of an index or level (inflation, wage growth)
//   level – the latest value as published (rates, unemployment, sentiment)

export const SERIES = {
  Canada: {
    cpi: {
      provider: 'statcan', vector: 41690973, transform: 'yoy',
      expect: ['all-items'],
      label: 'Headline inflation (12-month)', pillar: 'Cost of living', unit: '%', better: 'down',
      source: 'Statistics Canada CPI (table 18-10-0004)',
      source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000401',
    },
    groceries: {
      provider: 'statcan', vector: 41690975, transform: 'yoy',
      expect: ['food purchased from stores'],
      label: 'Grocery inflation (12-month)', pillar: 'Cost of living', unit: '%', better: 'down',
      source: 'Statistics Canada CPI, food purchased from stores',
      source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000401',
    },
    shelter: {
      provider: 'statcan', vector: 41691050, transform: 'yoy',
      expect: ['shelter'],
      label: 'Shelter inflation (12-month)', pillar: 'Cost of living', unit: '%', better: 'down',
      source: 'Statistics Canada CPI, shelter',
      source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810000401',
    },
    unemp: {
      provider: 'statcan', vector: 2062815, transform: 'level',
      expect: ['unemployment rate'],
      label: 'Unemployment rate', pillar: 'Jobs and pay', unit: '%', better: 'down',
      source: 'Statistics Canada Labour Force Survey (table 14-10-0287)',
      source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410028701',
    },
    wages: {
      provider: 'statcan', vector: 2132579, transform: 'yoy',
      expect: ['average hourly wage rate', 'total employees, all industries'],
      label: 'Average hourly wage growth (12-month)', pillar: 'Jobs and pay', unit: '%', better: 'up',
      source: 'Statistics Canada Labour Force Survey (table 14-10-0063)',
      source_url: 'https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410006301',
    },
    policy: {
      provider: 'boc', series: 'V39079', transform: 'level', stepwise: true,
      expect: ['overnight'],
      label: 'Central bank policy rate', pillar: 'Housing and rates', unit: '%', better: 'down',
      source: 'Bank of Canada target for the overnight rate',
      source_url: 'https://www.bankofcanada.ca/rates/interest-rates/canadian-interest-rates/',
    },
    mortgage: {
      provider: 'boc', series: 'V80691335', transform: 'level',
      expect: ['mortgage', '5-year'],
      label: 'Posted 5-year fixed mortgage rate', pillar: 'Housing and rates', unit: '%', better: 'down',
      source: 'Bank of Canada, chartered bank posted 5-year conventional mortgage rate',
      source_url: 'https://www.bankofcanada.ca/rates/banking-and-financial-statistics/posted-interest-rates-offered-by-chartered-banks/',
    },
  },
  USA: {
    cpi: {
      provider: 'fred', id: 'CPIAUCNS', transform: 'yoy', expect: ['CPIAUCNS'],
      label: 'Headline inflation (12-month)', pillar: 'Cost of living', unit: '%', better: 'down',
      source: 'BLS CPI-U all items (via FRED)', source_url: 'https://fred.stlouisfed.org/series/CPIAUCNS',
    },
    groceries: {
      provider: 'fred', id: 'CUUR0000SAF11', transform: 'yoy', expect: ['CUUR0000SAF11'],
      label: 'Grocery inflation (12-month)', pillar: 'Cost of living', unit: '%', better: 'down',
      source: 'BLS CPI-U food at home (via FRED)', source_url: 'https://fred.stlouisfed.org/series/CUUR0000SAF11',
    },
    shelter: {
      provider: 'fred', id: 'CUUR0000SAH1', transform: 'yoy', expect: ['CUUR0000SAH1'],
      label: 'Shelter inflation (12-month)', pillar: 'Cost of living', unit: '%', better: 'down',
      source: 'BLS CPI-U shelter (via FRED)', source_url: 'https://fred.stlouisfed.org/series/CUUR0000SAH1',
    },
    unemp: {
      provider: 'fred', id: 'UNRATE', transform: 'level', expect: ['UNRATE'],
      label: 'Unemployment rate', pillar: 'Jobs and pay', unit: '%', better: 'down',
      source: 'BLS Employment Situation (via FRED)', source_url: 'https://fred.stlouisfed.org/series/UNRATE',
    },
    wages: {
      provider: 'fred', id: 'CES0500000003', transform: 'yoy', expect: ['CES0500000003'],
      label: 'Average hourly wage growth (12-month)', pillar: 'Jobs and pay', unit: '%', better: 'up',
      source: 'BLS average hourly earnings, private (via FRED)', source_url: 'https://fred.stlouisfed.org/series/CES0500000003',
    },
    policy: {
      provider: 'fred-range', upper: 'DFEDTARU', lower: 'DFEDTARL', transform: 'level', stepwise: true,
      expect: ['DFEDTARU', 'DFEDTARL'],
      label: 'Central bank policy rate', pillar: 'Housing and rates', unit: '%', better: 'down',
      source: 'Federal Reserve target range, midpoint (via FRED)', source_url: 'https://fred.stlouisfed.org/series/DFEDTARU',
    },
    mortgage: {
      provider: 'fred', id: 'MORTGAGE30US', transform: 'level', expect: ['MORTGAGE30US'],
      label: 'Typical 30-year fixed mortgage rate', pillar: 'Housing and rates', unit: '%', better: 'down',
      source: 'Freddie Mac PMMS (via FRED)', source_url: 'https://fred.stlouisfed.org/series/MORTGAGE30US',
    },
    confidence: {
      provider: 'fred', id: 'UMCSENT', transform: 'level', expect: ['UMCSENT'],
      label: 'Consumer sentiment (U. of Michigan, 1966=100)', pillar: 'Mood', unit: 'index', better: 'up',
      source: 'University of Michigan Surveys of Consumers (via FRED)', source_url: 'https://fred.stlouisfed.org/series/UMCSENT',
    },
  },
};

// Order of indicators on screen.
export const ORDER = ['cpi', 'groceries', 'shelter', 'unemp', 'wages', 'policy', 'mortgage', 'home_price', 'house_prices', 'rent', 'confidence'];
