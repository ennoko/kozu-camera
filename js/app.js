// 画面の動き:カメラ、判定の回し方、表示。
import { SCENES, COMPOSITIONS, EXAMPLES } from './data.js';
import { evaluate, Stabilizer, sceneById, guessScene, cropToTarget, withQuality, lightWarning } from './guide.js';
import { Detector, findSubject, smoothSubject, shiftSubject, findHorizon, tiltFromOrientation, horizonFromPixels, lightFromPixels } from './detector.js';
import { bestCrops } from './crop.js';
import { drawOverlay } from './overlay.js';
import { setupFeedback, haptic, chime, setSound } from './feedback.js';

const $ = (id) => document.getElementById(id);
const video = $('v'), canvas = $('ov'), ctx = canvas.getContext('2d');

const LIGHT_OBJ_MS = 66;    // 物の位置:軽い判定(約15回/秒)
const PREDICT_MAX_MS = 250; // 動きの予測は最大この時間先まで
const LIGHT_FACE_MS = 33;   // 顔の位置:軽い判定(約30回/秒)
const HEAVY_MS = 600;       // 地平線:重い判定(0.6秒に1回)
const LOST_MS = 700;        // 主役を見失っても、この間は前の位置を使う

// 写真と同じ 4:3 の映像で誘導する(標準カメラと同じ縦横比)
const VIDEO_BASE = { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 }, aspectRatio: { ideal: 4 / 3 } };

const st = {
  sceneId: localStorage.getItem('kozu.scene') || 'snap',
  auto: localStorage.getItem('kozu.auto') !== 'off', // おまかせ(場面を自動で選ぶ)
  autoCand: null, autoShot: localStorage.getItem('kozu.autoshot') === 'on', matchedAt: 0, autoFired: false,
  raw: null, detAt: 0, vel: { x: 0, y: 0 }, speed: 0, moving: false, lastSubj: null,
  motionSlow: 0, jitter: 0, following: false,
  motion: 0, shake: false, light: null, lastRes: null, sceneAt: 0, skyCount: 0, warnCount: 0, warnShown: null, fixing: false,
  compId: null,
  detector: null, ready: false,
  objects: [], faces: [], tObj: 0, tFace: 0, tHeavy: 0,
  subject: null, subjectAt: 0, disp: null,
  horizon: null, tilt: null, tiltOverride: null,
  memo: {}, stab: new Stabilizer(), view: null,
  stream: null, photos: [], shown: 0, detErrors: 0,
  sound: localStorage.getItem('kozu.sound') !== 'off',
  model: localStorage.getItem('kozu.model') !== 'off', // お手本を重ねる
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
    const DME = window.DeviceMotionEvent;
    if (DME && typeof DME.requestPermission === 'function') await DME.requestPermission().catch(() => {});
  } catch (e) { console.warn('傾きセンサーが使えません', e); }
  window.addEventListener('deviceorientation', onOrientation);
  // 手ブレの見張り:回転の速さ(度/秒)
  window.addEventListener('devicemotion', (e) => {
    const r = e.rotationRate; if (!r) return;
    const m = Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0);
    st.motion += (m - st.motion) * 0.3;
    st.motionSlow += (m - st.motionSlow) * 0.05;
    // 細かな揺れ(速い平均とゆっくりの平均の差)。大きく振っていても揺れが小さければ「追いかけている」
    st.jitter += (Math.abs(st.motion - st.motionSlow) - st.jitter) * 0.2;
    if (st.motion > 35) st.shake = true; else if (st.motion < 20) st.shake = false;
    st.following = st.shake && st.jitter < 8;
  });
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
  st.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: VIDEO_BASE });
  video.srcObject = st.stream;
  const track = st.stream.getVideoTracks()[0];
  // 高画質の撮影(iOS 18.4 以降の Safari など)。使えなければ映像の1コマを使う
  st.imageCapture = ('ImageCapture' in window) ? new window.ImageCapture(track) : null;
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  st.zoomCaps = caps.zoom && caps.zoom.max > caps.zoom.min ? caps.zoom : null;
  st.zoom = track.getSettings ? (track.getSettings().zoom || st.zoomCaps?.min || 1) : 1;
  st.zoom0 = st.zoom; // 起動したときの倍率を「1.0×」とする
  st.photoSettings = null;
  if (st.imageCapture) {
    // 写真は約1200万画素までにする(大きすぎるとメモリが足りなくなる)
    st.imageCapture.getPhotoCapabilities().then((pc) => {
      const w = pc?.imageWidth, h = pc?.imageHeight;
      if (w?.max && h?.max) {
        const scale = Math.min(1, Math.sqrt(12.5e6 / (w.max * h.max)));
        st.photoSettings = { imageWidth: Math.round(w.max * scale), imageHeight: Math.round(h.max * scale) };
      }
    }).catch(() => {});
  }
  updateZoomLabel();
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
  for (const sc of [{ id: 'auto', name: 'おまかせ' }, ...SCENES]) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = sc.name; b.dataset.id = sc.id;
    b.addEventListener('click', () => setScene(sc.id));
    nav.appendChild(b);
  }
  setScene(st.auto ? 'auto' : st.sceneId);
}

