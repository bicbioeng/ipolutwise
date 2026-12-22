{
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('ipw.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ipw.' + k, JSON.stringify(v)); } catch {} },
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => {
  if (!isFinite(n)) return '–';
  const u = [[1e12, ' trillion'], [1e9, ' billion'], [1e6, ' million'], [1e3, ' thousand']];
  for (const [v, w] of u) if (n >= v) return (n / v).toFixed(n / v < 10 ? 1 : 0) + w;
  return Math.round(n).toString();
};

// ---------- routing ----------
const SCREENS = ['detect', 'variables', 'estimate', 'home'];
function route() {
  let s = SCREENS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'detect';
  if (s !== 'detect' && !detected.length) { s = 'detect'; history.replaceState(null, '', '#detect'); }
  SCREENS.forEach(id => $(id).hidden = id !== s);
  const at = SCREENS.indexOf(s);
  document.querySelectorAll('nav .st').forEach(a => {
    const i = SCREENS.indexOf(a.dataset.s);
    a.classList.toggle('done', i < at);
    i === at ? a.setAttribute('aria-current', 'step') : a.removeAttribute('aria-current');
  });
  if (s === 'variables') renderPlaceItems();
  if (s === 'estimate') estimate();
  if (s === 'home') home();
  window.scrollTo(0, 0);
}
const go = s => { if (location.hash === '#' + s) route(); else location.hash = s; };
addEventListener('hashchange', route);
document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', () => {
  const i = SCREENS.indexOf(location.hash.slice(1));
  go(SCREENS[Math.max(0, i - 1)]);
}));

// ---------- place ----------
let placeKey = store.get('place', 'home');
if (!window.PLACES[placeKey]) placeKey = 'home';
const place = () => window.PLACES[placeKey];
const people = () => Math.max(1, +$('people').value || place().people);
const scale = () => people() / place().people;
function renderPlace() {
  $('placeChips').innerHTML = Object.entries(window.PLACES).map(([k, p]) => `<button type="button" role="radio" aria-checked="${k === placeKey}" data-k="${k}">${esc(p.name)}</button>`).join('');
  $('peopleLabel').textContent = place().peopleLabel;
}
$('placeChips').addEventListener('click', e => {
  const k = e.target.closest('button')?.dataset.k; if (!k) return;
  placeKey = k; store.set('place', k); $('people').value = place().people; renderPlace();
});
$('people').addEventListener('change', () => store.set('people', +$('people').value));
$('people').value = store.get('people', null) || place().people;
renderPlace();
// Items found in the photo: the only items the estimate uses.
let detected = [], cur = -1;
const freqFor = use => Math.round((window.BASE_WEEKLY[use] || 7) * place().mult * scale() * 10) / 10;
function saveCur() { if (cur >= 0 && detected[cur]) detected[cur].vars = readVars(); }
function select(i) { saveCur(); cur = i; setVars(detected[i].vars); renderPlaceItems(); }
function renderPlaceItems() {
  $('placeItems').innerHTML = detected.map((d, i) => `<button type="button" aria-pressed="${i === cur}" data-i="${i}">${esc(d.vars.item)}</button>`).join('');
}
$('placeItems').addEventListener('click', e => {
  const i = e.target.closest('button')?.dataset.i; if (i != null) select(+i);
});
$('toVars').addEventListener('click', () => {
  if (!detected.length) {
    $('items').innerHTML = '<li class="err" style="display:block">' + (stageHasPhoto() ? 'No plastic or fabric was found in this photo. Try a photo with plastic items in it.' : 'Take a photo first. The estimate uses only the materials found in it.') + '</li>';
    $('items').scrollIntoView({ block: 'center' });
    return;
  }
  if (cur < 0) select(0);
  go('variables');
});
const stageHasPhoto = () => $('stage').classList.contains('has');

