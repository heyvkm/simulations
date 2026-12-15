'use strict';
const D_CM = 1.8678e-4;
const D_NM = D_CM * 1e7;
const SCREEN_HALF_CM = 30;
const L_MIN = 10, L_MAX = 40;

const $ = id => document.getElementById(id);
const st = {
  laser: false, grating: false, screen: false, on: false,
  L: 20, lambda: 650, obs: [], revealed: false, hoverCm: null, drag: false
};

function orders(L = st.L, lambda = st.lambda) {
  const out = [];
  for (let n = 1; ; n++) {
    const s = n * lambda / D_NM;
    if (s >= 1) break;
    const th = Math.asin(s);
    out.push({ n, th, S: L * Math.tan(th) });
  }
  return out;
}
function wlToRGB(w) {
  let r = 0, g = 0, b = 0;
  if (w < 440) { r = -(w - 440) / 60; b = 1; }
  else if (w < 490) { g = (w - 440) / 50; b = 1; }
  else if (w < 510) { g = 1; b = -(w - 510) / 20; }
  else if (w < 580) { r = (w - 510) / 70; g = 1; }
  else if (w < 645) { r = 1; g = -(w - 645) / 65; }
  else { r = 1; }
  const f = w < 420 ? 0.45 + 0.55 * (w - 380) / 40 : w > 700 ? 0.5 : 1;
  return [r, g, b].map(v => Math.round(255 * Math.min(1, Math.max(0, v * f))));
}
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
const css = n => getComputedStyle(document.body).getPropertyValue(n).trim();
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

function say(t) { $('message').textContent = t; }

function setupCanvas(cv) {
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) {
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W: r.width, H: r.height };
}

function toggleComp(key, btn, name) {
  if (st.on) return;
  st[key] = !st[key];
  btn.classList.toggle('on', st[key]);
  say(`>> ${name} ${st[key] ? 'added' : 'removed'}`);
  $('turnOn').disabled = !(st.laser && st.grating && st.screen);
  updateSteps();
}
$('laserBtn').onclick = () => toggleComp('laser', $('laserBtn'), 'Laser source');
$('gratingBtn').onclick = () => toggleComp('grating', $('gratingBtn'), 'Grating');
$('screenBtn').onclick = () => toggleComp('screen', $('screenBtn'), 'Screen');

function pickLambda() {
  const v = $('colorSel').value;
  st.lambda = v === 'random' ? [405, 450, 473, 532, 589, 633, 650, 680][Math.floor(Math.random() * 8)] : +v;
}
$('colorSel').onchange = () => {
  if (st.on) { say('>> Reset the experiment to change the laser.'); $('colorSel').value = st._sel; return; }
};
$('turnOn').onclick = () => {
  st._sel = $('colorSel').value;
  pickLambda();
  st.on = true;
  $('rangeBox').classList.remove('hidden');
  $('liveCard').classList.remove('hidden');
  $('resultsCard').classList.remove('hidden');
  drawGraph();
  $('addObs').disabled = false;
  $('colorSel').disabled = true;
  ['laserBtn', 'gratingBtn', 'screenBtn', 'turnOn'].forEach(i => $(i).disabled = true);
  $('rdColor').textContent = 'Wavelength hidden';
  say('>> Simulator Running\n>> Hover over the ruler to read S for the 1st and 2nd order spots.');
  updateSteps(); refresh();
};
$('resetBtn').onclick = () => {
  Object.assign(st, { laser: false, grating: false, screen: false, on: false, L: 20, obs: [], revealed: false, hoverCm: null });
  ['laserBtn', 'gratingBtn', 'screenBtn'].forEach(i => { $(i).disabled = false; $(i).classList.remove('on'); });
  $('turnOn').disabled = true; $('addObs').disabled = true; $('colorSel').disabled = false;
  $('rangeBox').classList.add('hidden'); $('liveCard').classList.add('hidden'); $('resultsCard').classList.add('hidden'); $('distance').value = 20; $('revealOut').textContent = '';
  $('rdColor').textContent = '–'; renderTable(); say('>> Simulator Reset. Add the components again.');
  updateSteps(); refresh();
};
function updateSteps() {
  const done = [st.laser, st.grating, st.screen, st.on, st.on && st.obs.length > 0, st.obs.length >= 3];
  let active = done.findIndex(d => !d);
  document.querySelectorAll('#steps span').forEach((s, i) => {
    s.classList.toggle('done', done[i]); s.classList.toggle('active', i === active);
  });
}

