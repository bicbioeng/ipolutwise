import { MATERIALS, INDEX, materialOf, hexToRgb } from './materials.js';
{
// Photo first, then scan: no live feed, so a phone only does the heavy work once per picture.
const $ = i => document.getElementById(i);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RGB = MATERIALS.map(m => hexToRgb(m.color));
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const out = $('view');                     // <img> the person sees, long-press to save
const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
const overlay = document.createElement('canvas');

let ready = false, busy = false, photo = null, labels = [], labelMat = [];
let seg = null, opacity = 0.6, only = null, detail = 512, reqId = 0, pick = null, t0 = 0, timer = 0;
const files = {};

worker.onmessage = ({ data: d }) => {
  if (d.type === 'progress') {
    files[d.file] = [d.loaded, d.total];
    const [l, t] = Object.values(files).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
    $('prog').style.width = (100 * l / t).toFixed(1) + '%';
    $('status').textContent = `Downloading the scene model: ${(l / 1048576).toFixed(0)} of ${(t / 1048576).toFixed(0)} MB (first time only)`;
  } else if (d.type === 'ready') {
    labels = d.labels; labelMat = labels.map(l => INDEX[materialOf(l)]);
    ready = true; $('prog').style.width = '100%';
    $('status').textContent = photo ? 'Model ready.' : 'Model ready. Take a photo to start.';
    if (photo) scan();
  } else if (d.type === 'segmentation') {
    busy = false; clearInterval(timer); setButtons();
    if (d.id !== reqId) return;
    const n = d.width * d.height, mats = new Uint8Array(n);
    for (let i = 0; i < n; i++) mats[i] = d.map[i] === 0xffff ? INDEX.other : labelMat[d.map[i]];
    seg = { ...d, mats };
    $('status').textContent = `Scanned in ${(d.ms / 1000).toFixed(1)} s. Tap any area to see what it is.`;
    paintOverlay(); renderLegend(); draw(); renderPick();
  } else if (d.type === 'error') {
    busy = false; clearInterval(timer); setButtons();
    $('status').innerHTML = `<span class="err">${esc(d.stage)} failed: ${esc(d.message)}</span>`;
  }
};
worker.postMessage({ type: 'init' });

// ---------- photo in ----------
for (const id of ['shoot', 'pickfile']) $(id).onchange = e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const url = URL.createObjectURL(f), im = new Image();
  im.onload = () => {
    URL.revokeObjectURL(url);
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
    photo = document.createElement('canvas'); photo.width = Math.round(im.naturalWidth * k); photo.height = Math.round(im.naturalHeight * k);
    photo.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, photo.width, photo.height);
    seg = null; pick = null; only = null;
    $('empty').style.display = 'none'; out.style.display = 'block'; $('stage').classList.add('has');
    draw(); renderLegend(); renderPick(); scan();
  };
  im.onerror = () => { $('status').innerHTML = '<span class="err">That image could not be opened. Try a JPEG or PNG.</span>'; };
  im.src = url;
};

function scan() {
  if (!photo) return;
  if (!ready) { $('status').textContent = 'Photo ready. Waiting for the model to finish downloading…'; return; }
  busy = true; reqId++; setButtons();
  const k = Math.min(1, 1024 / Math.max(photo.width, photo.height)), s = document.createElement('canvas');
  s.width = Math.round(photo.width * k); s.height = Math.round(photo.height * k);
  const g = s.getContext('2d', { willReadFrequently: true }); g.drawImage(photo, 0, 0, s.width, s.height);
  const d = g.getImageData(0, 0, s.width, s.height);
  worker.postMessage({ type: 'segment', id: reqId, image: { data: d.data, width: d.width, height: d.height }, size: detail }, [d.data.buffer]);
  t0 = performance.now();
  const tick = () => { $('status').textContent = `Scanning materials… ${((performance.now() - t0) / 1000).toFixed(0)} s`; };
  tick(); clearInterval(timer); timer = setInterval(tick, 1000);
  draw();
}
function setButtons() { document.querySelectorAll('[data-detail]').forEach(b => b.disabled = busy); }

// ---------- controls ----------
$('op').oninput = e => { opacity = +e.target.value; paintOverlay(); draw(); };
for (const b of document.querySelectorAll('[data-detail]')) b.onclick = () => {
  detail = +b.dataset.detail;
  document.querySelectorAll('[data-detail]').forEach(x => x.setAttribute('aria-pressed', x === b));
  if (photo) scan();
};
$('legendOn').onchange = () => draw();

