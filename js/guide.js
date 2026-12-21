// 仕組み:主役の位置・大きさとスマホの傾きから、次にやることを1つだけ決める。
// 座標はすべてカメラ映像に対する割合(0〜1、yは下向き)。画面や端末に依存しない純粋な関数にしてある。
import { SCENES, COMPOSITIONS, TEXT, MISSING_TEXT, OBJECT_EXCLUDE, FOOD_LABELS } from './data.js';

export const sceneById = (id) => SCENES.find((s) => s.id === id) || SCENES[0];

const THIRDS = [1 / 3, 2 / 3];
// 主役が見つからないときにも出しておく線
const GUIDE_ONLY = { lji: { type: 'L', x: 1 / 3, y: 2 / 3 }, shikaku: { type: 'rect', m: 0.1 }, tji: { type: 'T', x: 0.5, y: 0.5 } };

function word(key, big) {
  const t = TEXT[key];
  return Array.isArray(t) ? t[big ? 1 : 0] : t;
}

// 主役を (dx, dy) だけ画面の中で動かしたいとき、スマホを動かす向きを1つ選ぶ
function moveInstr(dx, dy, kind = 'move') {
  const big = Math.max(Math.abs(dx), Math.abs(dy)) > 0.2;
  if (Math.abs(dx) >= Math.abs(dy)) {
    // 主役を右へ動かしたい → スマホを左へ
    const dir = dx > 0 ? 'left' : 'right';
    return { key: dir, text: word(dir, big), arrow: { type: 'move', dir } };
  }
  // 主役を下へ動かしたい → スマホを上へ(上に向ける)
  const dir = dy > 0 ? 'up' : 'down';
  const key = kind === 'aim' ? (dir === 'up' ? 'aimUp' : 'aimDown') : dir;
  return { key, text: word(key, big), arrow: { type: 'move', dir } };
}

function zoomInstr(dir, big) {
  const key = dir === 'in' ? 'closer' : 'back';
  return { key, text: word(key, big), arrow: { type: 'zoom', dir } };
}

// --- 個々の判定。合っていれば null、ずれていれば指示を返す ---

function checkLevel(tilt, thr) {
  if (!tilt || thr == null || tilt.roll == null) return null;
  if (Math.abs(tilt.roll) <= thr) return null;
  // roll>0 は時計回りに傾いている → 反時計回りに戻す
  return {
    key: 'rotate', text: word('rotate'),
    arrow: { type: 'rotate', dir: tilt.roll > 0 ? 'ccw' : 'cw' },
    err: Math.abs(tilt.roll),
  };
}

function checkVertical(tilt, thr) {
  if (!tilt || thr == null || tilt.elev == null) return null;
  if (Math.abs(tilt.elev) <= thr) return null;
  // elev>0 はカメラが上を向いている → 下に向ける
  const dir = tilt.elev > 0 ? 'down' : 'up';
  return { key: 'upright', text: word('upright'), arrow: { type: 'tilt', dir }, err: Math.abs(tilt.elev) };
}

function checkEdges(box, m = 0.012) {
  if (!box) return null;
  const L = box.x < m, R = box.x + box.w > 1 - m, T = box.y < m, B = box.y + box.h > 1 - m;
  if ((L && R) || (T && B)) return zoomInstr('out', false);
  if (L) return moveInstr(0.1, 0);
  if (R) return moveInstr(-0.1, 0);
  if (T) return moveInstr(0, 0.1);
  if (B) return moveInstr(0, -0.1);
  return null;
}

function checkPoint(focus, target, tol) {
  const dx = target.x - focus.x, dy = target.y - focus.y;
  if (Math.abs(dx) <= tol && Math.abs(dy) <= tol) return null;
  // 片方の軸だけずれているときは、その軸だけで指示する
  const ix = Math.abs(dx) > tol ? dx : 0, iy = Math.abs(dy) > tol ? dy : 0;
  return { ...moveInstr(ix, iy), err: Math.hypot(dx, dy) };
}