function setL(v) {
  st.L = Math.min(L_MAX, Math.max(L_MIN, Math.round(v * 2) / 2));
  $('distance').value = st.L; $('lOut').textContent = st.L.toFixed(1) + ' cm';
  refresh();
}
$('distance').oninput = e => setL(+e.target.value);

function geom(W) {
  const k = W < 520 ? 0.72 : 1, sx = W - (W < 520 ? 44 : 70), s = (sx - (W < 520 ? 140 : 190)) / L_MAX;
  return { sx, s, gx: sx - st.L * s, lx: 18, k };
}
function lin(ctx, x0, y0, x1, y1, stops) { const g = ctx.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; }
function stand(ctx, x, y1, y2, w) {
  ctx.fillStyle = lin(ctx, x - w, 0, x + w, 0, [[0, '#6c7384'], [.5, '#c4c9d6'], [1, '#575d6e']]);
  ctx.fillRect(x - w / 2, y1, w, y2 - y1);
  ctx.fillStyle = lin(ctx, 0, y2 - 4, 0, y2 + 10, [[0, '#8a91a3'], [1, '#383d4b']]);
  roundRect(ctx, x - 20, y2 - 4, 40, 14, 3); ctx.fill();
}
function drawTop(t) {
  const { ctx, W, H } = setupCanvas($('topView'));
  ctx.clearRect(0, 0, W, H);
  const ink = '#c9d3e6', line = '#2a3650';
  const { gx, s, sx, lx, k } = geom(W), cy = H / 2, rail = cy + 78;
  const col = wlToRGB(st.lambda);

  ctx.fillStyle = lin(ctx, 0, rail, 0, rail + 14, [[0, '#9aa1b2'], [.4, '#d7dbe5'], [1, '#4b5163']]);
  roundRect(ctx, 14, rail, W - 28, 14, 4); ctx.fill();
  ctx.strokeStyle = '#2a2f3d'; ctx.fillStyle = '#2a2f3d'; ctx.lineWidth = 1; ctx.font = '9px system-ui'; ctx.textAlign = 'center';
  for (let cm = 0; cm <= 50; cm++) { const x = sx - cm * s; if (x < 20) break;
    ctx.beginPath(); ctx.moveTo(x, rail + 14); ctx.lineTo(x, rail + (cm % 5 ? 10 : 6)); ctx.stroke(); }
  ctx.textAlign = 'left';

  if (st.laser) {
    ctx.save(); ctx.translate(lx, cy); ctx.scale(k, k); ctx.translate(-lx, -cy);
    stand(ctx, lx + 40, cy + 16, rail, 10);
    ctx.fillStyle = lin(ctx, 0, cy - 17, 0, cy + 17, [[0, '#8b93a8'], [.25, '#4a5266'], [.7, '#262b38'], [1, '#12151d']]);
    roundRect(ctx, lx, cy - 17, 92, 34, 8); ctx.fill();
    ctx.fillStyle = lin(ctx, 0, cy - 17, 0, cy + 17, [[0, '#e8eaf0'], [.5, '#9097a8'], [1, '#3b4152']]);
    ctx.fillRect(lx + 92, cy - 11, 8, 22);
    ctx.fillStyle = '#b32a2a'; ctx.fillRect(lx + 14, cy - 17, 6, 34);
    ctx.fillStyle = '#e9ecf4'; ctx.font = '600 10px system-ui'; ctx.fillText('LASER', lx + 28, cy + 4);
    ctx.fillStyle = st.on ? '#5dff8a' : '#444'; ctx.beginPath(); ctx.arc(lx + 76, cy - 7, 2.5, 0, 7); ctx.fill();
    ctx.restore();
  }

  if (st.screen) {
    stand(ctx, sx, H - 34, rail, 12);
    ctx.fillStyle = lin(ctx, sx - 8, 0, sx + 8, 0, [[0, '#8c8f9c'], [.5, '#ececf2'], [1, '#a9acb8']]);
    roundRect(ctx, sx - 7, 8, 14, H - 36, 3); ctx.fill();
    ctx.strokeStyle = '#555a68'; ctx.strokeRect(sx - 7, 8, 14, H - 36);
    ctx.fillStyle = ink; ctx.font = '600 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('SCREEN', sx, H - 12); ctx.textAlign = 'left';
  }

  if (st.grating) {
    stand(ctx, gx, cy + 50, rail, 10);
    ctx.fillStyle = lin(ctx, gx - 6, 0, gx + 6, 0, [[0, '#2c303c'], [.5, '#5d6476'], [1, '#232733']]);
    roundRect(ctx, gx - 6, cy - 58, 12, 112, 3); ctx.fill();
    ctx.fillStyle = lin(ctx, gx - 3, cy - 52, gx + 3, cy + 48, [[0, 'rgba(190,225,255,.55)'], [.5, 'rgba(150,200,255,.25)'], [1, 'rgba(200,170,255,.5)']]);
    ctx.fillRect(gx - 3, cy - 52, 6, 100);
    ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = .6;
    for (let y = cy - 52; y < cy + 48; y += 2.5) { ctx.beginPath(); ctx.moveTo(gx - 3, y); ctx.lineTo(gx + 3, y); ctx.stroke(); }
    ctx.fillStyle = ink; ctx.font = '600 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('GRATING', gx, cy - 66); ctx.textAlign = 'left';
  }

  if (!st.on) {
    ctx.fillStyle = ink; ctx.globalAlpha = .6; ctx.font = '12px system-ui';
    ctx.fillText(st.laser && st.grating && st.screen ? 'Press “Turn On”' : 'Add components using the buttons →', W / 2 - 90, 28);
    ctx.globalAlpha = 1; return;
  }

  const pulse = 0.82 + 0.18 * Math.sin(t / 220);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  const beam = (x1, y1, x2, y2, a, w) => {
    ctx.strokeStyle = rgba(col, a * .16); ctx.lineWidth = w * 6; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = rgba(col, a * .45 * pulse); ctx.lineWidth = w * 2.2; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = rgba([255, 255, 255], a * .8 * pulse); ctx.lineWidth = w * .7; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  };
  const glow = (x, y, r, a) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(col, a)); g.addColorStop(.4, rgba(col, a * .45)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
  const lax = lx + 100 * k;
  glow(lax, cy, 14 * pulse, .9);
  beam(lax, cy, gx, cy, 1, 1.6);
  beam(gx, cy, sx, cy, 1, 1.8);
  const ords = orders();
  ords.forEach(o => [1, -1].forEach(sg => {
    const y = cy - sg * o.S * s * 0.5;
    beam(gx, cy, sx, y, .8 / o.n, 1.2);
    glow(sx, y, 13, .95 / o.n + .1);
  }));
  glow(gx, cy, 10, .7); glow(sx, cy, 16, 1);
  ctx.restore();

  ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 1; ctx.font = '12px system-ui';
  const dy = cy + 60;
  ctx.beginPath(); ctx.moveTo(gx, dy); ctx.lineTo(sx, dy); ctx.stroke();
  [gx, sx].forEach(x => { ctx.beginPath(); ctx.moveTo(x, dy - 5); ctx.lineTo(x, dy + 5); ctx.stroke(); });
  ctx.textAlign = 'center'; ctx.fillText(`L = ${st.L.toFixed(1)} cm`, (gx + sx) / 2, dy - 6); ctx.textAlign = 'left';
  if ($('showAnglesChk').checked && ords[0]) {
    const o = ords[0], y = cy - o.S * s * 0.5;
    ctx.fillText('S₁', sx + 10, y + 4);
    ctx.fillText('θ₁', gx + 30, cy - 8);
    ctx.beginPath(); ctx.arc(gx, cy, 26, -Math.atan2(cy - y, sx - gx), 0); ctx.stroke();
  }
  ctx.font = '11px system-ui'; ctx.globalAlpha = .55; ctx.fillText('(lateral axis drawn at ½ scale)', 20, H - 10); ctx.globalAlpha = 1;
}
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

