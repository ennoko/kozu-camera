// 1枚の写真から、構図の良い切り抜きの候補を作って点数をつける(端末の中だけで計算する)。
// 座標はすべて写真に対する割合(0〜1)。W/H は写真の画素数(縦横比のために使う)。

const THIRDS = [1 / 3, 2 / 3];

const area = (b) => b.w * b.h;
function inter(a, b) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}
const iou = (a, b) => { const i = inter(a, b); return i / (area(a) + area(b) - i || 1); };
const inside = (b, c, m = 0) => b.x >= c.x + m * c.w && b.y >= c.y + m * c.h && b.x + b.w <= c.x + c.w * (1 - m) && b.y + b.h <= c.y + c.h * (1 - m);
// 主役が写真の端に触れている辺は、切り抜きもその端までとっていればよい(もともと写っていない部分は求めない)
function insideEdgeAware(b, c, m) {
  const E = 0.01;
  const L = b.x <= E ? c.x <= E : b.x >= c.x + m * c.w;
  const T = b.y <= E ? c.y <= E : b.y >= c.y + m * c.h;
  const R = b.x + b.w >= 1 - E ? c.x + c.w >= 1 - E : b.x + b.w <= c.x + c.w * (1 - m);
  const B = b.y + b.h >= 1 - E ? c.y + c.h >= 1 - E : b.y + b.h <= c.y + c.h * (1 - m);
  return L && T && R && B;
}

// 写真の座標の箱を、切り抜きの中の座標(割合)に直す
const toCrop = (b, c) => ({ x: (b.x - c.x) / c.w, y: (b.y - c.y) / c.h, w: b.w / c.w, h: b.h / c.h });

function ratiosFor(W, H) {
  const orig = W / H;
  const list = [{ name: '元の比率', r: orig }, { name: '正方形', r: 1 }];
  list.push(orig < 1 ? { name: '4:5', r: 4 / 5 } : { name: '16:9', r: 16 / 9 });
  return list;
}

/**
 * 候補を作る。
 * @param {object} p
 *   W, H        写真の画素数
 *   subject     {box, head|null, focus, label} 主役(なければ null)
 *   others      ほかに写っているものの箱(切り抜きの端で半端に切らないため)
 *   horizon     {y} 地平線(なければ null)
 * @returns 点数の高い順に最大 n 個 [{x,y,w,h, ratio, comp, score}]
 */
export function bestCrops({ W, H, subject = null, others = [], horizon = null, n = 3 }) {
  if (!subject && !horizon) return [];
  const cands = [];
  for (const ratio of ratiosFor(W, H)) {
    // その比率で入る一番大きな切り抜き(割合)
    const maxW = Math.min(1, (H * ratio.r) / W), maxH = Math.min(1, W / ratio.r / H);
    for (const s of [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.34]) {
      const cw = maxW * s, ch = maxH * s;
      const targets = [];
      if (subject) {
        const rows = subject.head ? [1 / 3] : THIRDS;
        for (const y of rows) for (const x of THIRDS) targets.push({ x, y, comp: '三分割' });
        targets.push({ x: 0.5, y: subject.head ? 0.4 : 0.5, comp: '日の丸' });
      } else {
        for (const y of THIRDS) targets.push({ x: 0.5, y, comp: '三分割' });
      }
      for (const t of targets) {
        const fx = subject ? subject.focus.x : 0.5, fy = subject ? subject.focus.y : horizon.y;
        let x = fx - t.x * cw, y = fy - t.y * ch;
        x = Math.max(0, Math.min(1 - cw, x)); y = Math.max(0, Math.min(1 - ch, y));
        const c = { x, y, w: cw, h: ch };
        if (cw > 0.97 && ch > 0.97) continue; // 元の写真とほぼ同じ
        const score = scoreCrop(c, t, { subject, others, horizon });
        if (score > 0) cands.push({ ...c, ratio: ratio.name, comp: t.comp, score });
      }
    }
  }
  cands.sort((a, b) => b.score - a.score);
  // 似た候補は外して、違う見え方を3つ選ぶ
  const out = [];
  const top = cands.length ? cands[0].score : 0;
  for (const c of cands) {
    if (c.score < Math.max(30, top * 0.6)) break; // 1位よりずっと低いものは出さない
    if (out.some((o) => iou(o, c) > 0.7 || (o.ratio === c.ratio && o.comp === c.comp))) continue;
    out.push(c);
    if (out.length >= n) break;
  }
  return out;
}

export function scoreCrop(c, t, { subject, others = [], horizon }) {
  let score = 0;
  if (subject) {
    const f = { x: (subject.focus.x - c.x) / c.w, y: (subject.focus.y - c.y) / c.h };
    const d = Math.hypot(f.x - t.x, f.y - t.y);
    score += 40 * Math.max(0, 1 - d / 0.12);                     // 構図の点に乗っているか
    const isPerson = subject.label === 'face' || subject.label === 'person';
    // 主役が切れていないか(人は体が切れてもよいが、顔は切らない)
    if (insideEdgeAware(subject.box, c, 0.02)) score += 15;
    else if (isPerson && subject.head && insideEdgeAware(subject.head, c, 0.03)) {
      // 体の切れる位置:関節(腰・膝・足首のあたり)で切るのは避け、胸から上で切るのはよしとする
      const b = subject.box, cut = (c.y + c.h - b.y) / b.h; // 体の上から何割で切れるか
      if (cut < 0.38) score += 8;
      else if ([0.5, 0.72, 0.9].some((j) => Math.abs(cut - j) < 0.06)) score -= 12;
      else score += 2;
    } else return -1;
    // 主役の大きさ(画面の1〜4割くらいがちょうどよい)
    const frac = area(subject.head && isPerson ? { w: subject.head.w * 3, h: subject.head.h * 3.5 } : subject.box) / area(c);
    score += frac < 0.06 ? 0 : frac < 0.12 ? 12 : frac <= 0.45 ? 25 : frac <= 0.7 ? 15 : 5;
    // 顔の上の余白
    if (subject.head) {
      const top = (subject.head.y - subject.head.h * 0.35 - c.y) / c.h;
      score += top >= 0.04 && top <= 0.22 ? 10 : 0;
    }
  } else {
    const hy = (horizon.y - c.y) / c.h;
    score += 40 * Math.max(0, 1 - Math.abs(hy - t.y) / 0.08);
  }
  // 画質を残す(小さく切りすぎない)
  const keep = area(c);
  score += keep < 0.1 ? -20 : 15 * Math.min(1, keep / 0.6);
  // ほかのものを端で半端に切らない
  for (const o of others) {
    const r = inter(o, c) / (area(o) || 1);
    if (r > 0.2 && r < 0.85) score -= 8;
  }
  // 地平線は三分割の線に近いほどよい
  if (horizon && subject) {
    const hy = (horizon.y - c.y) / c.h;
    if (hy > 0.05 && hy < 0.95) score += Math.min(...THIRDS.map((v) => Math.abs(hy - v))) < 0.06 ? 5 : -5;
  }
  return score;
}

export { toCrop };