// 一番近い三分割の交点。前回の交点はよほど近い別の点がなければ使い続ける(ちらつき防止)
function nearestThird(focus, memo, rows) {
  const pts = [];
  for (const y of rows) for (const x of THIRDS) pts.push({ x, y });
  const d = (p) => Math.hypot(p.x - focus.x, p.y - focus.y);
  let best = pts.reduce((a, b) => (d(b) < d(a) ? b : a));
  if (memo.third) {
    const prev = pts.find((p) => p.x === memo.third.x && p.y === memo.third.y);
    if (prev && d(prev) - d(best) < 0.12) best = prev;
  }
  memo.third = best;
  return best;
}

function nearestLine(y, targets, memo) {
  let best = targets.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a));
  if (memo.line != null && targets.includes(memo.line) && Math.abs(memo.line - y) - Math.abs(best - y) < 0.12) best = memo.line;
  memo.line = best;
  return best;
}

// 目標の枠:主役の枠(顔があれば顔)を、注目点が目標点に来るように平行移動したもの
function targetFrame(subject, pt) {
  const ref = subject.head || subject.box;
  const offX = subject.focus.x - (ref.x + ref.w / 2), offY = subject.focus.y - (ref.y + ref.h / 2);
  return { type: 'point', x: pt.x, y: pt.y, w: ref.w, h: ref.h, cx: pt.x - offX, cy: pt.y - offY };
}

// --- 構図ごとの判定 ---