function setScene(id) {
  st.auto = id === 'auto';
  localStorage.setItem('kozu.auto', st.auto ? 'on' : 'off');
  st.autoCand = null;
  if (!st.auto) localStorage.setItem('kozu.scene', id);
  useScene(st.auto ? st.sceneId : id);
  $('scenes').querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

// 実際に使う場面を切り替える(おまかせのときは自動で呼ばれる)
function useScene(id) {
  const sc = sceneById(id);
  const changed = st.sceneId !== sc.id;
  st.sceneId = sc.id; st.compId = sc.comps[0];
  if (changed) { st.sceneAt = performance.now(); st.raw = null; st.vel = { x: 0, y: 0 }; st.speed = 0; st.detAt = 0; st.moving = false; }
  for (const b of $('scenes').children) {
    b.setAttribute('aria-pressed', String(st.auto ? b.dataset.id === 'auto' : b.dataset.id === sc.id));
    b.classList.toggle('guess', st.auto && b.dataset.id === sc.id);
  }
  if (changed || !st.auto) { st.memo = {}; st.stab.reset(); st.subject = null; st.disp = null; }
  if (!st.auto) { st.objects = []; st.faces = []; st.horizon = null; }
  updateCompButton();
}

function updateCompButton() {
  const sc = sceneById(st.sceneId);
  const c = COMPOSITIONS[st.compId];
  $('comp').textContent = (st.auto ? `${sc.name}・` : '構図:') + c.name + (sc.comps.length > 1 ? '  ⇆' : '');
  $('comp').disabled = sc.comps.length < 2;
}

$('comp').addEventListener('click', () => {
  const sc = sceneById(st.sceneId);
  const i = sc.comps.indexOf(st.compId);
  st.compId = sc.comps[(i + 1) % sc.comps.length];
  st.memo = {}; st.stab.reset();
  updateCompButton();
});

function updateAutoShot() {
  $('autoshot').setAttribute('aria-pressed', String(st.autoShot));
  $('autoshot').textContent = st.autoShot ? '自動撮影 入' : '自動撮影 切';
}
updateAutoShot();
$('autoshot').addEventListener('click', () => {
  st.autoShot = !st.autoShot; st.autoFired = true; // 押した直後には撮らない
  localStorage.setItem('kozu.autoshot', st.autoShot ? 'on' : 'off');
  updateAutoShot();
});

function updateModel() {
  $('model').setAttribute('aria-pressed', String(st.model));
  $('model').textContent = st.model ? 'お手本 入' : 'お手本 切';
}
updateModel();
$('model').addEventListener('click', () => {
  st.model = !st.model; localStorage.setItem('kozu.model', st.model ? 'on' : 'off'); updateModel();
});

const exCache = {};
function exampleFor(sc, compId) {
  const k = `${sc.id}.${compId}`;
  if (!(k in exCache)) {
    const ex = EXAMPLES[k] || EXAMPLES[compId];
    exCache[k] = ex ? { ...ex, label: COMPOSITIONS[compId]?.hint || '' } : null;
  }
  return exCache[k];
}

// 目標の位置に重ねるお手本の形
const DRINKS = new Set(['cup', 'wine glass', 'bottle']);
function ghostShape(sc, compId, subj) {
  if (!subj) return null;
  if (sc.subject === 'cat') return subj.head || compId === 'kao' ? 'catFace' : 'catSit';
  // 頭の枠が目標のときだけ肩まで描く。体全体が目標(日の丸)なら全身の形
  if (sc.subject === 'person' || (sc.subject === 'snap' && subj.head)) return subj.head && compId !== 'hinomaru' ? 'bust' : 'person';
  if (sc.subject === 'food') return compId === 'lji' && DRINKS.has(subj.label) ? 'cup' : 'plate';
  return 'object';
}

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
    const needObj = st.auto || ['cat', 'object', 'food', 'person', 'snap'].includes(kind);
    const needFace = st.auto || kind === 'person' || kind === 'snap';
    // 猫・物と、動いているときだけ約15回/秒。ほかは約8回/秒(熱と電池を抑える)
    const objEvery = (kind === 'cat' || kind === 'object' || kind === 'food' || st.moving) ? LIGHT_OBJ_MS : LIGHT_OBJ_MS * 2;
    if (needObj && now - st.tObj >= objEvery) { st.objects = det.detectObjects(video); st.tObj = now; }
    if (needFace && now - st.tFace >= (st.auto ? LIGHT_FACE_MS * 2 : LIGHT_FACE_MS)) { st.faces = det.detectFaces(video); st.tFace = now; }
    // 重い判定(0.6秒に1回):地平線と明るさ
    if (now - st.tHeavy >= HEAVY_MS) {
      const hz = findHorizon(video, st.subject ? (st.subject.head || st.subject.box) : null);
      st.light = hz?.light || null;
      // 空らしさは2回続いたら信じる
      st.skyCount = st.light?.sky ? st.skyCount + 1 : 0;
      st.horizon = hz && st.horizon && hz.conf >= 0.5 && st.horizon.conf >= 0.5
        ? { y: st.horizon.y + (hz.y - st.horizon.y) * 0.6, conf: hz.conf } : hz;
      st.tHeavy = now;
    }
    // おまかせ:同じ場面が1秒続いたら切り替える
    if (st.auto) {
      const g = guessScene({ objects: st.objects, faces: st.faces, horizon: st.horizon, tilt: st.tiltOverride || st.tilt, sky: st.skyCount >= 2, current: st.sceneId });
      if (g === st.sceneId || now - st.sceneAt < 2500) st.autoCand = null; // 切り替えたあと2.5秒はとどまる
      else if (!st.autoCand || st.autoCand.id !== g) st.autoCand = { id: g, since: now };
      else if (now - st.autoCand.since > 1000) { st.autoCand = null; useScene(g); }
    }
    const kind2 = sceneById(st.sceneId).subject;
    if (['cat', 'object', 'food', 'person', 'snap'].includes(kind2)) {
      const found = findSubject(kind2, st.objects, kind2 === 'person' || kind2 === 'snap' ? st.faces : [], st.subject);
      // 主役の位置を決めた判定の時刻(顔なら顔の判定、それ以外は物の判定)
      const detAt = found ? (found.label === 'face' ? st.tFace : st.tObj) : 0;
      if (found && detAt !== st.detAt) {
        // 新しい判定が来たときだけ、動きの速さ(画面の割合/ミリ秒)を測る
        const prev = st.raw, dt = detAt - (st.detAt || detAt);
        const same = prev && (prev.label === found.label || (['cat', 'dog'].includes(prev.label) && ['cat', 'dog'].includes(found.label)));
        const jump = prev ? Math.hypot(found.focus.x - prev.focus.x, found.focus.y - prev.focus.y) : 0;
        if (same && dt > 0 && dt < 400 && jump < 0.15) {
          const vx = (found.focus.x - prev.focus.x) / dt, vy = (found.focus.y - prev.focus.y) / dt;
          st.vel = { x: st.vel.x * 0.65 + vx * 0.35, y: st.vel.y * 0.65 + vy * 0.35 };
        } else st.vel = { x: 0, y: 0 }; // 入れ替わり・飛び・見失い直後は測り直す
        st.raw = found; st.detAt = detAt;
        st.speed = Math.min(1.5, Math.hypot(st.vel.x, st.vel.y) * 1000); // 1秒に画面の何割動くか
        // 動いている/止まったの切り替えに余裕を持たせる
        if (st.speed > 0.15) st.moving = true; else if (st.speed < 0.08) st.moving = false;
        // 速く動いているときは、なめらかさより速さを優先する
        st.subject = smoothSubject(st.subject, found, st.speed > 0.25 ? 0.85 : 0.5);
        st.subjectAt = now;
      } else if (found) { st.subjectAt = now; }
      else if (now - st.subjectAt > LOST_MS) { st.subject = null; st.raw = null; st.vel = { x: 0, y: 0 }; st.speed = 0; st.moving = false; }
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
  // 動きを先読みして、判定の遅れ(数十〜百ミリ秒)を埋める
  // 主役が画面の中で動いているのは、スマホが揺れていないときだけ信じる(手ブレで主役が動いて見えるのを除く)
  const fresh = st.subject && now - st.detAt < 300;
  const moving = !!(fresh && st.moving && (!st.shake || st.following));
  st.memo.moving = moving;
  const ahead = moving ? Math.min(PREDICT_MAX_MS, now - st.detAt + 50) : 0;
  // 先読みは主役の幅の半分か画面の1割まで
  const lim = st.subject ? Math.min(0.1, (st.subject.head || st.subject.box).w / 2) : 0;
  const cl = (v) => Math.max(-lim, Math.min(lim, v));
  const subj = ahead ? shiftSubject(st.subject, cl(st.vel.x * ahead), cl(st.vel.y * ahead)) : st.subject;
  st.lastSubj = subj;
  st.stab.matchMs = moving ? 100 : 250;
  const res = withQuality(
    evaluate({ sceneId: st.sceneId, compId: st.compId, subject: subj, horizon: st.horizon, tilt, memo: st.memo }),
    { shake: st.shake && !st.following }); // 揺れの少ない大きな振り(追いかけ)は手ブレと見なさない
  st.lastRes = res;
  // 傾きだけで判定する場面(建築物)は、判定の部品の準備を待たない
  const usable = st.ready || sc.subject === 'none';
  const out = usable ? st.stab.update(res, now) : { matched: false, instr: null };
  if (out.justMatched) { haptic(); chime(); st.matchedAt = now; }
  // 自動撮影:合った状態が0.5秒続いたら1枚撮る。もう一度撮るのは、一度外れてから
  if (!out.matched) st.autoFired = false;
  else if (st.autoShot && !st.autoFired && res.ok && now - st.matchedAt >= (moving ? 0 : 200) && $('preview').hidden
    && (!st.subject || now - st.detAt < 200) && (!st.shake || st.following) // 見えている主役だけを、揺れていないときに撮る
    && (st.subject || res.target) && !st.autoCand && now - st.sceneAt > 1500) {
    // 主役か目標があるときだけ撮る(何もない画面は撮らない)。場面が決まりきらないうちも撮らない
    st.autoFired = true; shoot(true);
  }
  // 明るさの注意は、同じものが2回続いたら出し、2回続けて消えたら消す
  const warn = usable ? lightWarning(st.light) : null;
  if (st.lightAt !== st.tHeavy) {
    st.lightAt = st.tHeavy;
    if (warn === st.warnPending) st.warnCount++; else { st.warnPending = warn; st.warnCount = 1; }
    if (st.warnCount >= 2) st.warnShown = warn;
  }
  if ($('warn').textContent !== (st.warnShown || '')) { $('warn').textContent = st.warnShown || ''; $('warn').hidden = !st.warnShown; }

  // 表示用の主役は毎フレーム少しずつ追いかける(矢印や枠がなめらかに動く)
  if (subj) {
    const d = st.disp, k = moving ? 0.6 : 0.35;
    st.disp = d && d.label === subj.label
      ? { ...subj, box: lerpBox(d.box, subj.box, k), head: lerpBox(d.head, subj.head, k) }
      : subj;
    // 注目点は、主役の枠の中での位置を保ったまま一緒に動かす
    const ref = subj.head || subj.box, dref = st.disp.head || st.disp.box;
    const fx = (subj.focus.x - ref.x) / (ref.w || 1), fy = (subj.focus.y - ref.y) / (ref.h || 1);
    st.disp.focus = { x: dref.x + dref.w * fx, y: dref.y + dref.h * fy };
  } else st.disp = null;

  const levelThr = sc.level ?? (res.compId === 'suihei' ? 2 : null);
  drawOverlay(ctx, st.view.w, st.view.h, {
    matched: out.matched, instr: out.instr, target: res.target, subject: st.disp,
    err: out.instr && res.instr && out.instr.key === res.instr.key ? res.instr.err : null,
    horizon: st.horizon, showHorizon: (sc.subject === 'horizon' && res.compId !== 'suihei') || res.compId === 'tji',
    guide: res.guide || null,
    ghost: st.model ? ghostShape(sc, res.compId, st.disp) : null,
    example: st.model ? exampleFor(sc, res.compId) : null,
    tilt, showLevel: levelThr != null, levelThr,
  }, now);

  if (!usable) return;
  if (out.matched) setInstr(out.instr.text, true);
  else setInstr(out.instr ? out.instr.text : '');
}

// ---------- 撮る ----------
let shooting = false;
$('shutter').addEventListener('click', () => shoot());
async function shoot(auto = false) {
  if (!video.videoWidth || shooting) return;
  shooting = true;
  $('flash').classList.add('on'); setTimeout(() => $('flash').classList.remove('on'), 60);
  let blob = null;
  // 仕上げに使う、撮った瞬間の情報(傾き・主役・目標)
  const tilt = st.tiltOverride || st.tilt, res = st.lastRes, sc = sceneById(st.sceneId);
  const meta = {
    sceneId: sc.id, roll: tilt?.roll ?? null, elev: tilt?.elev ?? null,
    box: st.lastSubj ? { ...st.lastSubj.box } : null,
    focus: sc.subject === 'horizon' ? (st.horizon?.conf >= 0.5 ? { x: null, y: st.horizon.y } : null) : (st.lastSubj ? { ...st.lastSubj.focus } : null),
    target: res?.target ? (res.target.type === 'line' ? { x: null, y: res.target.y } : { x: res.target.x, y: res.target.y }) : null,
  };
  try {
    // 映像が写真と同じ 4:3 のときだけ高画質で撮る(違うと、合わせた構図と写真の範囲がずれる)
    const r = Math.max(video.videoWidth, video.videoHeight) / Math.min(video.videoWidth, video.videoHeight);
    if (st.imageCapture && Math.abs(r - 4 / 3) < 0.05) {
      try {
        const shot = st.photoSettings ? st.imageCapture.takePhoto(st.photoSettings) : st.imageCapture.takePhoto();
        blob = await Promise.race([shot, new Promise((_, rej) => setTimeout(() => rej(new Error('時間切れ')), 3000))]);
      } catch (e) { console.warn('高画質の撮影に失敗したので映像から切り出します', e); blob = null; }
    }
    if (!blob) {
      const c = document.createElement('canvas');
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.95));
      c.width = c.height = 0; // メモリを返す
    }
  } catch (e) { console.error(e); blob = null; } finally { shooting = false; }
  if (!blob) return;
  // 撮った写真は、このページを閉じるまで手元に残す(多すぎるときは古いものから消す)
  st.photos.push({ blob, url: URL.createObjectURL(blob), at: new Date(), meta });
  if (st.photos.length > 15) URL.revokeObjectURL(st.photos.shift().url);
  $('thumb').style.backgroundImage = `url(${st.photos.at(-1).url})`;
  $('thumb').classList.add('has');
  // 撮れたことが分かるように、サムネイルを一瞬大きくする(自動撮影のときは振動も)
  $('thumb').classList.remove('pop'); void $('thumb').offsetWidth; $('thumb').classList.add('pop');
  if (auto) haptic();
  updateSaveAll();
}