const tv = $('topView');
tv.addEventListener('pointerdown', e => {
  if (!st.on) return;
  const r = tv.getBoundingClientRect(), x = e.clientX - r.left;
  if (Math.abs(x - geom(r.width).gx) < 34) { st.drag = true; tv.setPointerCapture(e.pointerId); }
});
tv.addEventListener('pointermove', e => {
  const r = tv.getBoundingClientRect(), x = e.clientX - r.left, g = geom(r.width);
  if (st.drag) setL((g.sx - x) / g.s);
  else tv.style.cursor = st.on && Math.abs(x - g.gx) < 34 ? 'ew-resize' : 'default';
});
tv.addEventListener('pointerup', () => st.drag = false);

function frontGeom(W) { const pad = 24, pxcm = (W - 2 * pad) / (2 * SCREEN_HALF_CM); return { cx: W / 2, pxcm }; }
function drawFront() {
  const { ctx, W, H } = setupCanvas($('frontView'));
  ctx.clearRect(0, 0, W, H);
  const ink = '#c9d3e6';
  if (!st.on) { ctx.fillStyle = ink; ctx.globalAlpha = .5; ctx.fillText('Screen inactive', 16, 24); ctx.globalAlpha = 1; return; }
  const { cx, pxcm } = frontGeom(W), col = wlToRGB(st.lambda), sy = 48;
  const a = D_NM / 3;
  const env = th => { const x = Math.PI * a * Math.sin(th) / st.lambda; return x ? (Math.sin(x) / x) ** 2 : 1; };
  const spot = (x, I) => {
    const r = 16 + 14 * I;
    const g = ctx.createRadialGradient(x, sy, 0, x, sy, r);
    g.addColorStop(0, rgba(col, Math.min(1, 0.4 + I))); g.addColorStop(.35, rgba(col, 0.55 * I + 0.1)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, sy, r, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.7 * I; ctx.beginPath(); ctx.arc(x, sy, 3, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  };
  spot(cx, 1);
  ctx.fillStyle = ink; ctx.font = '11px system-ui'; ctx.textAlign = 'center';
  ctx.fillText('0', cx, sy + 36);
  orders().forEach(o => [1, -1].forEach(sg => {
    if (o.S > SCREEN_HALF_CM) return;
    const x = cx + sg * o.S * pxcm, I = Math.max(0.25, env(o.th) * 1.4);
    spot(x, Math.min(1, I)); ctx.fillStyle = ink; ctx.fillText(o.n, x, sy + 36);
  }));

  const ry = H - 34;
  ctx.fillStyle = 'rgba(230,200,120,.18)'; ctx.fillRect(cx - SCREEN_HALF_CM * pxcm, ry, 2 * SCREEN_HALF_CM * pxcm, 24);
  ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 1;
  for (let cm = -SCREEN_HALF_CM; cm <= SCREEN_HALF_CM; cm++) {
    const x = cx + cm * pxcm, len = cm % 5 === 0 ? 12 : 7;
    ctx.beginPath(); ctx.moveTo(x, ry); ctx.lineTo(x, ry + len); ctx.stroke();
    if (cm % 5 === 0) ctx.fillText(Math.abs(cm), x, ry + 22);
  }
  ctx.textAlign = 'left';
  if (st.hoverCm !== null) {
    const x = cx + st.hoverCm * pxcm;
    ctx.strokeStyle = '#ffb454'; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
}
$('frontView').addEventListener('pointerdown', e => $('frontView').dispatchEvent(new PointerEvent('pointermove', e)));
$('frontView').addEventListener('pointermove', e => {
  if (!st.on) return;
  const r = e.currentTarget.getBoundingClientRect(), { cx, pxcm } = frontGeom(r.width);
  const cm = (e.clientX - r.left - cx) / pxcm;
  st.hoverCm = Math.max(-SCREEN_HALF_CM, Math.min(SCREEN_HALF_CM, cm));
  $('rdHover').textContent = `${st.hoverCm >= 0 ? '+' : '−'}${Math.abs(st.hoverCm).toFixed(1)} cm`;
  drawFront();
});
$('frontView').addEventListener('pointerleave', () => { st.hoverCm = null; $('rdHover').textContent = '–'; drawFront(); });

function reading(S) {
  const v = $('noiseChk').checked ? S + 0.05 * gauss() : S;
  return Math.round(v * 10) / 10;
}
$('addObs').onclick = () => {
  if (!st.on) return;
  if (st.obs.some(o => o.L === st.L)) { say(`>> Observation for L = ${st.L} cm already recorded. Change L.`); return; }
  const vis = orders().filter(o => o.S <= SCREEN_HALF_CM);
  if (!vis.length) { say('>> No order falls on the screen. Reduce L.'); return; }
  vis.forEach(o => {
    const l = reading(o.S), r = reading(o.S), Sm = (l + r) / 2;
    const th = Math.atan(Sm / st.L), lam = D_NM * Math.sin(th) / o.n;
    st.obs.push({ L: st.L, n: o.n, l, r, Sm, th, lam });
  });
  st.obs.sort((a, b) => a.L - b.L || a.n - b.n);
  renderTable(true); updateSteps();
  say(`>> Recorded ${vis.length} order(s) at L = ${st.L} cm.`);
};
$('clearBtn').onclick = () => { st.obs = []; st.revealed = false; $('revealOut').textContent = ''; renderTable(); updateSteps(); };

function renderTable(flash) {
  const tb = $('obsTable').tBodies[0];
  tb.innerHTML = st.obs.map((o, i) => `<tr>
    <td>${i + 1}</td><td>${o.L.toFixed(1)}</td><td>${o.n}</td><td>${o.l.toFixed(1)}</td><td>${o.r.toFixed(1)}</td>
    <td>${o.Sm.toFixed(2)}</td><td>${(o.th * 180 / Math.PI).toFixed(2)}</td><td>${o.lam.toFixed(1)}</td></tr>`).join('');
  if (flash && tb.lastElementChild) tb.lastElementChild.classList.add('new');
  const lam = st.obs.map(o => o.lam);
  const sum = $('summary');
  if (!lam.length) sum.textContent = 'Add observations at different L (at least 3 recommended).';
  else {
    const m = mean(lam), sd = lam.length > 1 ? Math.sqrt(lam.reduce((s, v) => s + (v - m) ** 2, 0) / (lam.length - 1)) : 0;
    sum.innerHTML = `Mean λ = <b>${m.toFixed(1)} nm</b> (${(m / 1000).toFixed(3)} µm) · std. dev. ${sd.toFixed(1)} nm · ${lam.length} readings`;
  }
  $('revealBtn').disabled = !lam.length;
  if (st.revealed) reveal();
  drawGraph();
}
function reveal() {
  st.revealed = true;
  const m = mean(st.obs.map(o => o.lam)), err = (m - st.lambda) / st.lambda * 100;
  $('revealOut').textContent = `Actual λ = ${st.lambda} nm · your mean = ${m.toFixed(1)} nm · error ${err >= 0 ? '+' : ''}${err.toFixed(2)} %`;
  $('rdColor').textContent = st.lambda + ' nm';
}
$('revealBtn').onclick = reveal;

$('csvBtn').onclick = () => {
  const rows = [['S.No', 'L_cm', 'order', 'S_left_cm', 'S_right_cm', 'S_mean_cm', 'theta_deg', 'lambda_nm']]
    .concat(st.obs.map((o, i) => [i + 1, o.L, o.n, o.l, o.r, o.Sm.toFixed(2), (o.th * 180 / Math.PI).toFixed(2), o.lam.toFixed(1)]));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' }));
  a.download = 'diffraction-observations.csv'; a.click();
};

function drawGraph() {
  const { ctx, W, H } = setupCanvas($('graph'));
  ctx.clearRect(0, 0, W, H);
  const ink = css('--ink'), line = css('--line'), pad = { l: 48, r: 16, t: 14, b: 36 };
  const maxS = Math.max(10, ...st.obs.map(o => o.Sm)) * 1.1;
  const X = L => pad.l + (L - 0) / L_MAX * (W - pad.l - pad.r);
  const Y = S => H - pad.b - S / maxS * (H - pad.t - pad.b);
  ctx.strokeStyle = line; ctx.fillStyle = ink; ctx.font = '11px system-ui'; ctx.textAlign = 'right';
  const step = maxS > 30 ? 10 : 5;
  for (let v = 0; v <= maxS; v += step) { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(W - pad.r, Y(v)); ctx.stroke(); ctx.fillText(v, pad.l - 6, Y(v) + 4); }
  ctx.textAlign = 'center';
  for (let v = 0; v <= L_MAX; v += 10) ctx.fillText(v, X(v), H - pad.b + 14);
  ctx.fillText('L (cm)', W / 2, H - 6);
  ctx.save(); ctx.translate(12, H / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('S (cm)', 0, 0); ctx.restore();
  const colors = ['#5b9dff', '#ffb454', '#3ecf8e'];
  let info = [];
  [...new Set(st.obs.map(o => o.n))].forEach((n, i) => {
    const pts = st.obs.filter(o => o.n === n), c = colors[i % 3];
    const slope = pts.reduce((s, p) => s + p.L * p.Sm, 0) / pts.reduce((s, p) => s + p.L * p.L, 0);
    ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(L_MAX), Y(slope * L_MAX)); ctx.stroke();
    ctx.fillStyle = c; pts.forEach(p => { ctx.beginPath(); ctx.arc(X(p.L), Y(p.Sm), 4, 0, 7); ctx.fill(); });
    const th = Math.atan(slope), lam = D_NM * Math.sin(th) / n;
    info.push(`<span style="color:${c}">n=${n}</span>: slope = tanθ = ${slope.toFixed(4)} → θ = ${(th * 180 / Math.PI).toFixed(2)}° → λ = <b>${lam.toFixed(1)} nm</b>`);
  });
  ctx.lineWidth = 1;
  $('graphInfo').innerHTML = info.length ? info.join('<br>') : 'Graph appears after you add observations.';
}

function refresh() {
  $('rdL').textContent = st.on ? st.L.toFixed(1) + ' cm' : '–';
  $('rdOrders').textContent = st.on ? orders().filter(o => o.S <= SCREEN_HALF_CM).map(o => o.n).join(', ') || 'none on screen' : '–';
  drawFront();
}
function loop(t) { drawTop(t); requestAnimationFrame(loop); }

if (localStorage.getItem('dgTheme') === 'dark') document.body.classList.add('dark');
$('themeBtn').onclick = () => { localStorage.setItem('dgTheme', document.body.classList.toggle('dark') ? 'dark' : 'light'); drawFront(); drawGraph(); };
$('helpBtn').onclick = () => $('helpDlg').showModal();
window.addEventListener('resize', () => { drawFront(); drawGraph(); });
window.addEventListener('load', () => { if (!localStorage.getItem('dgSeen')) { $('helpDlg').showModal(); localStorage.setItem('dgSeen', 1); } });

updateSteps(); renderTable(); refresh(); requestAnimationFrame(loop);