function evalSubjectComp(compId, scene, subject, tol, memo, env = {}) {
  const head = subject.head;
  const tilt = env.tilt;
  switch (compId) {
    case 'lji': {
      // L字:飲み物やデザートを下の交点(左右どちらか近い方)に置き、反対側の上を空ける
      const pt = nearestThird(subject.focus, memo, [2 / 3]);
      const target = targetFrame(subject, pt);
      const guide = { type: 'L', x: pt.x, y: pt.y };
      const big = Math.max(subject.box.w, subject.box.h);
      if (big > 0.55) return { instr: { ...zoomInstr('out', big > 0.75), first: true }, target, guide };
      if (big < 0.15) return { instr: zoomInstr('in', big < 0.08), target, guide };
      return { instr: checkPoint(subject.focus, pt, tol), target, guide };
    }
    case 'shikaku': {
      // 真上から:カメラを真下に向け、お皿を真ん中に、まわりに少し余白
      const guide = { type: 'rect', m: 0.1 };
      const pt = { x: 0.5, y: 0.5 };
      const target = { type: 'point', x: 0.5, y: 0.5, w: 0.8, h: 0.8, cx: 0.5, cy: 0.5 };
      // 向きが測れないのに「合った」と出さない
      if (!tilt || tilt.elev == null) return { instr: { key: 'noTilt', text: TEXT.noTilt, arrow: null, first: true }, target: null, guide };
      {
        const lim = memo.matched ? -60 : -68;
        if (tilt.elev > lim) {
          return { instr: { key: 'overhead', text: word('overhead', tilt.elev > -45), arrow: { type: 'tilt', dir: 'down' }, err: (tilt.elev + 90) / 90, first: true }, target: null, guide };
        }
      }
      const c = { x: subject.box.x + subject.box.w / 2, y: subject.box.y + subject.box.h / 2 };
      const big = Math.max(subject.box.w, subject.box.h);
      if (big < 0.45) return { instr: zoomInstr('in', big < 0.25), target, guide };
      if (big > 0.92) return { instr: zoomInstr('out', false), target, guide };
      return { instr: checkPoint(c, pt, tol * 1.5), target, guide };
    }
    case 'tji': {
      // T字:人を左右の真ん中に。地平線は頭にかからず、胸のあたりを通す(スマホの高さで変わる)
      const ref = head || subject.box;
      const pt = { x: 0.5, y: subject.focus.y };
      const target = targetFrame(subject, pt);
      const lv = checkLevel(tilt, 2 * (memo.matched ? 1.7 : 1));
      if (lv) return { instr: { ...lv, first: true }, target, guide: { type: 'T', x: 0.5, y: env.horizon?.y ?? 0.5 } };
      const hz = env.horizon && env.horizon.conf >= 0.5 ? env.horizon : null;
      const hb = ref.y + ref.h;
      const lo = hb + 0.02, hi = Math.max(lo + 0.05, Math.min(0.95, hb + Math.max(0.12, ref.h * 2.5)));
      const wantY = Math.min(hi, hb + Math.max(0.05, ref.h * 0.8));
      const guide = { type: 'T', x: 0.5, y: hz ? wantY : 0.5 };
      const px = checkPoint(subject.focus, { x: 0.5, y: subject.focus.y }, tol);
      if (px) return { instr: px, target, guide };
      if (hz) {
        const slack = memo.matched ? 0.03 : 0;
        // 地平線が頭にかかる・上すぎる → スマホを低く。下すぎる → 高く
        if (hz.y < lo - slack) return { instr: { key: 'lower', text: word('lower', lo - hz.y > 0.12), arrow: { type: 'move', dir: 'down' }, err: lo - hz.y }, target, guide };
        if (hz.y > hi + slack) return { instr: { key: 'higher', text: word('higher', hz.y - hi > 0.12), arrow: { type: 'move', dir: 'up' }, err: hz.y - hi }, target, guide };
      }
      return { instr: null, target, guide };
    }
    case 'mesen': {
      // 猫の目の高さ:上から見下ろさない(スマホが下を向きすぎていたら、しゃがんでもらう)。顔は上の交点に
      const r = evalSubjectComp('sanbun', scene, subject, tol, memo, env);
      if (tilt && tilt.elev != null) {
        const lim = memo.matched ? -32 : -25;
        if (tilt.elev < lim) {
          return { instr: { key: 'crouch', text: word('crouch', tilt.elev < -40), arrow: { type: 'move', dir: 'down' }, err: (lim - tilt.elev) / 60, first: true }, target: r.target };
        }
      }
      return r;
    }
    case 'kao': {
      // 顔アップ:猫の顔(取れないときは体)を画面の真ん中に大きく
      const ref = head || subject.box;
      const size = head ? ref.h : Math.max(ref.w, ref.h);
      const want = head ? 0.38 : 0.6;
      const pt = { x: 0.5, y: head ? 0.45 : 0.5 };
      const k = Math.max(1, want / size);
      const target = { type: 'point', x: pt.x, y: pt.y, w: ref.w * k, h: ref.h * k, cx: pt.x, cy: pt.y };
      const slack = memo.matched ? 0.06 : 0;
      if (size < want - slack) return { instr: zoomInstr('in', size < want * 0.5), target };
      if (size > 0.85) return { instr: zoomInstr('out', false), target };
      return { instr: checkPoint(subject.focus, pt, tol * 2), target };
    }
    case 'sanbun': {
      // 顔があるときは上の交点に置く
      const rows = head ? [1 / 3] : THIRDS;
      const pt = nearestThird(subject.focus, memo, rows);
      const target = targetFrame(subject, pt);
      // 交点に置くと枠が画面からはみ出すほど大きいときは、先に離れてもらう(左右の往復を防ぐ)
      const b = subject.box, mx = pt.x - subject.focus.x, my = pt.y - subject.focus.y;
      const over = Math.max(-(b.x + mx), b.x + b.w + mx - 1, -(b.y + my), b.y + b.h + my - 1);
      const fits = b.w < 0.95 && b.h < 0.95;
      // 体が画面からはみ出してよい人の写真では見ない(猫・物だけ)
      if (scene.always.includes('hashi') && over > 0.02) return { instr: { ...zoomInstr('out', !fits), first: true }, target };
      return { instr: checkPoint(subject.focus, pt, tol), target };
    }
    case 'hinomaru': {
      const pt = { x: 0.5, y: 0.5 };
      const c = { x: subject.box.x + subject.box.w / 2, y: subject.box.y + subject.box.h / 2 };
      const target = { type: 'point', x: 0.5, y: 0.5, w: Math.max(subject.box.w, 0.5), h: Math.max(subject.box.h, 0.5), cx: 0.5, cy: 0.5 };
      const big = Math.max(subject.box.w, subject.box.h);
      if (big < 0.35) return { instr: zoomInstr('in', big < 0.2), target };
      return { instr: checkPoint(c, pt, tol), target };
    }
    case 'yori': {
      const ref = scene.subject === 'person' && head ? head : subject.box;
      const size = scene.subject === 'person' && head ? ref.h : Math.max(ref.w, ref.h);
      const want = scene.subject === 'person' && head ? 0.3 : 0.6;
      const tooBig = scene.subject === 'person' && head ? 0.65 : 0.97;
      const pt = { x: 0.5, y: head ? 0.42 : 0.5 };
      const target = { type: 'point', x: pt.x, y: pt.y, w: ref.w * Math.max(1, want / size), h: ref.h * Math.max(1, want / size), cx: pt.x, cy: pt.y };
      const slack = memo.matched ? 0.06 : 0;
      if (size < want - slack) return { instr: zoomInstr('in', size < want * 0.5), target };
      if (size > tooBig + slack) return { instr: zoomInstr('out', false), target };
      return { instr: checkPoint(subject.focus, pt, tol * 2.5), target };
    }
    case 'zujou': {
      if (!head) return evalSubjectComp('sanbun', scene, subject, tol, memo, env);
      if (head.h < 0.05) return { instr: zoomInstr('in', true), target: null };
      const top = Math.max(0, head.y - head.h * 0.35); // 髪の分
      const lo = memo.matched ? 0.04 : 0.06, hi = memo.matched ? 0.2 : 0.16;
      const want = 0.1;
      const target = { type: 'point', x: subject.focus.x, y: subject.focus.y + (want - top), w: head.w, h: head.h, cx: subject.focus.x, cy: subject.focus.y + (want - top) };
      if (top < lo) return { instr: { ...moveInstr(0, want - top, 'aim'), err: want - top }, target };
      if (top > hi) return { instr: { ...moveInstr(0, want - top, 'aim'), err: top - want }, target };
      return { instr: null, target };
    }
    case 'hashi':
      return { instr: checkEdges(subject.box), target: null };
    default:
      return { instr: null, target: null };
  }
}

