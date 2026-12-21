// 端末の中だけで動く判定。映像はどこにも送らない。
// 軽い判定:顔と物の位置(MediaPipe)→ 矢印を素早く動かす
// 重い判定:地平線(明るさと色の境目)→ 0.6秒に1回
import { FilesetResolver, ObjectDetector, FaceDetector } from '../vendor/mediapipe/vision_bundle.mjs';
import { OBJECT_EXCLUDE, FOOD_LABELS } from './data.js';

const BASE = new URL('..', import.meta.url).href;

export class Detector {
  constructor() { this.obj = null; this.face = null; this.lastTs = 0; }

  async load(onProgress = () => {}) {
    onProgress('準備中…');
    const fileset = await FilesetResolver.forVisionTasks(BASE + 'vendor/mediapipe/wasm');
    const make = async (Cls, opts, delegate) => Cls.createFromOptions(fileset, {
      ...opts, baseOptions: { ...opts.baseOptions, delegate }, runningMode: 'VIDEO',
    });
    const objOpts = { baseOptions: { modelAssetPath: BASE + 'models/efficientdet_lite0.tflite' }, scoreThreshold: 0.3, maxResults: 6 };
    const faceOpts = { baseOptions: { modelAssetPath: BASE + 'models/blaze_face_short_range.tflite' }, minDetectionConfidence: 0.5 };
    this._make = { make, objOpts, faceOpts };
    try {
      this.obj = await make(ObjectDetector, objOpts, 'GPU');
      this.face = await make(FaceDetector, faceOpts, 'GPU');
      this.delegate = 'GPU';
    } catch (e) {
      console.warn('GPU が使えないので CPU で動かします', e);
      await this.useCPU();
    }
    onProgress('');
  }

  // GPU での判定が続けて失敗するときに CPU に切り替える
  async useCPU() {
    const { make, objOpts, faceOpts } = this._make;
    try { this.obj?.close(); this.face?.close(); } catch {}
    this.obj = await make(ObjectDetector, objOpts, 'CPU');
    this.face = await make(FaceDetector, faceOpts, 'CPU');
    this.delegate = 'CPU';
  }

  ts() { // detectForVideo は単調に増える時刻が必要
    const t = performance.now();
    this.lastTs = t > this.lastTs ? t : this.lastTs + 1;
    return this.lastTs;
  }

  // 結果は映像に対する割合の箱 {x,y,w,h,label,score}
  detectObjects(video) {
    const W = video.videoWidth || video.width, H = video.videoHeight || video.height;
    const r = this.obj.detectForVideo(video, this.ts());
    return r.detections.map((d) => ({
      x: d.boundingBox.originX / W, y: d.boundingBox.originY / H,
      w: d.boundingBox.width / W, h: d.boundingBox.height / H,
      label: d.categories[0].categoryName, score: d.categories[0].score,
    }));
  }

  detectFaces(video) {
    const W = video.videoWidth || video.width, H = video.videoHeight || video.height;
    const r = this.face.detectForVideo(video, this.ts());
    return r.detections.map((d) => ({
      x: d.boundingBox.originX / W, y: d.boundingBox.originY / H,
      w: d.boundingBox.width / W, h: d.boundingBox.height / H, score: d.categories[0]?.score ?? 1,
    }));
  }
}

const clip = (b) => {
  const x = Math.max(0, b.x), y = Math.max(0, b.y);
  return { ...b, x, y, w: Math.min(1, b.x + b.w) - x, h: Math.min(1, b.y + b.h) - y };
};
const center = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const area = (b) => b.w * b.h;
const iou = (a, b) => {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return i / (area(a) + area(b) - i || 1);
};

// 前回の主役に近いものを優先して、主役が入れ替わらないようにする
function pick(cands, prev, scoreFn) {
  if (!cands.length) return null;
  return cands.reduce((best, c) => {
    const s = scoreFn(c) + (prev ? iou(c, prev) * 0.5 : 0);
    return !best || s > best.s ? { c, s } : best;
  }, null).c;
}

// 猫の顔の位置の見当(体の箱の上の方)。体が横長なら顔は上の端寄り
export function catHead(b) {
  const s = Math.min(b.w, b.h * 1.2) * 0.55;
  const hw = Math.min(b.w, s), hh = Math.min(b.h, s);
  return { x: b.x + b.w / 2 - hw / 2, y: b.y, w: hw, h: hh };
}