// ---------- model ----------
let rows = store.get('rows', null) || window.SAMPLE_ROWS;
let model = window.fitModel(rows);
const POLYS = ['PP', 'PE', 'PET', 'Nylon', 'PS', 'PVC', 'Acrylic', 'Polyester', 'Polyester-cotton', 'Other'];
const polyKey = p => (p === 'PET' || p === 'Nylon') && model.polys.includes('Nylon/PET') ? 'Nylon/PET' : p;
const SIZES = [['Cup or mug', 150], ['Baby bottle', 150], ['Food box', 100], ['Teabag', 72], ['Kettle', 400], ['Chopping board', 600], ['Load of clothes', 150000], ['Custom', 0]];

function fillSelects() {
  $('vPoly').innerHTML = POLYS.map(p => `<option>${esc(p)}</option>`).join('');
  $('vUse').innerHTML = model.uses.map(u => `<option value="${esc(u)}">${esc(window.USES[u] || u)}</option>`).join('');
  $('vSize').innerHTML = SIZES.map(([n, a]) => `<option value="${a}">${esc(n)}${a ? ` (${a.toLocaleString()} cm²)` : ''}</option>`).join('');
}
fillSelects();

const PRESETS = [
  [/bottle|feeding/i, 'hot-liquid', 70, 2, 150],
  [/cup|mug|tumbler/i, 'hot-liquid', 85, 10, 150],
  [/tea ?bag/i, 'steeping', 95, 5, 72],
  [/kettle/i, 'hot-liquid', 100, 5, 400],
  [/container|box|tub|lunch|tupperware|bowl|plate/i, 'microwave', 100, 3, 100],
  [/cloth|shirt|jacket|fleece|sock|towel|textile|curtain|blanket|sofa|cushion|carpet|rug|jumper|sweater|trousers|jeans/i, 'washing', 40, 60, 150000],
];
function setVars(v) {
  $('vItem').value = v.item; $('vPoly').value = v.polymer; $('vUse').value = model.uses.includes(v.use) ? v.use : model.uses[0];
  $('vTemp').value = v.tempC; $('vMin').value = v.minutes; $('vArea').value = v.areaCm2; $('vFreq').value = v.freq;
  syncVars();
}
function syncVars() {
  $('vTempOut').textContent = $('vTemp').value + ' °C';
  const a = +$('vArea').value, m = SIZES.find(([, s]) => s === a);
  $('vSize').value = m ? m[1] : 0;
  $('vPolyNote').textContent = model.polys.includes(polyKey($('vPoly').value)) ? '' : 'No sample data for this plastic yet, so the model treats it as average.';
}
function readVars() {
  return { item: $('vItem').value.trim() || 'Plastic item', polymer: $('vPoly').value, use: $('vUse').value, tempC: +$('vTemp').value,
    minutes: Math.max(0.5, +$('vMin').value || 1), areaCm2: Math.max(1, +$('vArea').value || 1), freq: Math.max(0, +$('vFreq').value || 0) };
}
$('vars').addEventListener('input', e => { if (e.target.id === 'vSize' && +e.target.value) $('vArea').value = e.target.value; syncVars(); });
$('vars').addEventListener('submit', e => e.preventDefault());
setVars({ item: '', polymer: 'PP', use: 'microwave', tempC: 100, minutes: 3, areaCm2: 100, freq: 7 });

function varsFor({ label, material, polymer }) {
  const p = PRESETS.find(([re]) => re.test(label)) || (material === 'fabric' ? PRESETS[5] : [null, 'hot-liquid', 60, 5, 150]);
  const poly = POLYS.includes(polymer) ? polymer : material === 'fabric' ? 'Polyester' : 'PP';
  return { item: label.charAt(0).toUpperCase() + label.slice(1), polymer: poly, use: p[1], tempC: p[2], minutes: p[3], areaCm2: p[4], freq: freqFor(p[1]) };
}
window.addEventListener('ms:scanned', e => {
  detected = e.detail.map(d => ({ ...d, vars: varsFor(d) })); cur = -1;
  store.set('items', []);
});
window.addEventListener('ms:item', e => {
  const i = detected.findIndex(d => d.label === e.detail.label && d.material === e.detail.material);
  if (i < 0) return;
  select(i); go('variables');
});
$('toEst').addEventListener('click', () => go('estimate'));

