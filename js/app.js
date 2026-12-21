// 画面の動き:カメラ、判定の回し方、表示。
import { SCENES, COMPOSITIONS } from './data.js';
import { evaluate, Stabilizer, sceneById } from './guide.js';
import { Detector, findSubject, smoothSubject, findHorizon, tiltFromOrientation } from './detector.js';
import { drawOverlay } from './overlay.js';
import { setupFeedback, haptic, chime, setSound } from './feedback.js';

const $ = (id) => document.getElementById(id);
const video = $('v'), canvas = $('ov'), ctx = canvas.getContext('2d');

const LIGHT_OBJ_MS = 120;   // 物の位置:軽い判定(約8回/秒)
const LIGHT_FACE_MS = 33;   // 顔の位置:軽い判定(約30回/秒)
const HEAVY_MS = 600;       // 地平線:重い判定(0.6秒に1回)
const LOST_MS = 700;        // 主役を見失っても、この間は前の位置を使う

const st = {
  sceneId: localStorage.getItem('kozu.scene') || 'cat',
  compId: null,
  detector: null, ready: false,
  objects: [], faces: [], tObj: 0, tFace: 0, tHeavy: 0,
  subject: null, subjectAt: 0, disp: null,
  horizon: null, tilt: null, tiltOverride: null,
  memo: {}, stab: new Stabilizer(), view: null,
  stream: null, photos: [], shown: 0, detErrors: 0,
  sound: localStorage.getItem('kozu.sound') !== 'off',
};
window.__kozu = st; // 動作確認用

// ---------- はじめる ----------
$('go').addEventListener('click', async () => {
  $('start-error').hidden = true;
  setupFeedback();
  setSound(st.sound);
  await askMotion();
  try {
    await startCamera();
  } catch (e) {
    console.error(e);
    const msg = (e && e.name === 'NotAllowedError')
      ? 'カメラが使えません。iPhoneの「設定」→「Safari」→「カメラ」を「許可」にして、もう一度開いてください。'
      : 'カメラを起動できませんでした。ほかのアプリでカメラを使っていたら閉じて、もう一度お試しください。';
    $('start-error').textContent = msg; $('start-error').hidden = false;
    return;
  }
  $('start').hidden = true; $('cam').hidden = false;
  buildScenes(); layout();
  setInstr('準備中…');
  if (!st.detector) {
    st.detector = new Detector();
    st.detector.load().then(() => { st.ready = true; setInstr(''); })
      .catch((e) => { console.error(e); setInstr('判定の準備に失敗しました'); });
  }
  requestAnimationFrame(loop);
});

async function askMotion() {
  try {
    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') await DOE.requestPermission();
  } catch (e) { console.warn('傾きセンサーが使えません', e); }
  window.addEventListener('deviceorientation', onOrientation);
}

function screenAngle() {
  // iPhone では window.orientation(反時計回りに回すと 90)を優先する
  const a = (typeof window.orientation === 'number') ? window.orientation : (screen.orientation?.angle ?? 0);
  return ((a % 360) + 360) % 360;
}

function onOrientation(e) {
  if (e.beta == null || e.gamma == null) return;
  const t = tiltFromOrientation(e.beta, e.gamma, screenAngle());
  if (!st.tilt || st.tilt.roll == null || t.roll == null) { st.tilt = t; return; }
  let dr = t.roll - st.tilt.roll; if (dr > 180) dr -= 360; if (dr < -180) dr += 360;
  st.tilt = { roll: st.tilt.roll + dr * 0.35, elev: st.tilt.elev + (t.elev - st.tilt.elev) * 0.35 };
}

async function startCamera() {
  if (st.stream) st.stream.getTracks().forEach((t) => t.stop());
  st.stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  video.srcObject = st.stream;
  await video.play().catch(() => {});
  await new Promise((r) => (video.videoWidth ? r() : video.addEventListener('loadedmetadata', r, { once: true })));
  layout();
}

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || $('cam').hidden) return;
  const live = st.stream?.getVideoTracks().some((t) => t.readyState === 'live');
  const track = st.stream?.getVideoTracks()[0];
  if (!live || !track || track.muted) { try { await startCamera(); } catch (e) { console.error(e); } }
  else video.play().catch(() => {});
});