/** 場面ごとに主役を決める。返り値 {box, focus, head|null, label} */
export function findSubject(kind, objects, faces, prev) {
  const prevBox = prev?.box;
  if (kind === 'cat') {
    const cats = objects.filter((o) => o.label === 'cat' || o.label === 'dog');
    const c = pick(cats, prevBox, (o) => o.score + area(o));
    if (!c) return null;
    const box = clip(c);
    // 横長(寝そべっている)ときは顔がどちらの端か分からないので、体の中心を主役にする
    if (box.w > box.h * 1.3) return { box, head: null, focus: { x: box.x + box.w / 2, y: box.y + box.h * 0.4 }, label: c.label };
    const head = catHead(box);
    return { box, head, focus: center(head), label: c.label };
  }
  if (kind === 'person' || kind === 'snap') {
    const people = objects.filter((o) => o.label === 'person');
    const f = pick(faces, prev?.head, (o) => o.score + area(o) * 4);
    if (f) {
      const head = clip(f);
      const body = people.find((p) => {
        const c = center(head);
        return c.x > p.x && c.x < p.x + p.w && c.y > p.y && c.y < p.y + p.h;
      });
      return { box: body ? clip(body) : head, head, focus: center(head), label: 'face' };
    }
    const p = pick(people, prevBox, (o) => o.score + area(o));
    if (p) {
      const box = clip(p);
      // 顔が取れないとき(遠い人)は、体の箱の上の方を頭とみなす
      const head = { x: box.x + box.w * 0.35, y: box.y, w: box.w * 0.3, h: Math.min(box.h * 0.14, box.w * 0.4) };
      return { box, head, focus: center(head), label: 'person' };
    }
    if (kind === 'person') return null;
  }
  if (kind === 'food') {
    // 料理・飲み物:大きいものを優先(お皿・カップ)。前の主役に近いものも優先
    const foods = objects.filter((o) => FOOD_LABELS.has(o.label) && area(o) < 0.95);
    const f = pick(foods, prevBox, (o) => o.score + Math.sqrt(area(o)) * 1.5);
    if (!f) return null;
    const box = clip(f);
    return { box, head: null, focus: center(box), label: f.label };
  }
  // 物(スナップで人がいないときも)
  const things = objects.filter((o) => !OBJECT_EXCLUDE.has(o.label) && area(o) < 0.9);
  const t = pick(things, prevBox, (o) => {
    const c = center(o);
    return o.score + Math.sqrt(area(o)) - Math.hypot(c.x - 0.5, c.y - 0.5) * 0.5;
  });
  if (!t) return null;
  const box = clip(t);
  return { box, head: null, focus: center(box), label: t.label };
}

/** 箱をずらす(動きの予測に使う) */
export function shiftSubject(s, dx, dy) {
  if (!s || (!dx && !dy)) return s;
  const sh = (b) => (b ? { ...b, x: b.x + dx, y: b.y + dy } : b);
  return { ...s, box: sh(s.box), head: sh(s.head), focus: { x: s.focus.x + dx, y: s.focus.y + dy } };
}

/** 主役の箱をなめらかにする(ちらつき防止) */
export function smoothSubject(prev, next, a = 0.5) {
  if (!prev || !next || prev.label !== next.label) return next;
  const mix = (p, n) => (p && n ? { x: p.x + (n.x - p.x) * a, y: p.y + (n.y - p.y) * a, w: p.w + (n.w - p.w) * a, h: p.h + (n.h - p.h) * a } : n);
  const box = mix(prev.box, next.box), head = mix(prev.head, next.head);
  const focus = head ? center(head) : center(box);
  return { ...next, box, head, focus };
}

// ---- 重い判定:地平線 ----
const HC = { w: 48, h: 64 };
let hCanvas = null;

/**
 * 空と地面の境目を探す。行ごとの明るさと青さの平均が、上と下で一番大きく変わる行を境目とする。
 * 返り値 {y, conf} (y は映像の上からの割合、conf は 0〜1 の確からしさ)
 */
export function findHorizon(video, box = null) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const w = HC.w, h = Math.round(HC.w * vh / vw);
  if (!hCanvas) hCanvas = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  hCanvas.width = w; hCanvas.height = h;
  const ctx = hCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  return { ...horizonFromPixels(px, w, h), light: lightFromPixels(px, w, h, box) };
}