// ---------- estimate ----------
let last = null;
function logBars(el, list) {
  const max = Math.max(...list.map(r => Math.log10(Math.max(r.v, 1))));
  el.innerHTML = list.map(r => `<div class="r${r.me ? ' me' : ''}"><span>${esc(r.label)}</span><span class="t"><i style="width:${Math.max(2, 100 * Math.log10(Math.max(r.v, 1)) / max)}%"></i></span><span>${fmt(r.v)}</span></div>`).join('');
}
function estimate() {
  const v = readVars(), q = { ...v, polymer: polyKey(v.polymer) };
  const per = model.predict(q), cold = model.predict({ ...q, tempC: 25 });
  last = { ...v, per, week: per * v.freq };
  $('eTitle').textContent = v.item;
  $('eSub').textContent = `${v.polymer}, ${(window.USES[v.use] || v.use).toLowerCase()}, ${v.tempC} °C for ${v.minutes} min, ${v.areaCm2.toLocaleString()} cm², ${v.freq} times a week.`;
  $('ePer').textContent = fmt(per);
  $('eWeek').textContent = fmt(per * v.freq);
  $('eYear').textContent = fmt(per * v.freq * 52);
  $('eTemp').textContent = v.tempC > 25 ? fmt(cold) : 'already cool';
  // everything plastic or fabric found in the photo, each with its own variables
  saveCur();
  const P = place();
  const list = detected.map((d, i) => ({ label: d.vars.item, v: model.predict({ ...d.vars, polymer: polyKey(d.vars.polymer) }) * d.vars.freq, me: i === cur }));
  const tot = list.reduce((a, r) => a + r.v, 0);
  $('ePlaceSub').textContent = `${detected.length} plastic or fabric item${detected.length === 1 ? '' : 's'} found in your photo, in a ${P.name.toLowerCase()} with ${people()} ${P.peopleLabel}. Items you haven't adjusted use typical settings for their kind; how often they're used is a sample value for this kind of place.`;
  $('ePlaceWeek').textContent = fmt(tot); $('ePlacePerson').textContent = fmt(tot / people());
  logBars($('ePlaceBars'), list.sort((a, b) => b.v - a.v));
  logBars($('eHeat'), [25, 50, 75, 100].map(t => ({ label: `${t} °C`, v: model.predict({ ...q, tempC: t }), me: Math.abs(t - v.tempC) < 12.5 })));
  logBars($('eCmp'), [{ label: 'Your item', v: per, me: true }, ...rows.map(r => ({ label: r.item, v: r.particles }))].sort((a, b) => b.v - a.v));
  const tips = [];
  if (v.use === 'microwave') tips.push('Heat food in a glass or ceramic dish, then put leftovers back in the box once cool.');
  if (v.use === 'hot-liquid' && v.tempC > 40) tips.push('Heat liquids in glass or steel, and let them cool before they go into plastic.');
  if (v.use === 'steeping') tips.push('Use loose-leaf tea or paper teabags.');
  if (v.use === 'washing') tips.push('Wash at 30 °C with full loads, use a fibre-catching bag or filter, and choose natural fibres when you replace clothes.');
  if (v.tempC > 25) tips.push(`Using it at 25 °C would cut this to about ${fmt(cold)} per use, ${Math.round(per / Math.max(cold, 1))} times fewer.`);
  tips.push('Replace plastic that is scratched, cloudy or worn: damaged surfaces shed more.');
  $('eTips').innerHTML = tips.map(t => `<li>${esc(t)}</li>`).join('');
  $('eModel').textContent = `Ridge regression on log particles per cm² per minute, trained on ${model.n} rows. It fits the training rows with R² = ${model.r2.toFixed(2)}, but ${model.n} rows are far too few to trust beyond rough comparisons. Add your own data below.`;
  $('eCoef').innerHTML = '<tr><th>Feature</th><th>Effect</th></tr>' + model.names.map((n, i) => i ? `<tr><td>${esc(n)}</td><td class="n">×${(10 ** model.w[i]).toPrecision(2)}</td></tr>` : '').join('');
  $('dCount').textContent = rows.length;
  $('dTable').innerHTML = '<thead><tr><th>Item</th><th>Plastic</th><th>°C</th><th>Particles</th><th>Source</th></tr></thead><tbody>' +
    rows.map(r => `<tr><td>${esc(r.item)}</td><td>${esc(r.polymer)}</td><td class="n">${esc(r.tempC)}</td><td class="n">${fmt(r.particles)}</td><td>${esc(r.source || '')}</td></tr>`).join('') + '</tbody>';
  if (!$('dCsv').value) $('dCsv').value = toCsv(rows);
}
const COLS = ['item', 'polymer', 'use', 'tempC', 'minutes', 'areaCm2', 'particles', 'source'];
const toCsv = rs => [COLS.join(','), ...rs.map(r => COLS.map(c => /[",]/.test(String(r[c] ?? '')) ? `"${String(r[c]).replace(/"/g, '""')}"` : r[c] ?? '').join(','))].join('\n');
function parseCsv(t) {
  const lines = t.trim().split(/\r?\n/).filter(Boolean), split = l => { const o = []; let c = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"' && l[i + 1] === '"') { c += '"'; i++; } else if (ch === '"') q = false; else c += ch; } else if (ch === '"') q = true; else if (ch === ',') { o.push(c); c = ''; } else c += ch; } o.push(c); return o.map(s => s.trim()); };
  const head = split(lines[0]);
  if (COLS.slice(0, 7).some(c => !head.includes(c))) throw new Error('The first line must name the columns: ' + COLS.join(', '));
  return lines.slice(1).map((l, n) => {
    const cells = split(l), r = Object.fromEntries(head.map((h, i) => [h, cells[i]]));
    for (const k of ['tempC', 'minutes', 'areaCm2', 'particles']) { r[k] = +r[k]; if (!(r[k] > 0 || (k === 'tempC' && r[k] === 0))) throw new Error(`Row ${n + 2}: ${k} must be a positive number.`); }
    return r;
  });
}
$('dApply').addEventListener('click', () => {
  try {
    const rs = parseCsv($('dCsv').value);
    if (rs.length < 3) throw new Error('Add at least 3 rows.');
    rows = rs; model = window.fitModel(rows); store.set('rows', rows);
    const keep = readVars(); fillSelects(); setVars(keep);
    $('dMsg').textContent = `Retrained on ${rows.length} rows.`; estimate();
  } catch (e) { $('dMsg').textContent = e.message; }
});
$('dReset').addEventListener('click', () => {
  rows = window.SAMPLE_ROWS; model = window.fitModel(rows); store.set('rows', null);
  const keep = readVars(); fillSelects(); setVars(keep);
  $('dCsv').value = toCsv(rows); $('dMsg').textContent = 'Back to the sample data.'; estimate();
});
$('toHome').addEventListener('click', () => {
  saveCur();
  store.set('items', detected.map(d => { const per = model.predict({ ...d.vars, polymer: polyKey(d.vars.polymer) }); return { item: d.vars.item, per, week: per * d.vars.freq }; }));
  go('home');
});

// ---------- home ----------
let radon = store.get('radon', null) || window.sampleRadon();
function radonStatus() {
  const vals = radon.map(r => r.bq), avg = vals.reduce((a, b) => a + b, 0) / vals.length, now = vals[vals.length - 1];
  const spikes = vals.filter(v => v >= window.RADON.epa).length;
  let level = 'ok', flag = 'Below WHO level', msg = `The 30-day average is under the WHO reference level of ${window.RADON.who} Bq/m³.`;
  if (avg >= window.RADON.epa) { level = 'bad'; flag = 'Get a professional test'; msg = `The 30-day average is above the US EPA action level of ${window.RADON.epa} Bq/m³ (4 pCi/L). Book a professional radon test and ask about mitigation.`; }
  else if (avg >= window.RADON.who) { level = 'warn'; flag = 'Above WHO level'; msg = `The 30-day average is above the WHO reference level of ${window.RADON.who} Bq/m³. Keep measuring for 3 months, and get a professional test if it stays there.`; }
  if (spikes && level === 'ok') msg += ` ${spikes} day${spikes > 1 ? 's' : ''} went above ${window.RADON.epa}. Short spikes are common; the long-term average is what counts.`;
  return { avg, now, level, flag, msg };
}
function drawRadon() {
  const svg = $('radonChart'), W = svg.clientWidth || 320, H = 180, pad = { l: 34, r: 8, t: 10, b: 22 };
  const vals = radon.map(r => r.bq), max = Math.max(200, ...vals) * 1.1;
  const x = i => pad.l + i * (W - pad.l - pad.r) / Math.max(1, vals.length - 1), y = v => H - pad.b - v / max * (H - pad.t - pad.b);
  const line = (v, c, t) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="${c}" stroke-dasharray="4 4"/><text x="${W - pad.r}" y="${y(v) - 4}" text-anchor="end" font-size="11" fill="${c}">${t}</text>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = [0, 100, 200].filter(v => v < max).map(v => `<text x="${pad.l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity=".6">${v}</text>`).join('') +
    line(window.RADON.who, '#d98a00', 'WHO 100') + line(window.RADON.epa, '#e5484d', 'EPA 148') +
    `<polyline fill="none" stroke="#9b3df5" stroke-width="2.5" points="${vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>` +
    `<circle cx="${x(vals.length - 1)}" cy="${y(vals[vals.length - 1])}" r="4" fill="#9b3df5"/>` +
    `<text x="${pad.l}" y="${H - 6}" font-size="11" fill="currentColor" opacity=".6">${esc(radon[0].date)}</text><text x="${W - pad.r}" y="${H - 6}" text-anchor="end" font-size="11" fill="currentColor" opacity=".6">${esc(radon[radon.length - 1].date)}</text>`;
}
const chartObs = new ResizeObserver(() => { if (!$('home').hidden) drawRadon(); });
chartObs.observe($('radonChart'));

const ARCH = [
  ['Sense', 'Screen 1', [['Phone camera', 'on'], ['Radon sensor', 'sample'], ['Quantum sensor', 'tbd'], ['Your inputs', 'on']]],
  ['Identify', 'Screen 1', [['Material map by Claude vision', 'on'], ['Item and plastic type', 'on']]],
  ['Describe', 'Screen 2', [['Temperature', 'on'], ['Time', 'on'], ['Contact area', 'on'], ['How often', 'on']]],
  ['Estimate', 'Screen 3', [['Microplastic release regression', 'sample'], ['Radon trend and flags', 'on'], ['Quantum model', 'tbd']]],
  ['Act', 'Screen 4', [['Home dashboard', 'on'], ['Tips', 'on'], ['Chat helper', 'on'], ['Alerts', 'tbd']]],
  ['Data', 'All', [['Published studies', 'sample'], ['Your readings, on this device', 'on']]],
];
$('arch').innerHTML = ARCH.map(([n, s, chips]) => `<div class="layer"><div><b>${n}</b><div class="note">${s}</div></div><div class="chips">${chips.map(([c, st]) => `<span class="${st === 'on' ? 'on' : ''}">${esc(c)}${st === 'sample' ? ' · sample' : st === 'tbd' ? ' · later' : ''}</span>`).join('')}</div></div>`).join('');

function home() {
  $('hTitle').textContent = `Overview: ${place().name.toLowerCase()}`;
  const items = store.get('items', []), tot = items.reduce((s, i) => s + i.week, 0);
  $('hMpWeek').textContent = fmt(tot); $('hMpN').textContent = items.length;
  if (items.length) logBars($('hMpList'), items.map(i => ({ label: i.item, v: i.week })).sort((a, b) => b.v - a.v));
  else $('hMpList').innerHTML = '<p class="note">No items yet. Scan a photo and estimate an item to add it here.</p>';
  const r = radonStatus();
  $('hRnNow').textContent = r.now; $('hRnAvg').textContent = Math.round(r.avg);
  $('hRnFlag').textContent = r.flag; $('hRnFlag').className = 'pill ' + r.level;
  $('hRnMsg').textContent = r.msg + (radon.some(x => x.sample) ? ' Includes sample readings.' : '');
  drawRadon();
  const tips = [];
  if (r.level !== 'ok') tips.push(r.level === 'bad' ? 'Book a professional radon test.' : 'Keep the radon sensor running for 3 months to get a reliable average.');
  const top = [...items].sort((a, b) => b.week - a.week)[0];
  if (top) tips.push(`${top.item} is your biggest microplastic source. Open it in Estimate to see what would cut it.`);
  tips.push('Air rooms for 10 minutes a day: it lowers radon and indoor dust, where microfibres collect.');
  tips.push('Vacuum with a HEPA filter and dust with a damp cloth.');
  $('hTips').innerHTML = tips.map(t => `<li>${esc(t)}</li>`).join('');
}
$('hMpClear').addEventListener('click', () => { store.set('items', []); home(); });
$('hAnother').addEventListener('click', () => go('variables'));
$('restart').addEventListener('click', () => { store.set('items', []); detected = []; cur = -1; go('detect'); });
$('rnForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = +$('rnIn').value; if (!(v >= 0)) return;
  radon = [...radon.slice(-29), { date: new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), bq: Math.round(v) }];
  store.set('radon', radon); $('rnIn').value = ''; home();
});
$('rnReset').addEventListener('click', () => { radon = window.sampleRadon(); store.set('radon', null); home(); });

// ---------- chat ----------
const chat = [];
function say(text, me) { const p = document.createElement('p'); if (me) p.className = 'me'; p.textContent = text; $('chatLog').append(p); $('chatLog').scrollTop = 1e9; return p; }
$('chatForm').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('chatIn').value.trim(); if (!q) return;
  const sample = await window.MS?.samplePromise;
  say(q, true); $('chatIn').value = '';
  if (!sample) { say('The chat needs Claude. Open this page on claude.ai or in the Claude app.'); return; }
  const r = radonStatus(), items = store.get('items', []);
  const ctx = `You are the helper inside iPolutWise, a household pollution app. Answer in 2 to 5 short sentences of plain language. Be careful with health claims: say when evidence is limited, and suggest a professional for radon above action levels. Place: ${place().name}, ${people()} ${place().peopleLabel}. Dashboard now: radon latest ${r.now} Bq/m³, 30-day average ${Math.round(r.avg)} Bq/m³ (WHO reference 100, US EPA action level 148)${radon.some(x => x.sample) ? ', partly sample data' : ''}. Microplastic estimates (order of magnitude, from a regression on a few published studies): ${items.length ? items.map(i => `${i.item}: ${fmt(i.per)} particles per use, ${fmt(i.week)} per week`).join('; ') : 'none yet'}. Quantum sensing: not set up.`;
  chat.push({ role: 'user', content: q });
  const msgs = [{ role: 'user', content: ctx + '\n\nQuestion: ' + chat[0].content }, ...chat.slice(1)];
  const p = say('Thinking…'); $('chatGo').disabled = true;
  try {
    const out = await sample(msgs, { modelTier: 'default', cache: false, onText: ({ text }) => { p.textContent = text; } });
    p.textContent = out.text; chat.push({ role: 'assistant', content: out.text });
  } catch (err) {
    chat.pop();
    p.textContent = err?.code === 'rate_limited' ? 'Claude is busy. Wait a minute and ask again.' : err?.code === 'not_granted' ? 'Claude access was not allowed.' : 'Something went wrong. Ask again.';
    p.className = 'err';
  } finally { $('chatGo').disabled = false; }
});

route();
}