/**
 * 次の指示を1つ決める。
 * @param {object} s
 *   s.sceneId, s.compId
 *   s.subject  {box, focus, head?} | null
 *   s.horizon  {y, conf} | null
 *   s.tilt     {roll, elev} | null  (度)
 *   s.memo     判定の間で持ち越す小さな記憶(交点のちらつき防止、合っている状態)
 */
export function evaluate(s) {
  const scene = sceneById(s.sceneId);
  const compId = scene.comps.includes(s.compId) ? s.compId : scene.comps[0];
  const memo = s.memo || {};
  // 動いている主役(猫など)は、少し甘めに「合った」とする
  const tol = memo.matched || memo.moving ? 0.075 : 0.05;
  const loose = memo.matched ? 1.7 : 1;
  const out = (instr, target, extra = {}) => ({ ok: !instr, instr: instr || { key: 'ok', text: TEXT.ok, arrow: null }, target, compId, ...extra });

  // 1. 傾き(風景・建物・スナップ。水平・垂直を選んだときはどの場面でも)
  const levelThr = scene.level ?? (compId === 'suihei' ? 2 : null);
  const tiltKnown = s.tilt && s.tilt.roll != null;
  // 傾きが測れないのに「合った」と出さない
  const needTilt = levelThr != null && (scene.subject === 'none' || compId === 'suihei' ||
    (scene.subject === 'horizon' && !(s.horizon && s.horizon.conf >= 0.5)) || (scene.subject === 'snap' && !s.subject));
  if (needTilt && !tiltKnown) {
    const text = s.tilt ? TEXT.upright[0] : TEXT.noTilt;
    return { ok: false, instr: { key: 'noTilt', text, arrow: null }, target: null, compId, missing: true };
  }
  const lv = checkLevel(s.tilt, levelThr == null ? null : levelThr * loose);
  if (lv) return out(lv, null);
  if (scene.vertical) {
    const vt = checkVertical(s.tilt, scene.vertical * loose);
    if (vt) return out(vt, null);
  }

  // 2. 地平線を使う場面
  if (scene.subject === 'horizon') {
    if (compId === 'suihei' || !s.horizon || s.horizon.conf < 0.5) return out(null, null, { noHorizon: compId !== 'suihei' && !s.horizon });
    const ty = nearestLine(s.horizon.y, scene.horizonTargets, memo);
    const dy = ty - s.horizon.y;
    const target = { type: 'line', y: ty };
    if (Math.abs(dy) <= tol) return out(null, target);
    return out({ ...moveInstr(0, dy, 'aim'), err: Math.abs(dy) }, target);
  }
  if (scene.subject === 'none') return out(null, null);

  // 3. 主役を使う場面
  if (!s.subject) {
    if (scene.subject === 'snap') return out(null, null); // 主役がなくても水平がそろえば撮れる
    return { ok: false, instr: { key: 'missing', text: MISSING_TEXT[scene.subject], arrow: null }, target: null, compId, missing: true, guide: GUIDE_ONLY[compId] || null };
  }
  // 構図の目標は常に見せる。端で切れているなど先に直すことがあれば、指示はそちらを出す
  const env = { tilt: s.tilt, horizon: s.horizon };
  const r = evalSubjectComp(compId, scene, s.subject, tol, memo, env);
  const g = { guide: r.guide || null };
  if (r.instr?.first) return out(r.instr, r.target, g);
  if (!COMPOSITIONS[compId]?.skipAlways) {
    for (const a of scene.always) {
      if (a === compId) continue;
      const pre = evalSubjectComp(a, scene, s.subject, tol, memo, env);
      if (pre.instr) return out(pre.instr, r.target, g);
    }
  }
  return out(r.instr, r.target, g);
}