/**
 * 明るさを見る。画面全体が暗い → dark、主役が周りよりずっと暗く背景が明るい → backlit
 */
export function lightFromPixels(px, w, h, box) {
  const lum = (i) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  let all = 0;
  for (let i = 0; i < w * h; i++) all += lum(i * 4);
  all /= w * h;
  let backlit = false;
  if (box) {
    const x0 = Math.max(0, Math.floor(box.x * w)), x1 = Math.min(w, Math.ceil((box.x + box.w) * w));
    const y0 = Math.max(0, Math.floor(box.y * h)), y1 = Math.min(h, Math.ceil((box.y + box.h) * h));
    let s = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { s += lum((y * w + x) * 4); n++; }
    // 背景が白くとんでいて、主役がそれよりずっと暗いときだけ逆光とする(黒い猫や暗い服でまちがえない)
    let clip = 0;
    for (let i = 0; i < w * h; i++) if (lum(i * 4) >= 245) clip++;
    if (n > 4) backlit = clip / (w * h) > 0.15 && s / n < all * 0.5;
  }
  // 空らしさ:上から3割が明るく、むらが少なく、青みか白っぽい
  const th = Math.max(1, Math.floor(h * 0.3));
  let ts = 0, ts2 = 0, tb = 0;
  for (let y = 0; y < th; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, l = lum(i); ts += l; ts2 += l * l; tb += px[i + 2] - px[i];
  }
  const tn = th * w, tm = ts / tn, tsd = Math.sqrt(Math.max(0, ts2 / tn - tm * tm));
  const sky = tm > 120 && tsd < 28 && tb / tn > -5;
  return { mean: all, dark: all < 40, backlit, sky };
}

export function horizonFromPixels(px, w, h) {
  const L = new Float32Array(h), Bl = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let sl = 0, sb = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2];
      sl += 0.299 * r + 0.587 * g + 0.114 * b;
      sb += b - r;
    }
    L[y] = sl / w; Bl[y] = sb / w;
  }
  // 累積和で、各行の上と下の平均を出す
  const cs = (a) => { const c = new Float32Array(h + 1); for (let i = 0; i < h; i++) c[i + 1] = c[i] + a[i]; return c; };
  const cL = cs(L), cB = cs(Bl);
  let best = -1, by = 0;
  const lo = Math.floor(h * 0.08), hi = Math.ceil(h * 0.92);
  for (let y = lo; y < hi; y++) {
    const upL = cL[y] / y, dnL = (cL[h] - cL[y]) / (h - y);
    const upB = cB[y] / y, dnB = (cB[h] - cB[y]) / (h - y);
    // 空は上が明るく青い。上の方が明るい/青い向きだけを数える
    const s = Math.max(0, upL - dnL) + 0.7 * Math.max(0, upB - dnB);
    // 上下それぞれがまとまっているほど高く(ばらつきで割る)
    const sc = s * Math.sqrt((y / h) * (1 - y / h));
    if (sc > best) { best = sc; by = y; }
  }
  // 境目の行の上下で、行ごとの値がはっきり変わっているかも見る(ぼんやりした景色を外す)
  const conf = Math.max(0, Math.min(1, (best - 6) / 18));
  return { y: (by + 0.5) / h, conf };
}

// ---- 傾き ----
/**
 * DeviceOrientation の beta/gamma から、画面に対する回転(roll)とカメラの上下の向き(elev)を出す。
 * 画面の向き(縦/横)も考える。単位は度。
 */
export function tiltFromOrientation(beta, gamma, screenAngle = 0) {
  const d2r = Math.PI / 180, b = beta * d2r, g = gamma * d2r;
  // 端末の座標で見た「下」の向き
  const dx = Math.sin(g) * Math.cos(b), dy = -Math.sin(b), dz = -Math.cos(g) * Math.cos(b);
  // 画面の向きに合わせて回す
  const a = -screenAngle * d2r; // 画面が反時計回りに angle 度回っている
  const sx = dx * Math.cos(a) + dy * Math.sin(a);
  const sy = -dx * Math.sin(a) + dy * Math.cos(a);
  const flat = Math.hypot(sx, sy);
  const roll = flat < 0.35 ? null : Math.atan2(sx, -sy) / d2r; // ほぼ平らに置いたときは測らない
  const elev = Math.asin(Math.max(-1, Math.min(1, dz))) / d2r; // カメラ(背面)が水平より上を向くと正
  return { roll, elev };
}