// ---------- drawing ----------
function paintOverlay() {
  if (!seg) return;
  const { width: W, height: H, mats } = seg;
  overlay.width = W; overlay.height = H;
  const g = overlay.getContext('2d'), im = g.createImageData(W, H), a = Math.round(opacity * 255);
  for (let i = 0; i < mats.length; i++) {
    const m = mats[i];
    if (m === INDEX.other || (only !== null && m !== only)) continue;
    const [r, gg, b] = RGB[m], j = i * 4; im.data[j] = r; im.data[j + 1] = gg; im.data[j + 2] = b; im.data[j + 3] = a;
  }
  g.putImageData(im, 0, 0);
}
function shares() {
  const n = new Array(MATERIALS.length).fill(0); if (!seg) return n;
  for (const m of seg.mats) n[m]++;
  return n.map(v => v / seg.mats.length);
}
const shown = s => MATERIALS.map((m, i) => i).filter(i => s[i] > 0.002 && i !== INDEX.other).sort((a, b) => s[b] - s[a]);
function draw() {
  if (!photo) return;
  const w = photo.width, h = photo.height;
  canvas.width = w; canvas.height = h;
  ctx.drawImage(photo, 0, 0);
  if (busy && !seg) { ctx.fillStyle = 'rgba(14,17,22,.35)'; ctx.fillRect(0, 0, w, h); }
  if (seg) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(overlay, 0, 0, w, h); }
  if (seg && $('legendOn').checked) drawLegendBox(shares());
  if (pick) {
    const r = Math.max(8, w / 80); ctx.lineWidth = r / 2.5; ctx.strokeStyle = '#fff'; ctx.fillStyle = '#0e1116';
    ctx.beginPath(); ctx.arc(pick.x * w, pick.y * h, r, 0, 7); ctx.fill(); ctx.stroke();
  }
  out.src = canvas.toDataURL('image/jpeg', 0.9);
}
function drawLegendBox(s) {
  const rows = shown(s).filter(i => s[i] >= 0.005); if (!rows.length) return;
  const W = canvas.width, fs = Math.max(14, Math.min(W, canvas.height) / 26), pad = fs * .9, lh = fs * 1.6;
  ctx.font = `500 ${fs}px Figtree,system-ui,sans-serif`;
  const tw = Math.max(...rows.map(i => ctx.measureText(`${MATERIALS[i].name}  ${(s[i] * 100).toFixed(0)}%`).width), ctx.measureText('Material classification').width * 1.15);
  const bw = tw + pad * 2.6 + fs, bh = pad * 2 + lh * (rows.length + 1) - fs * .3, bx = W - bw - pad, by = pad;
  ctx.fillStyle = 'rgba(255,255,255,.94)'; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, fs * .6); ctx.fill();
  ctx.fillStyle = '#0e1116'; ctx.font = `800 ${fs * 1.05}px Figtree,system-ui,sans-serif`; ctx.fillText('Material classification', bx + pad, by + pad + fs * .9);
  ctx.font = `500 ${fs}px Figtree,system-ui,sans-serif`;
  rows.forEach((i, k) => {
    const y = by + pad + lh * (k + 1) + fs * .7;
    ctx.fillStyle = MATERIALS[i].color; ctx.fillRect(bx + pad, y - fs * .85, fs, fs);
    ctx.fillStyle = '#0e1116'; ctx.fillText(`${MATERIALS[i].name}  ${(s[i] * 100).toFixed(0)}%`, bx + pad * 1.6 + fs, y);
  });
}

// ---------- legend list ----------
function renderLegend() {
  const s = shares(), rows = shown(s);
  $('legend').innerHTML = rows.length ? rows.map(i => {
    const m = MATERIALS[i], pct = (s[i] * 100).toFixed(s[i] < 0.1 ? 1 : 0);
    return `<li><button data-m="${i}" aria-pressed="${only === i}"><span class="sw" style="background:${m.color}"></span><span class="nm"><b>${m.name}</b><small>${m.hint}</small></span><span class="pc">${pct}%</span><span class="bar"><i style="width:${(s[i] * 100).toFixed(1)}%;background:${m.color}"></i></span></button></li>`;
  }).join('') : '<li class="muted">Take a photo to see the breakdown. Tap a material to show only that one.</li>';
  $('summary').innerHTML = seg ? `<b>${(s[INDEX.plastic] * 100).toFixed(0)}%</b> of this photo is plastic and <b>${(s[INDEX.fabric] * 100).toFixed(0)}%</b> is fabric, the two main microplastic sources at home.` : '';
}
$('legend').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const i = +b.dataset.m; only = only === i ? null : i;
  paintOverlay(); renderLegend(); draw();
});

// ---------- tap a region ----------
out.addEventListener('click', e => {
  if (!photo) return;
  const r = out.getBoundingClientRect();
  pick = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  renderPick(); draw();
  if (matchMedia('(max-width:860px)').matches) $('pick').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
function renderPick() {
  const el = $('pick');
  if (!pick || !seg) { el.innerHTML = '<h2>Tap any area</h2><p class="muted">See what the model thinks it is and which material that means.</p>'; return; }
  const gx = Math.min(seg.width - 1, Math.floor(pick.x * seg.width)), gy = Math.min(seg.height - 1, Math.floor(pick.y * seg.height)), i = gy * seg.width + gx;
  const cls = seg.map[i], m = MATERIALS[seg.mats[i]], name = cls === 0xffff ? 'unrecognised area' : labels[cls].split(',')[0];
  el.innerHTML = `<p class="muted">The model sees</p><h3>${esc(name)}</h3>
    <p class="mat"><span class="sw" style="background:${m.color}"></span><b>${m.name}</b></p>
    ${m.risk ? `<p class="muted">${esc(m.risk)}</p>` : ''}<p class="muted">Model confidence here: ${Math.round(seg.conf[i] / 2.55)}%.</p>`;
}
}