function showPhoto(i) {
  st.shown = Math.max(0, Math.min(st.photos.length - 1, i));
  $('preview-img').src = st.photos[st.shown].url;
  $('preview-count').textContent = `${st.shown + 1} / ${st.photos.length}枚`;
  $('prev').disabled = st.shown === 0; $('next').disabled = st.shown === st.photos.length - 1;
  const p = st.photos[st.shown], m = p.meta;
  if (p.fixedFrom) $('preview-count').textContent += '(仕上げた写真)';
  // 真上から撮った料理などや、猫・物では、水平を直さない
  $('fix-level').hidden = !(m && !p.didLevel && m.roll != null && Math.abs(m.roll) >= 0.4 && Math.abs(m.roll) <= 15
    && !(m.elev != null && Math.abs(m.elev) > 40) && !['cat', 'object', 'food'].includes(m.sceneId));
  const c = m && m.focus && m.target ? cropToTarget(m.focus, m.target) : null;
  const off = m && m.focus && m.target ? Math.hypot((m.focus.x ?? 0) - (m.target.x ?? 0), m.focus.y - m.target.y) : 0;
  // 切ると主役の端がはみ出すときは出さない
  const inside = !c || !m.box || (m.box.x >= c.x - 0.005 && m.box.y >= c.y - 0.005 && m.box.x + m.box.w <= c.x + c.w + 0.005 && m.box.y + m.box.h <= c.y + c.h + 0.005);
  $('fix-crop').hidden = !(c && !p.didCrop && c.w >= 0.6 && c.w < 0.99 && off > 0.02 && inside);
  $('crops').hidden = true; $('crops').innerHTML = '';
  $('best').hidden = !!p.fixedFrom; $('best').disabled = false;
  $('best').textContent = 'ベストな切り抜き';
}