/** 構図が合っていても、ブレそうなときは合図を出さない(撮る前の品質チェック) */
export function withQuality(res, q) {
  if (!res.ok || !q) return res;
  if (q.shake) return { ...res, ok: false, instr: { key: 'steady', text: TEXT.steady, arrow: null } };
  return res;
}

/** 明るさの注意(合図は止めず、小さく知らせるだけ) */
export function lightWarning(q) {
  if (!q) return null;
  if (q.dark) return TEXT.dark;
  if (q.backlit) return TEXT.backlit;
  return null;
}

/**
 * 表示を落ち着かせる。指示は少しの間固定し、合った状態は少し続いてから出す。
 */
export class Stabilizer {
  constructor({ holdMs = 700, switchMs = 350, matchMs = 250, unmatchMs = 400 } = {}) {
    Object.assign(this, { holdMs, switchMs, matchMs, unmatchMs });
    this.shown = null; this.shownAt = 0;
    this.cand = null; this.candAt = 0;
    this.matched = false; this.okSince = null; this.ngSince = null;
  }
  reset() { this.shown = null; this.cand = null; this.matched = false; this.okSince = this.ngSince = null; }
  update(res, now) {
    let justMatched = false;
    if (res.ok) {
      this.ngSince = null;
      if (this.okSince == null) this.okSince = now;
      if (!this.matched && now - this.okSince >= this.matchMs) { this.matched = true; justMatched = true; }
    } else {
      this.okSince = null;
      if (this.ngSince == null) this.ngSince = now;
      if (this.matched && now - this.ngSince >= this.unmatchMs) this.matched = false;
    }
    if (this.matched) {
      this.shown = res.ok ? res.instr : this.shown; this.cand = null;
      return { matched: true, justMatched, instr: { key: 'ok', text: TEXT.ok, arrow: null } };
    }
    const next = res.ok ? null : res.instr; // 合いかけているときは前の指示を残す
    if (!next) {
      // 「画面に入れて」などの案内は、合ったら残さない
      if (this.shown && (this.shown.key === 'missing' || this.shown.key === 'noTilt')) this.shown = null;
      return { matched: false, justMatched, instr: this.shown };
    }
    if (!this.shown || this.shown.key === 'ok' || res.missing || this.shown.key === 'missing') {
      this.shown = next; this.shownAt = now; this.cand = null;
    } else if (next.key === this.shown.key) {
      this.shown = next; this.cand = null; // 同じ指示なら文言(少し/大きく)だけ更新
    } else {
      if (!this.cand || this.cand.key !== next.key) { this.cand = next; this.candAt = now; }
      if (now - this.shownAt >= this.holdMs && now - this.candAt >= this.switchMs) {
        this.shown = next; this.shownAt = now; this.cand = null;
      }
    }
    return { matched: false, justMatched, instr: this.shown };
  }
}

