// Sample data for the proof of concept. Replace or extend it from the page (Screen 3, "Use your own data").
// Each row is one use of one item. particles = microplastic particles released in that use.
// Where a study did not report time, area or volume, the row says what was assumed.
window.SAMPLE_ROWS = [
  { item: 'Baby bottle, formula made at 25 °C', polymer: 'PP', use: 'hot-liquid', tempC: 25, minutes: 2, areaCm2: 150, particles: 150000,
    source: 'Li et al. 2020, Nature Food: about 0.6 million particles per litre. Assumes 250 mL per feed, 150 cm² wetted, 2 min.' },
  { item: 'Baby bottle, formula made at 70 °C', polymer: 'PP', use: 'hot-liquid', tempC: 70, minutes: 2, areaCm2: 150, particles: 4050000,
    source: 'Li et al. 2020, Nature Food: up to 16.2 million per litre. Same assumptions.' },
  { item: 'Baby bottle, water at 95 °C', polymer: 'PP', use: 'hot-liquid', tempC: 95, minutes: 2, areaCm2: 150, particles: 13750000,
    source: 'Li et al. 2020, Nature Food: up to 55 million per litre. Same assumptions.' },
  { item: 'Food container, microwaved 3 min', polymer: 'PP', use: 'microwave', tempC: 100, minutes: 3, areaCm2: 100, particles: 400000000,
    source: 'Hussain et al. 2023, Environ. Sci. Technol.: over 4 million microplastics per cm². Assumes 100 cm² in contact.' },
  { item: 'Plastic teabag, steeped at 95 °C', polymer: 'Nylon/PET', use: 'steeping', tempC: 95, minutes: 5, areaCm2: 72, particles: 11600000000,
    source: 'Hernandez et al. 2019, Environ. Sci. Technol.: 11.6 billion microplastics per teabag. Assumes 5 min, 72 cm².' },
  { item: 'Acrylic clothes, 6 kg wash', polymer: 'Acrylic', use: 'washing', tempC: 40, minutes: 60, areaCm2: 150000, particles: 728789,
    source: 'Napper & Thompson 2016, Marine Pollution Bulletin (30 to 40 °C washes). Assumes 60 min, about 15 m² of fabric.' },
  { item: 'Polyester clothes, 6 kg wash', polymer: 'Polyester', use: 'washing', tempC: 40, minutes: 60, areaCm2: 150000, particles: 496030,
    source: 'Napper & Thompson 2016. Same assumptions.' },
  { item: 'Polyester-cotton clothes, 6 kg wash', polymer: 'Polyester-cotton', use: 'washing', tempC: 40, minutes: 60, areaCm2: 150000, particles: 137951,
    source: 'Napper & Thompson 2016. Same assumptions.' },
];

window.USES = { 'hot-liquid': 'Hot drink or food in it', microwave: 'Microwaved', steeping: 'Steeped in hot water', washing: 'Machine washed' };

// Ridge regression on log10(particles per cm² per minute).
// Features: intercept, one-hot use, one-hot polymer, temperature. Use and polymer are penalised, the rest is not.
window.fitModel = function (rows) {
  const uses = [...new Set(rows.map(r => r.use))], polys = [...new Set(rows.map(r => r.polymer))];
  const names = ['base', ...uses.map(u => 'use:' + u), ...polys.map(p => 'polymer:' + p), 'per 10 °C'];
  const feat = (use, poly, t) => [1, ...uses.map(u => +(u === use)), ...polys.map(p => +(p === poly)), (t - 25) / 10];
  const X = rows.map(r => feat(r.use, r.polymer, r.tempC));
  const y = rows.map(r => Math.log10(r.particles / (r.areaCm2 * r.minutes)));
  const k = names.length, lam = 0.05;
  const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => X.reduce((s, x) => s + x[i] * x[j], 0) + (i === j && i > 0 && i < k - 1 ? lam : 0)));
  const b = Array.from({ length: k }, (_, i) => X.reduce((s, x, n) => s + x[i] * y[n], 0));
  // Gaussian elimination with partial pivoting
  for (let c = 0; c < k; c++) {
    let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    const d = A[c][c] || 1e-9;
    for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / d; for (let j = c; j < k; j++) A[r][j] -= f * A[c][j]; b[r] -= f * b[c]; }
  }
  const w = b.map((v, i) => v / (A[i][i] || 1e-9));
  const predLog = (use, poly, t) => feat(use, poly, t).reduce((s, v, i) => s + v * w[i], 0);
  const res = rows.map((r, n) => y[n] - predLog(r.use, r.polymer, r.tempC));
  const mean = y.reduce((a, b) => a + b, 0) / y.length;
  const r2 = 1 - res.reduce((s, e) => s + e * e, 0) / (y.reduce((s, v) => s + (v - mean) ** 2, 0) || 1);
  return {
    names, w, uses, polys, r2, n: rows.length,
    predict: ({ use, polymer, tempC, minutes, areaCm2 }) => 10 ** predLog(use, polymer, tempC) * areaCm2 * minutes,
  };
};

// Radon: 30 days of made-up hourly-averaged daily readings in Bq/m³.
window.sampleRadon = function () {
  const out = [], today = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const v = 92 + 28 * Math.sin(i / 4.3) + 14 * Math.sin(i * 1.7) + (i === 6 || i === 7 ? 70 : 0);
    out.push({ date: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), bq: Math.round(v), sample: true });
  }
  return out;
};
window.RADON = { who: 100, epa: 148 }; // WHO reference level; US EPA action level (4 pCi/L)

// Place profiles. mult = how much more often items get used than in a home of `people` people
// (illustrative sample values). Frequency scales with the number of people the user enters.
window.PLACES = {
  home: { name: 'Home kitchen', people: 4, peopleLabel: 'people in the household', mult: 1 },
  restaurant: { name: 'Restaurant kitchen', people: 150, peopleLabel: 'meals served a day', mult: 25 },
  hospital: { name: 'Hospital ward', people: 30, peopleLabel: 'patients on the ward', mult: 15 },
  school: { name: 'School canteen', people: 200, peopleLabel: 'pupils eating a day', mult: 30 },
  office: { name: 'Office kitchen', people: 25, peopleLabel: 'people in the office', mult: 6 },
  other: { name: 'Somewhere else', people: 4, peopleLabel: 'people using it', mult: 1 },
};
// Uses per week of one item in a home of 4, by kind of use (sample values).
window.BASE_WEEKLY = { 'hot-liquid': 14, microwave: 7, steeping: 14, washing: 3 };
