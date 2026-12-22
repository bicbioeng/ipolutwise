{
// ---------- materials (colours follow the reference legend) ----------
const MATS = [
  { id: 'wood',    name: 'Wood',               color: '#ff8a1f', risk: 'Low. Varnish or laminate can shed a little.' },
  { id: 'metal',   name: 'Metal',              color: '#4a6fa5', risk: 'Low. Painted or coated metal can shed coating.' },
  { id: 'plastic', name: 'Plastic',            color: '#9b3df5', risk: 'High. Sheds microplastics with heat, scratching and age.' },
  { id: 'glass',   name: 'Glass',              color: '#22d3e6', risk: 'None. A good swap for plastic containers.' },
  { id: 'fabric',  name: 'Fabric / textile',   color: '#5be04a', risk: 'Medium. Synthetic fabric sheds fibres when rubbed or washed.' },
  { id: 'paper',   name: 'Paper / cardboard',  color: '#ffe11a', risk: 'Low, unless plastic-coated (cups, glossy boxes).' },
  { id: 'wall',    name: 'Painted wall',       color: '#ff8fc8', risk: 'Low. Acrylic paint can flake as it ages.' },
  { id: 'ceiling', name: 'Ceiling tile / light', color: '#cfc4f0', risk: 'Low.' },
  { id: 'stone',   name: 'Stone / ceramic',    color: '#9aa0a6', risk: 'None.' },
  { id: 'plant',   name: 'Living plant',       color: '#0a9a5a', risk: 'None.' },
  { id: 'food',    name: 'Food',               color: '#ff4d3d', risk: 'Check what it is stored in.' },
  { id: 'other',   name: 'Other',              color: '#5f6670', risk: 'People, pets, screens showing images, or unclear.' },
];
const MI = Object.fromEntries(MATS.map((m, i) => [m.id, i]));
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const RGB = MATS.map(m => rgb(m.color));

const $ = id => document.getElementById(id);
const stage = $('stage'), view = $('view'), tip = $('tip');
let tier = 'default', photo = null, result = null, only = -1, busyTimer = 0;

// ---------- Claude ----------
const samplePromise = (window.claude?.use ? window.claude.use('sample') : Promise.resolve(null)).catch(() => null);

const PROMPT = `You are a material segmentation model. Look at the photo and outline every visible surface, then name the material it is made of, judging from how it looks (texture, sheen, edges), not just what the object usually is. A metal desk is metal even though most desks are wood.

Materials (use exactly these ids): wood, metal, plastic, glass, fabric, paper, wall (painted wall or drywall), ceiling (ceiling tiles and light fixtures), stone (stone, tile, ceramic, concrete), plant (living plants), food, other (people, pets, screens' displayed image, unclear). Carpet, rugs, upholstery, curtains and clothes are fabric. Laminate flooring is plastic unless it clearly looks like real wood. Foam and synthetic rubber count as plastic.

Return JSON only, no prose:
{"regions":[{"label":"short name, e.g. desk top","material":"wood","polymer":"","conf":0.8,"points":[[x,y],...]}]}

Rules:
- Coordinates are integers from 0 to 1000: x across the image width, y down the image height. (0,0) is the top-left corner.
- Cover the whole image. List large background surfaces first (walls, floor, ceiling, windows), then furniture, then small objects. Later regions are drawn on top of earlier ones.
- Each polygon has 4 to 24 points that trace the outline tightly. Use more points for curved or irregular shapes.
- Give 12 to 40 regions. Give separate regions for things made of different materials, e.g. a chair's fabric seat and its metal legs.
- label names the actual item, e.g. "food container", "kettle", "sofa cushion", "carpet".
- For plastic and fabric regions, polymer is your best guess of the plastic: PP, PE, PET, PS, PVC, Nylon, Polyester, Acrylic, Polyester-cotton, or "" if you can't tell. Leave it "" for other materials.
- conf is how sure you are of the material, 0 to 1.`;

async function askClaude(blob, isLive) {
  const sample = await samplePromise;
  if (!sample) throw { code: 'no_sample' };
  const out = await sample.json(PROMPT, { images: [blob], modelTier: tier, live: !!isLive });
  const regions = (out && Array.isArray(out.regions) ? out.regions : []).filter(r =>
    r && Array.isArray(r.points) && r.points.length >= 3 && r.material in MI);
  if (!regions.length) throw { code: 'empty' };
  return regions;
}

// ---------- image helpers ----------
async function loadPhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
  return { canvas: c, blob, w: c.width, h: c.height };
}