// ---------- 画面の配置 ----------
function layout() {
  const cs = getComputedStyle(document.documentElement);
  const px = (v) => parseFloat(cs.getPropertyValue(v)) || 0;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom)';
  document.body.appendChild(probe);
  const safeT = parseFloat(getComputedStyle(probe).top) || 0, safeB = parseFloat(getComputedStyle(probe).bottom) || 0;
  probe.remove();
  const top = safeT + px('--top-h'), bottom = safeB + px('--bottom-h');
  const aw = window.innerWidth, ah = window.innerHeight - top - bottom;
  const vw = video.videoWidth || 9, vh = video.videoHeight || 16;
  const s = Math.min(aw / vw, ah / vh);
  const w = Math.round(vw * s), h = Math.round(vh * s);
  const stage = $('stage');
  Object.assign(stage.style, { width: w + 'px', height: h + 'px', left: Math.round((aw - w) / 2) + 'px', top: Math.round(top + (ah - h) / 2) + 'px' });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  st.view = { w, h };
}
window.addEventListener('resize', () => setTimeout(layout, 50));
video.addEventListener('resize', layout);

// ---------- 場面と構図 ----------
function buildScenes() {
  const nav = $('scenes'); nav.innerHTML = '';
  for (const sc of SCENES) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = sc.name; b.dataset.id = sc.id;
    b.addEventListener('click', () => setScene(sc.id));
    nav.appendChild(b);
  }
  setScene(st.sceneId);
}

function setScene(id) {
  const sc = sceneById(id);
  st.sceneId = sc.id; st.compId = sc.comps[0];
  localStorage.setItem('kozu.scene', sc.id);
  for (const b of $('scenes').children) b.setAttribute('aria-pressed', String(b.dataset.id === sc.id));
  $('scenes').querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  resetGuide(); updateCompButton();
}

function resetGuide() {
  st.memo = {}; st.stab.reset(); st.subject = null; st.disp = null; st.horizon = null;
  st.objects = []; st.faces = [];
}

function updateCompButton() {
  const sc = sceneById(st.sceneId);
  const c = COMPOSITIONS[st.compId];
  $('comp').textContent = `構図:${c.name}` + (sc.comps.length > 1 ? '  ⇆' : '');
  $('comp').disabled = sc.comps.length < 2;
}

$('comp').addEventListener('click', () => {
  const sc = sceneById(st.sceneId);
  const i = sc.comps.indexOf(st.compId);
  st.compId = sc.comps[(i + 1) % sc.comps.length];
  st.memo = {}; st.stab.reset();
  updateCompButton();
});

$('sound').setAttribute('aria-pressed', String(st.sound));
$('sound').textContent = st.sound ? '🔔' : '🔕';
$('sound').addEventListener('click', () => {
  st.sound = !st.sound; setSound(st.sound);
  localStorage.setItem('kozu.sound', st.sound ? 'on' : 'off');
  $('sound').setAttribute('aria-pressed', String(st.sound));
  $('sound').textContent = st.sound ? '🔔' : '🔕';
});

// ---------- 判定と表示のくり返し ----------
let lastInstr = null;
function setInstr(text, ok = false) {
  const el = $('instr');
  if (text === lastInstr && el.classList.contains('ok') === ok) return;
  lastInstr = text; el.textContent = text || ''; el.classList.toggle('ok', ok);
  $('shutter').classList.toggle('ok', ok);
}

function lerpBox(a, b, k) {
  if (!a || !b) return b;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k };
}

function detect(now) {
  const sc = sceneById(st.sceneId);
  const kind = sc.subject;
  const det = st.detector;
  try {
    if (['cat', 'object', 'person', 'snap'].includes(kind)) {
      const objEvery = kind === 'person' ? LIGHT_OBJ_MS * 2 : LIGHT_OBJ_MS;
      if (now - st.tObj >= objEvery) { st.objects = det.detectObjects(video); st.tObj = now; }
      if ((kind === 'person' || kind === 'snap') && now - st.tFace >= LIGHT_FACE_MS) { st.faces = det.detectFaces(video); st.tFace = now; }
      const found = findSubject(kind, st.objects, kind === 'person' || kind === 'snap' ? st.faces : [], st.subject);
      if (found) { st.subject = smoothSubject(st.subject, found); st.subjectAt = now; }
      else if (now - st.subjectAt > LOST_MS) st.subject = null;
    }
    if (kind === 'horizon' && now - st.tHeavy >= HEAVY_MS) {
      const hz = findHorizon(video);
      st.horizon = hz && st.horizon && hz.conf >= 0.5 && st.horizon.conf >= 0.5
        ? { y: st.horizon.y + (hz.y - st.horizon.y) * 0.6, conf: hz.conf } : hz;
      st.tHeavy = now;
    }
    st.detErrors = 0;
  } catch (e) {
    console.warn(e);
    // 判定が続けて失敗するなら CPU に切り替える(iPhone の GPU でうまく動かないとき)
    if (++st.detErrors >= 5 && det.delegate === 'GPU' && !st.switching) {
      st.switching = true; st.ready = false;
      det.useCPU().then(() => { st.ready = true; }).catch((err) => console.error(err)).finally(() => { st.switching = false; st.detErrors = 0; });
    }
  }
}