// ---------- 1枚からベストな切り抜きを作る ----------
async function analyzePhoto(img) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const s = Math.min(1, 1024 / Math.max(W, H));
  const c = document.createElement('canvas'); c.width = Math.round(W * s); c.height = Math.round(H * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const objects = st.detector.detectObjects(c), faces = st.detector.detectFaces(c);
  // 地平線(空らしいときだけ使う)
  const hc = document.createElement('canvas'); hc.width = 48; hc.height = Math.round(48 * H / W);
  hc.getContext('2d').drawImage(img, 0, 0, hc.width, hc.height);
  const px = hc.getContext('2d').getImageData(0, 0, hc.width, hc.height).data;
  const hz = horizonFromPixels(px, hc.width, hc.height), light = lightFromPixels(px, hc.width, hc.height, null);
  c.width = c.height = hc.width = hc.height = 0;
  const subject = findSubject('cat', objects, [], null) || findSubject('snap', objects, faces, null);
  const others = objects.filter((o) => !subject || Math.abs(o.x - subject.box.x) + Math.abs(o.y - subject.box.y) > 0.02).filter((o) => o.w * o.h > 0.01);
  const horizon = hz.conf >= 0.8 && light.sky ? hz : null;
  return { W, H, found: !!(subject || horizon), list: bestCrops({ W, H, subject, others, horizon }) };
}
$('best').addEventListener('click', async () => {
  const p = st.photos[st.shown];
  if (!p || st.fixing) return;
  if (!st.ready) { $('best').textContent = '準備中です。少し待ってから押してください'; return; }
  $('best').disabled = true; $('best').textContent = '探しています…';
  let img = null, keepDisabled = false;
  try {
    img = await loadImage(p.blob);
    if (st.photos[st.shown] !== p || $('preview').hidden) return; // 途中で別の写真に移ったら何もしない
    const { list, found } = await analyzePhoto(img);
    if (st.photos[st.shown] !== p || $('preview').hidden) return;
    const box = $('crops'); box.innerHTML = '';
    if (!list.length) {
      $('best').textContent = found ? 'いい切り抜きが見つかりませんでした' : '主役が見つかりませんでした';
      keepDisabled = true; return;
    }
    const W = img.naturalWidth, H = img.naturalHeight;
    for (const cr of list) {
      // 小さな見本を作る
      const t = document.createElement('canvas'); const tw = 240; t.width = tw; t.height = Math.round(tw * (cr.h * H) / (cr.w * W));
      t.getContext('2d').drawImage(img, cr.x * W, cr.y * H, cr.w * W, cr.h * H, 0, 0, t.width, t.height);
      const b = document.createElement('button'); b.type = 'button';
      const im = document.createElement('img'); im.src = t.toDataURL('image/jpeg', 0.8); im.alt = '';
      t.width = t.height = 0;
      b.append(im, `${cr.ratio}・${cr.comp}`);
      b.addEventListener('click', () => addFixed(
        (g, image, w, h) => g.drawImage(image, cr.x * w, cr.y * h, cr.w * w, cr.h * h, 0, 0, cr.w * w, cr.h * h),
        p, null, (w, h) => [cr.w * w, cr.h * h]));
      box.appendChild(b);
    }
    box.hidden = false; $('best').hidden = true;
  } catch (e) {
    console.error(e); $('best').textContent = '切り抜きに失敗しました';
  } finally {
    if (img) URL.revokeObjectURL(img.src);
    $('best').disabled = keepDisabled;
  }
});