function workSize(w, h) { const s = Math.min(1, 480 / Math.max(w, h)); return [Math.round(w * s), Math.round(h * s)]; }

// Rasterise Claude's polygons: per-pixel index into regions (+1), 0 = none.
function rasterise(regions, W, H) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = false;
  const area = p => { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a / 2); };
  const order = regions.map((r, i) => i).sort((a, b) => area(regions[b].points) - area(regions[a].points));
  for (const i of order) {
    const id = i + 1;
    g.fillStyle = `rgb(${id & 255},${(id >> 8) & 255},0)`;
    g.beginPath();
    regions[i].points.forEach(([x, y], k) => { const px = x / 1000 * W, py = y / 1000 * H; k ? g.lineTo(px, py) : g.moveTo(px, py); });
    g.closePath(); g.fill();
  }
  const d = g.getImageData(0, 0, W, H).data, m = new Uint16Array(W * H);
  // antialiased edges give in-between colours: only accept exact ids
  for (let p = 0, q = 0; p < m.length; p++, q += 4) { const id = d[q] | (d[q + 1] << 8); m[p] = id <= regions.length && d[q + 3] === 255 ? id : 0; }
  return m;
}

// SLIC superpixels in CIELab.
function slic(img, W, H, K = 600, compact = 12, iters = 8) {
  const N = W * H, L = new Float32Array(N), A = new Float32Array(N), B = new Float32Array(N);
  const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const lin = v => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
  const LUT = new Float32Array(256); for (let i = 0; i < 256; i++) LUT[i] = lin(i);
  for (let p = 0, q = 0; p < N; p++, q += 4) {
    const r = LUT[img[q]], g = LUT[img[q + 1]], b = LUT[img[q + 2]];
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
    L[p] = 116 * y - 16; A[p] = 500 * (x - y); B[p] = 200 * (y - z);
  }
  const S = Math.max(4, Math.round(Math.sqrt(N / K)));
  const C = [];
  for (let y = S >> 1; y < H; y += S) for (let x = S >> 1; x < W; x += S) { const p = y * W + x; C.push([L[p], A[p], B[p], x, y]); }
  const lab = new Int32Array(N).fill(-1), dist = new Float32Array(N), m2 = (compact / S) ** 2;
  for (let it = 0; it < iters; it++) {
    dist.fill(Infinity);
    C.forEach(([l, a, b, cx, cy], k) => {
      const x0 = Math.max(0, Math.floor(cx - S)), x1 = Math.min(W, Math.ceil(cx + S)), y0 = Math.max(0, Math.floor(cy - S)), y1 = Math.min(H, Math.ceil(cy + S));
      for (let y = y0; y < y1; y++) for (let x = x0, p = y * W + x0; x < x1; x++, p++) {
        const dl = L[p] - l, da = A[p] - a, db = B[p] - b, dx = x - cx, dy = y - cy;
        const d = dl * dl + da * da + db * db + m2 * (dx * dx + dy * dy);
        if (d < dist[p]) { dist[p] = d; lab[p] = k; }
      }
    });
    const acc = C.map(() => [0, 0, 0, 0, 0, 0]);
    for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p++) { const s = acc[lab[p]]; if (!s) continue; s[0] += L[p]; s[1] += A[p]; s[2] += B[p]; s[3] += x; s[4] += y; s[5]++; }
    acc.forEach((s, k) => { if (s[5]) C[k] = [s[0] / s[5], s[1] / s[5], s[2] / s[5], s[3] / s[5], s[4] / s[5]]; });
  }
  return { lab, n: C.length };
}