function loop() {
  requestAnimationFrame(loop);
  if ($('cam').hidden || !st.view) return;
  const now = performance.now();
  if (st.ready && video.readyState >= 2 && video.videoWidth) detect(now);

  const sc = sceneById(st.sceneId);
  const tilt = st.tiltOverride || st.tilt;
  st.memo.matched = st.stab.matched;
  const res = evaluate({ sceneId: st.sceneId, compId: st.compId, subject: st.subject, horizon: st.horizon, tilt, memo: st.memo });
  // 傾きだけで判定する場面(建築物)は、判定の部品の準備を待たない
  const usable = st.ready || sc.subject === 'none';
  const out = usable ? st.stab.update(res, now) : { matched: false, instr: null };
  if (out.justMatched) { haptic(); chime(); }

  // 表示用の主役は毎フレーム少しずつ追いかける(矢印や枠がなめらかに動く)
  if (st.subject) {
    const d = st.disp;
    st.disp = d && d.label === st.subject.label
      ? { ...st.subject, box: lerpBox(d.box, st.subject.box, 0.35), head: lerpBox(d.head, st.subject.head, 0.35) }
      : st.subject;
    // 注目点は、主役の枠の中での位置を保ったまま一緒に動かす
    const ref = st.subject.head || st.subject.box, dref = st.disp.head || st.disp.box;
    const fx = (st.subject.focus.x - ref.x) / (ref.w || 1), fy = (st.subject.focus.y - ref.y) / (ref.h || 1);
    st.disp.focus = { x: dref.x + dref.w * fx, y: dref.y + dref.h * fy };
  } else st.disp = null;

  const levelThr = sc.level ?? (res.compId === 'suihei' ? 2 : null);
  drawOverlay(ctx, st.view.w, st.view.h, {
    matched: out.matched, instr: out.instr, target: res.target, subject: st.disp,
    horizon: st.horizon, showHorizon: sc.subject === 'horizon' && res.compId !== 'suihei',
    tilt, showLevel: levelThr != null, levelThr,
  }, now);

  if (!usable) return;
  if (out.matched) setInstr(out.instr.text, true);
  else setInstr(out.instr ? out.instr.text : '');
}

// ---------- 撮る ----------
$('shutter').addEventListener('click', async () => {
  if (!video.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  $('flash').classList.add('on'); setTimeout(() => $('flash').classList.remove('on'), 60);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  if (!blob) return;
  // 撮った写真は、このページを閉じるまで手元に残す(多すぎるときは古いものから消す)
  st.photos.push({ blob, url: URL.createObjectURL(blob), at: new Date() });
  if (st.photos.length > 30) URL.revokeObjectURL(st.photos.shift().url);
  $('thumb').style.backgroundImage = `url(${st.photos.at(-1).url})`;
  $('thumb').classList.add('has');
});

function showPhoto(i) {
  st.shown = Math.max(0, Math.min(st.photos.length - 1, i));
  $('preview-img').src = st.photos[st.shown].url;
  $('preview-count').textContent = `${st.shown + 1} / ${st.photos.length}枚(アプリを閉じると消えます。残す写真は保存してください)`;
  $('prev').disabled = st.shown === 0; $('next').disabled = st.shown === st.photos.length - 1;
}
$('thumb').addEventListener('click', () => {
  if (!st.photos.length) return;
  showPhoto(st.photos.length - 1); $('preview').hidden = false;
});
$('prev').addEventListener('click', () => showPhoto(st.shown - 1));
$('next').addEventListener('click', () => showPhoto(st.shown + 1));
$('close').addEventListener('click', () => { $('preview').hidden = true; });
$('save').addEventListener('click', async () => {
  const p = st.photos[st.shown];
  if (!p) return;
  const name = `kozu-${p.at.toISOString().replace(/[-:T]/g, '').slice(0, 14)}.jpg`;
  const file = new File([p.blob], name, { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = p.url; a.download = name; a.click();
});

// ---------- オフラインでも開けるように ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
}