// ---------- 撮ったあとの仕上げ(元の写真は残し、直した写真を1枚足す) ----------
async function loadImage(blob) {
  const img = new Image(); img.src = URL.createObjectURL(blob);
  await img.decode(); return img;
}
async function addFixed(draw, from, kind, size = (W, H) => [W, H]) {
  if (st.fixing) return;
  st.fixing = true; $('fix-level').disabled = $('fix-crop').disabled = true;
  $('preview-count').textContent = '仕上げています…';
  for (const b of $('crops').querySelectorAll('button')) b.disabled = true;
  let c = null, blob = null;
  try {
    const img = await loadImage(from.blob);
    const W = img.naturalWidth, H = img.naturalHeight;
    const [cw, ch] = size(W, H);
    c = document.createElement('canvas'); c.width = Math.round(cw); c.height = Math.round(ch);
    const g = c.getContext('2d');
    if (!g) throw new Error('canvas');
    g.imageSmoothingQuality = 'high';
    draw(g, img, W, H);
    URL.revokeObjectURL(img.src);
    blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
  } catch (e) {
    console.error(e);
    $('preview-count').textContent = '仕上げに失敗しました。写真を保存してから、もう一度お試しください';
  } finally {
    if (c) c.width = c.height = 0; // メモリを返す
    st.fixing = false; $('fix-level').disabled = $('fix-crop').disabled = false;
    for (const b of $('crops').querySelectorAll('button')) b.disabled = false;
  }
  if (!blob) return;
  if (kind) from[kind] = true;
  st.photos.push({ blob, url: URL.createObjectURL(blob), at: new Date(), meta: null, fixedFrom: true });
  if (st.photos.length > 15) URL.revokeObjectURL(st.photos.shift().url);
  $('thumb').style.backgroundImage = `url(${st.photos.at(-1).url})`;
  showPhoto(st.photos.length - 1); updateSaveAll();
}
$('fix-level').addEventListener('click', () => {
  const p = st.photos[st.shown]; const a = p.meta.roll * Math.PI / 180;
  addFixed((g, img, W, H) => {
    // 回したあとに角が欠けないよう、少し拡大して切り取る
    const k = Math.min(W / (W * Math.cos(Math.abs(a)) + H * Math.sin(Math.abs(a))), H / (W * Math.sin(Math.abs(a)) + H * Math.cos(Math.abs(a))));
    g.translate(W / 2, H / 2); g.scale(1 / k, 1 / k); g.rotate(a); g.drawImage(img, -W / 2, -H / 2);
  }, p, 'didLevel');
});
$('fix-crop').addEventListener('click', () => {
  const p = st.photos[st.shown]; const c = cropToTarget(p.meta.focus, p.meta.target);
  // 引き伸ばさず、切った大きさのまま書き出す
  addFixed((g, img, W, H) => g.drawImage(img, c.x * W, c.y * H, c.w * W, c.h * H, 0, 0, c.w * W, c.h * H), p, 'didCrop', (W, H) => [c.w * W, c.h * H]);
});
$('thumb').addEventListener('click', () => {
  if (!st.photos.length) return;
  showPhoto(st.photos.length - 1); $('preview').hidden = false;
});
$('prev').addEventListener('click', () => showPhoto(st.shown - 1));
$('next').addEventListener('click', () => showPhoto(st.shown + 1));
$('close').addEventListener('click', () => { $('preview').hidden = true; });
const fileOf = (p) => {
  const type = p.blob.type || 'image/jpeg', ext = type.includes('png') ? 'png' : type.includes('heic') ? 'heic' : 'jpg';
  return new File([p.blob], `kozu-${p.at.toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${st.photos.indexOf(p) + 1}.${ext}`, { type });
};
async function sharePhotos(list) {
  const files = list.map(fileOf);
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); list.forEach((p) => (p.saved = true)); updateSaveAll(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  // 共有が使えないときは、いま表示している1枚だけを開く(保存済みの印は付けない。長押しで保存してもらう)
  const p = list[list.length - 1];
  const a = document.createElement('a'); a.href = p.url; a.download = fileOf(p).name; a.click();
}
function updateSaveAll() {
  const n = st.photos.filter((p) => !p.saved).length;
  $('saveall').hidden = n < 2;
  $('saveall').textContent = `まだ保存していない${n}枚をまとめて保存`;
}
$('save').addEventListener('click', () => { const p = st.photos[st.shown]; if (p) sharePhotos([p]); });
$('saveall').addEventListener('click', () => sharePhotos(st.photos.filter((p) => !p.saved)));