// Each superpixel takes the region most of its pixels fall in.
function snap(raw, sp, R) {
  const { lab, n } = sp, votes = new Map(), best = new Int32Array(n);
  for (let p = 0; p < raw.length; p++) { const key = lab[p] * (R + 1) + raw[p]; votes.set(key, (votes.get(key) || 0) + 1); }
  const top = new Int32Array(n);
  for (const [key, v] of votes) { const s = Math.floor(key / (R + 1)), r = key % (R + 1); if (v > top[s]) { top[s] = v; best[s] = r; } }
  const out = new Uint16Array(raw.length);
  for (let p = 0; p < raw.length; p++) out[p] = best[lab[p]];
  return out;
}

// ---------- drawing ----------
function makeOverlay() {
  const { regions, map, W, H } = result;
  const op = $('op').value / 100;
  const ov = document.createElement('canvas'); ov.width = W; ov.height = H;
  const og = ov.getContext('2d'), id = og.createImageData(W, H), d = id.data;
  for (let p = 0, q = 0; p < map.length; p++, q += 4) {
    const r = map[p]; if (!r) continue;
    const mi = MI[regions[r - 1].material];
    if (only >= 0 && mi !== only) continue;
    const c = RGB[mi]; d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2];
    const x = p % W, y = (p / W) | 0;
    const edge = (x && map[p - 1] !== r) || (y && map[p - W] !== r);
    d[q + 3] = edge ? 255 : Math.round(op * 255);
    if (edge) { d[q] *= .55; d[q + 1] *= .55; d[q + 2] *= .55; }
  }
  og.putImageData(id, 0, 0);
  return ov;
}
function compose() {
  if (!result) return;
  if (live) return drawLiveOverlay();
  const { canvas, w, h } = photo, ov = makeOverlay();
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const g = out.getContext('2d');
  g.drawImage(canvas, 0, 0);
  g.imageSmoothingEnabled = true;
  g.drawImage(ov, 0, 0, w, h);
  view.src = out.toDataURL('image/jpeg', 0.9);
}

function stats() {
  const { regions, map } = result, n = new Array(MATS.length).fill(0);
  let tot = 0;
  for (let p = 0; p < map.length; p++) if (map[p]) { n[MI[regions[map[p] - 1].material]]++; tot++; }
  return n.map((c, i) => ({ i, pct: tot ? 100 * c / tot : 0 })).filter(s => s.pct >= 0.3).sort((a, b) => b.pct - a.pct);
}

function renderLegend() {
  const s = stats(), ul = $('legend');
  ul.textContent = '';
  for (const { i, pct } of s) {
    const m = MATS[i], li = document.createElement('li'), b = document.createElement('button');
    b.setAttribute('aria-pressed', only === i);
    b.innerHTML = `<span class="sw" style="background:${m.color}"></span><span class="nm"></span><span class="pc">${pct.toFixed(pct < 10 ? 1 : 0)}%</span><span class="b"><i style="width:${pct}%;background:${m.color}"></i></span>`;
    b.querySelector('.nm').textContent = m.name;
    b.addEventListener('click', () => { only = only === i ? -1 : i; renderLegend(); compose(); });
    li.append(b); ul.append(li);
  }
  const get = id => s.find(x => x.i === MI[id])?.pct || 0;
  const pl = get('plastic'), fa = get('fabric');
  $('summary').innerHTML = `Plastic covers <b>${pl.toFixed(1)}%</b> of the photo and fabric <b>${fa.toFixed(1)}%</b>. ${pl + fa > 25 ? 'That is a lot of surface that can shed microplastics.' : 'Not much surface here that sheds microplastics.'}${only >= 0 ? ' Showing one material. Tap it again to show all.' : ' Tap a material to show it alone.'}`;
}