export { COMPOSITIONS };

/**
 * おまかせ:写っているものから場面を選ぶ(軽い判定の結果だけで決める)。
 * current は今の場面。今の場面を続ける条件は少し緩くして、行ったり来たりを防ぐ。
 * sky は「画面の上の方が空らしい(明るく、むらが少ない)」かどうか。
 */
export function guessScene({ objects = [], faces = [], horizon = null, tilt = null, sky = false, current = null }) {
  const area = (b) => b.w * b.h;
  const keep = (id, a, b) => (current === id ? a : b);
  const cat = objects.find((o) => (o.label === 'cat' || o.label === 'dog') && area(o) > keep('cat', 0.008, 0.015));
  if (cat) return 'cat';
  const bigFace = faces.find((f) => f.h > keep('person', 0.04, 0.06));
  const people = objects.filter((o) => o.label === 'person');
  if (bigFace || people.some((p) => area(p) > keep('person', 0.05, 0.08))) return 'person';
  if (people.length) return 'snap';
  const food = objects.find((o) => FOOD_LABELS.has(o.label) && area(o) > keep('food', 0.015, 0.025) && area(o) < 0.95);
  if (food) return 'food';
  const thing = objects.find((o) => !OBJECT_EXCLUDE.has(o.label) && area(o) > keep('object', 0.02, 0.03) && area(o) < 0.9);
  if (thing) return 'object';
  const elev = tilt && tilt.elev != null ? tilt.elev : 0;
  // 空らしさがあるときだけ、空・自然にする(室内の壁と床の境目を地平線とまちがえない)
  if (sky && elev > 12) return 'sky';
  if (elev > 12) return 'building';
  if (sky && horizon && horizon.conf >= 0.8) return elev > 5 ? 'sky' : 'nature';
  return 'snap';
}

/** 撮ったあとの切り取り:注目点が目標点に来る、元と同じ縦横比の一番大きな枠(割合)。無理なら null */
export function cropToTarget(focus, target) {
  const lim = (f, t) => {
    if (t == null || f == null) return 1;
    const a = t > 0 ? f / t : 1, b = t < 1 ? (1 - f) / (1 - t) : 1;
    return Math.min(a, b);
  };
  const c = Math.min(1, lim(focus.x, target.x), lim(focus.y, target.y));
  if (!(c > 0)) return null;
  const x = target.x == null ? (1 - c) / 2 : focus.x - target.x * c;
  const y = target.y == null ? (1 - c) / 2 : focus.y - target.y * c;
  return { x: Math.max(0, x), y: Math.max(0, y), w: c, h: c };
}