// ---------- 2本指で拡大・縮小 ----------
function updateZoomLabel() {
  const el = $('zoom');
  el.hidden = !st.zoomCaps;
  if (st.zoomCaps) el.textContent = `${(st.zoom / (st.zoom0 || 1)).toFixed(1)}×`;
}
let pinch = null, zoomPending = null;
function applyZoom(z) {
  if (!st.zoomCaps) return;
  if (!Number.isFinite(z)) return;
  const lo = st.zoomCaps.min; // 超広角が使えるなら、1.0×より広くもできる
  st.zoom = Math.max(lo, Math.min(st.zoomCaps.max, (st.zoom0 || lo) * 10, z));
  updateZoomLabel();
  if (zoomPending) return;
  zoomPending = requestAnimationFrame(() => {
    zoomPending = null;
    const track = st.stream?.getVideoTracks()[0];
    track?.applyConstraints({ ...VIDEO_BASE, advanced: [{ zoom: st.zoom }] }).catch((e) => console.warn(e));
  });
}
const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
$('stage').addEventListener('touchstart', (e) => {
  if (e.touches.length === 2 && st.zoomCaps && dist(e.touches) > 10) { pinch = { d: dist(e.touches), z: st.zoom }; e.preventDefault(); }
}, { passive: false });
$('stage').addEventListener('touchmove', (e) => {
  if (pinch && e.touches.length === 2) { applyZoom(pinch.z * dist(e.touches) / pinch.d); e.preventDefault(); }
}, { passive: false });
$('stage').addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch = null; });
// 倍率を押すと、1.0× と一番広い画角(使えるとき)を切り替える
$('zoom').addEventListener('click', () => {
  const wide = st.zoomCaps && st.zoomCaps.min < (st.zoom0 || 1) * 0.9;
  applyZoom(wide && Math.abs(st.zoom - st.zoom0) < 0.01 ? st.zoomCaps.min : (st.zoom0 || 1));
});
$('stage').addEventListener('touchcancel', () => { pinch = null; });

// ---------- オフラインでも開けるように ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn(e));
}