function showPick(ev) {
  if (!result) return;
  const r = view.getBoundingClientRect();
  const x = Math.floor((ev.clientX - r.left) / r.width * result.W), y = Math.floor((ev.clientY - r.top) / r.height * result.H);
  if (x < 0 || y < 0 || x >= result.W || y >= result.H) return;
  const id = result.map[y * result.W + x], box = $('pick');
  box.textContent = '';
  const k = document.createElement('div'); k.className = 'k';
  const p = document.createElement('p'), p2 = document.createElement('p');
  if (!id) { k.textContent = 'Not labelled'; p.textContent = 'Claude did not outline this spot.'; tip.textContent = 'Not labelled'; }
  else {
    const reg = result.regions[id - 1], m = MATS[MI[reg.material]];
    k.textContent = `${reg.label || m.name}: ${m.name.toLowerCase()}`;
    p.textContent = `Microplastic relevance: ${m.risk}`;
    if (typeof reg.conf === 'number') p2.textContent = `Claude is ${Math.round(reg.conf * 100)}% sure of the material.`;
    tip.textContent = `${reg.label || ''} · ${m.name}`;
  }
  box.append(k, p, p2);
  if (id && ['plastic', 'fabric'].includes(result.regions[id - 1].material)) {
    const reg = result.regions[id - 1], b = document.createElement('button');
    b.className = 'pri'; b.textContent = 'Estimate what this sheds';
    b.addEventListener('click', () => useItem(reg.label || reg.material, reg.material, reg.polymer));
    box.append(b);
  }
  const sr = stage.getBoundingClientRect();
  tip.style.display = 'block';
  tip.style.left = Math.min(ev.clientX - sr.left + 10, sr.width - 250) + 'px';
  tip.style.top = Math.max(ev.clientY - sr.top - 40, 6) + 'px';
  clearTimeout(showPick.t); showPick.t = setTimeout(() => tip.style.display = 'none', 2500);
}

// Plastic and fabric regions, biggest first, as candidates for screen 2.
function useItem(label, material, polymer) { window.dispatchEvent(new CustomEvent('ms:item', { detail: { label, material, polymer } })); }
function renderItems() {
  const { regions, map } = result, n = new Array(regions.length + 1).fill(0);
  for (let p = 0; p < map.length; p++) n[map[p]]++;
  const seen = new Map();
  regions.forEach((r, i) => {
    if (!['plastic', 'fabric'].includes(r.material) || !n[i + 1]) return;
    const key = (r.label || r.material).toLowerCase() + '|' + r.material;
    const e = seen.get(key) || { label: r.label || MATS[MI[r.material]].name, material: r.material, polymer: r.polymer || '', px: 0 };
    e.px += n[i + 1]; seen.set(key, e);
  });
  const list = [...seen.values()].sort((a, b) => b.px - a.px).slice(0, 8), ul = $('items');
  const total = map.length;
  window.dispatchEvent(new CustomEvent('ms:scanned', { detail: list.map(it => ({ label: it.label, material: it.material, polymer: it.polymer, share: it.px / total })) }));
  ul.textContent = '';
  if (!list.length) { const li = document.createElement('li'); li.className = 'note'; li.style.display = 'block'; li.textContent = 'No plastic or fabric found in this photo.'; ul.append(li); return; }
  for (const it of list) {
    const li = document.createElement('li'), sw = document.createElement('span'), nm = document.createElement('span'), b = document.createElement('button');
    sw.className = 'sw'; sw.style.background = MATS[MI[it.material]].color;
    nm.textContent = `${it.label} (${it.material})`;
    b.className = 'sec'; b.textContent = 'Estimate'; b.addEventListener('click', () => useItem(it.label, it.material, it.polymer));
    li.append(sw, nm, b); ul.append(li);
  }
}

// ---------- flow ----------
function busy(on, msg) {
  $('busy').classList.toggle('on', on);
  clearInterval(busyTimer);
  if (!on) return;
  const t0 = Date.now(), bar = $('bbar');
  $('bmsg').textContent = msg;
  busyTimer = setInterval(() => {
    const s = (Date.now() - t0) / 1000;
    bar.style.width = Math.min(92, 100 * (1 - Math.exp(-s / (tier === 'complex' ? 30 : 14)))) + '%';
    $('bmsg').textContent = `${msg} ${Math.round(s)} s`;
  }, 250);
}

async function scan() {
  if (!photo) return;
  $('again').disabled = true;
  result = null; only = -1; $('pick').innerHTML = '<div class="k">Tap the photo</div><p>Tap any area of the result to see what it is and what it\'s made of.</p>';
  busy(true, 'Claude is outlining surfaces…');
  try {
    result = await analyse(photo, false, () => { $('bmsg').textContent = 'Snapping to edges…'; });
    compose(); renderLegend(); renderItems();
    $('bbar').style.width = '100%';
  } catch (e) {
    showError(e);
  } finally { busy(false); $('again').disabled = false; }
}

// Claude outlines the surfaces, then the outlines are snapped to the photo's edges.
async function analyse(ph, isLive, onSnap) {
  const regions = await askClaude(ph.blob, isLive);
  onSnap?.();
  await new Promise(r => setTimeout(r, 30));
  const [W, H] = workSize(ph.w, ph.h);
  const sc = document.createElement('canvas'); sc.width = W; sc.height = H;
  const sg = sc.getContext('2d', { willReadFrequently: true }); sg.drawImage(ph.canvas, 0, 0, W, H);
  const raw = rasterise(regions, W, H);
  const map = snap(raw, slic(sg.getImageData(0, 0, W, H).data, W, H), regions.length);
  return { regions, map, W, H };
}

function showError(e) {
    const msg = {
      no_sample: 'This needs Claude. Open the page on claude.ai or in the Claude app.',
      no_key: 'The server has no working Claude API key yet. Add one to its settings and restart it.',
      api_error: 'Could not reach Claude. Check your connection and tap Scan again.',
      refused: 'Claude declined to analyse this photo. Try another one.',
      not_granted: 'Claude access was not allowed. Tap Scan again and allow it to scan.',
      rate_limited: 'Claude is busy or your limit is reached. Wait a minute, then tap Scan again.',
      empty: 'Claude did not find any surfaces. Try a brighter or wider photo.',
      invalid_json: 'Claude gave an answer the page could not read. Tap Scan again.',
    }[e?.code] || `Something went wrong${e?.message ? ': ' + e.message : ''}. Tap Scan again.`;
    $('summary').innerHTML = ''; const sp = document.createElement('span'); sp.className = 'err'; sp.textContent = msg; $('summary').append(sp);
    console.log('scan error', e);
}

// ---------- live camera ----------
// Re-scans the camera view one frame at a time: the next frame is taken when the last answer is back.
// Capped so a forgotten live view doesn't keep calling Claude.
const LIVE_MAX_SCANS = 15, LIVE_MAX_MS = 3 * 60 * 1000, LIVE_GAP_MS = 1000;
let live = null;
const video = $('liveVideo'), liveOv = $('liveOv');
function liveStatus(t) { $('liveMsg').textContent = t; }
function drawLiveOverlay() {
  if (!live || !result) return;
  const ov = makeOverlay();
  liveOv.width = ov.width; liveOv.height = ov.height;
  liveOv.getContext('2d').drawImage(ov, 0, 0);
}
function grabFrame() {
  const vw = video.videoWidth, vh = video.videoHeight, s = Math.min(1, 1024 / Math.max(vw, vh));
  const c = document.createElement('canvas'); c.width = Math.round(vw * s); c.height = Math.round(vh * s);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(blob => r({ canvas: c, blob, w: c.width, h: c.height }), 'image/jpeg', 0.85));
}
async function startLive() {
  if (live) return;
  if (!navigator.mediaDevices?.getUserMedia) { $('summary').textContent = 'This browser cannot open the camera here. Use Take photo instead.'; return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }); }
  catch (e) { $('summary').textContent = e?.name === 'NotAllowedError' ? 'Camera access was blocked. Allow the camera for this site, or use Take photo.' : 'The camera could not be opened. Use Take photo instead.'; return; }
  live = { stream, count: 0, t0: Date.now(), timer: 0 };
  video.srcObject = stream; await video.play().catch(() => {});
  result = null; only = -1; liveOv.width = liveOv.width;
  stage.classList.add('live'); stage.classList.remove('has');
  $('legend').textContent = ''; $('summary').textContent = 'Live: scanning what the camera sees. Hold the phone steady.';
  $('liveBtn').disabled = true; $('again').disabled = true;
  liveTick();
}
async function liveTick() {
  if (!live) return;
  if (live.count >= LIVE_MAX_SCANS || Date.now() - live.t0 > LIVE_MAX_MS) { freezeLive('Live view paused after ' + live.count + ' scans. The last view is kept.'); return; }
  if (!video.videoWidth) { live.timer = setTimeout(liveTick, 300); return; }
  const ph = await grabFrame(), n = live.count + 1;
  liveStatus(`Scan ${n} of ${LIVE_MAX_SCANS}: Claude is looking…`);
  try {
    const r = await analyse(ph, true);
    if (!live) return;
    photo = ph; result = r;
    drawLiveOverlay(); renderLegend(); renderItems();
    liveStatus(`Scan ${n} of ${LIVE_MAX_SCANS} done. Next one starting…`);
  } catch (e) {
    if (!live) return;
    showError(e);
    if (['rate_limited', 'no_key', 'no_sample', 'not_granted'].includes(e?.code)) { stopLive(); return; }
  }
  if (!live) return;
  live.count++;
  live.timer = setTimeout(liveTick, LIVE_GAP_MS);
}
function endStream() {
  if (!live) return;
  clearTimeout(live.timer);
  live.stream.getTracks().forEach(t => t.stop());
  video.srcObject = null; live = null;
  stage.classList.remove('live'); $('liveBtn').disabled = false; $('again').disabled = !photo;
}
// Keep the last scanned frame as the photo, so the next steps use it.
function freezeLive(note) {
  endStream();
  if (photo && result) { view.src = ''; stage.classList.add('has'); compose(); }
  if (note) $('summary').textContent = note;
  else if (result) renderLegend();
}
function stopLive() { endStream(); if (photo && result) { stage.classList.add('has'); compose(); } }
document.addEventListener('visibilitychange', () => { if (document.hidden && live) freezeLive('Live view paused because the app went into the background.'); });
addEventListener('hashchange', () => { if (live && location.hash !== '#detect') freezeLive(); });
$('liveBtn').addEventListener('click', startLive);
$('liveFreeze').addEventListener('click', () => freezeLive());
$('liveStop').addEventListener('click', stopLive);

async function onFile(ev) {
  const file = ev.target.files?.[0]; ev.target.value = '';
  if (!file) return;
  endStream();
  try { photo = await loadPhoto(file); }
  catch { $('summary').textContent = 'That photo could not be opened. Try a JPEG or PNG.'; return; }
  view.src = photo.canvas.toDataURL('image/jpeg', 0.9);
  stage.classList.add('has');
  $('legend').textContent = ''; $('summary').textContent = 'Scanning…';
  scan();
}

$('shoot').addEventListener('change', onFile);
$('pickfile').addEventListener('change', onFile);
$('again').addEventListener('click', scan);
$('op').addEventListener('input', compose);
view.addEventListener('click', showPick);
const setTier = t => { tier = t; $('mFast').setAttribute('aria-pressed', t === 'default'); $('mCare').setAttribute('aria-pressed', t === 'complex'); };
$('mFast').addEventListener('click', () => setTier('default'));
$('mCare').addEventListener('click', () => setTier('complex'));
samplePromise.then(s => { if (!s) $('note').textContent = 'Open this page on claude.ai or in the Claude app so Claude can scan your photos.'; });
window.MS = { MATS, samplePromise, rasterise, slic, snap };
}
