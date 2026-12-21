// 画面の上に重ねる絵:目標の枠、矢印、水平の目印。言葉ではなく形で行き先を見せる。

const GREEN = '#34d399', WHITE = 'rgba(255,255,255,0.95)', YELLOW = '#fde047';

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function arrowShape(ctx, len, head, shaft) {
  // 右向きの矢印(原点が中心)
  ctx.beginPath();
  ctx.moveTo(-len / 2, -shaft / 2); ctx.lineTo(len / 2 - head, -shaft / 2); ctx.lineTo(len / 2 - head, -head * 0.75);
  ctx.lineTo(len / 2, 0); ctx.lineTo(len / 2 - head, head * 0.75); ctx.lineTo(len / 2 - head, shaft / 2);
  ctx.lineTo(-len / 2, shaft / 2); ctx.closePath();
}

function fillArrow(ctx, color) {
  ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 3;
  ctx.stroke(); ctx.fill();
}

// ---------- お手本の形(見本カードと、画面に薄く重ねる形で共通) ----------
// (cx, cy) が中心、h が高さ(ピクセル)。塗りと線は呼ぶ側で決める
function earPair(ctx, cx, top, r) {
  for (const s of [-1, 1]) {
    ctx.moveTo(cx + s * r * 0.95, top + r * 0.55);
    ctx.lineTo(cx + s * r * 0.75, top - r * 0.55);
    ctx.lineTo(cx + s * r * 0.2, top + r * 0.05);
  }
}
export function shapePath(ctx, shape, cx, cy, h) {
  ctx.beginPath();
  switch (shape) {
    case 'catFace': {
      const r = h * 0.4, y = cy + h * 0.08;
      ctx.moveTo(cx + r, y); ctx.ellipse(cx, y, r, r * 0.88, 0, 0, Math.PI * 2);
      earPair(ctx, cx, y - r * 0.88, r);
      break;
    }
    case 'catSit': {
      const r = h * 0.17, hy = cy - h * 0.3;
      ctx.moveTo(cx + r, hy); ctx.ellipse(cx, hy, r, r * 0.9, 0, 0, Math.PI * 2);
      earPair(ctx, cx, hy - r * 0.9, r);
      ctx.moveTo(cx + h * 0.24, cy + h * 0.2); ctx.ellipse(cx, cy + h * 0.2, h * 0.24, h * 0.3, 0, 0, Math.PI * 2);
      break;
    }
    case 'person': {
      const r = h * 0.085, hy = cy - h * 0.4;
      ctx.moveTo(cx + r, hy); ctx.arc(cx, hy, r, 0, Math.PI * 2);
      ctx.moveTo(cx - h * 0.15, cy - h * 0.27);
      ctx.lineTo(cx + h * 0.15, cy - h * 0.27); ctx.lineTo(cx + h * 0.11, cy + h * 0.5);
      ctx.lineTo(cx - h * 0.11, cy + h * 0.5); ctx.closePath();
      break;
    }
    case 'bust': {
      const r = h * 0.2, hy = cy - h * 0.22;
      ctx.moveTo(cx + r, hy); ctx.arc(cx, hy, r, 0, Math.PI * 2);
      ctx.moveTo(cx - h * 0.45, cy + h * 0.5);
      ctx.bezierCurveTo(cx - h * 0.45, cy + h * 0.08, cx + h * 0.45, cy + h * 0.08, cx + h * 0.45, cy + h * 0.5);
      ctx.closePath();
      break;
    }
    case 'cup': {
      const w = h * 0.62, top = cy - h * 0.38, bot = cy + h * 0.5;
      ctx.moveTo(cx - w / 2, top); ctx.lineTo(cx + w / 2, top); ctx.lineTo(cx + w * 0.42, bot); ctx.lineTo(cx - w * 0.42, bot); ctx.closePath();
      ctx.moveTo(cx + w * 0.47, cy - h * 0.2);
      ctx.bezierCurveTo(cx + w * 0.95, cy - h * 0.22, cx + w * 0.95, cy + h * 0.22, cx + w * 0.44, cy + h * 0.2);
      // 湯気
      for (const dx of [-0.15, 0.15]) {
        ctx.moveTo(cx + w * dx, top - h * 0.08);
        ctx.bezierCurveTo(cx + w * dx - h * 0.06, top - h * 0.2, cx + w * dx + h * 0.06, top - h * 0.3, cx + w * dx, top - h * 0.45);
      }
      break;
    }
    case 'plate': {
      const r = h / 2;
      ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.moveTo(cx + r * 0.64, cy); ctx.arc(cx, cy, r * 0.64, 0, Math.PI * 2);
      break;
    }
    default: { // 物
      const w = h * 0.75;
      roundRectPath(ctx, cx - w / 2, cy - h / 2, w, h, h * 0.12);
    }
  }
}
function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// 場面ごとの線(L字・T字・四角)
function guidePath(ctx, g, x0, y0, W, H) {
  ctx.beginPath();
  if (g.type === 'L') {
    const x = x0 + g.x * W, y = y0 + g.y * H, far = g.x < 0.5 ? x0 + W : x0;
    ctx.moveTo(x, y0); ctx.lineTo(x, y); ctx.lineTo(far, y);
  } else if (g.type === 'T') {
    const x = x0 + g.x * W, y = y0 + g.y * H;
    ctx.moveTo(x0, y); ctx.lineTo(x0 + W, y); ctx.moveTo(x, y0 + H * 0.06); ctx.lineTo(x, y0 + H);
  } else if (g.type === 'rect') {
    ctx.rect(x0 + g.m * W, y0 + g.m * H, W * (1 - 2 * g.m), H * (1 - 2 * g.m));
  } else if (g.type === 'thirds') {
    for (const f of [1 / 3, 2 / 3]) { ctx.moveTo(x0 + W * f, y0); ctx.lineTo(x0 + W * f, y0 + H); ctx.moveTo(x0, y0 + H * f); ctx.lineTo(x0 + W, y0 + H * f); }
  } else if (g.type === 'level') {
    ctx.moveTo(x0, y0 + H / 2); ctx.lineTo(x0 + W, y0 + H / 2);
  }
}

/** 見本カード:どう撮ればよいかを小さな絵で見せる(左下) */
function drawExample(ctx, ex, x0, y0, w, h, right = false) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.62)'; ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); roundRectPath(ctx, x0, y0, w, h, 8); ctx.fill(); ctx.stroke();
  ctx.beginPath(); roundRectPath(ctx, x0, y0, w, h, 8); ctx.clip();
  if (ex.shape === 'land' || ex.horizon != null) {
    const hy = y0 + (ex.horizon ?? 0.5) * h;
    ctx.fillStyle = 'rgba(125,211,252,0.28)'; ctx.fillRect(x0, y0, w, hy - y0);
    ctx.fillStyle = 'rgba(134,239,172,0.22)'; ctx.fillRect(x0, hy, w, y0 + h - hy);
    if (ex.shape === 'land') {
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath();
      ctx.moveTo(x0 + w * 0.05, hy); ctx.lineTo(x0 + w * 0.25, hy - h * 0.18); ctx.lineTo(x0 + w * 0.42, hy);
      ctx.moveTo(x0 + w * 0.3, hy); ctx.lineTo(x0 + w * 0.48, hy - h * 0.12); ctx.lineTo(x0 + w * 0.66, hy); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(253,224,71,0.9)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x0, hy); ctx.lineTo(x0 + w, hy); ctx.stroke();
  }
  if (ex.lines) {
    const g = ex.lines === 'L' ? { type: 'L', x: ex.x, y: ex.y } : ex.lines === 'T' ? { type: 'T', x: ex.x, y: ex.horizon ?? 0.45 } : ex.lines === 'rect' ? { type: 'rect', m: 0.1 } : { type: ex.lines };
    ctx.strokeStyle = 'rgba(253,224,71,0.75)'; ctx.lineWidth = 1.2; ctx.setLineDash(ex.lines === 'thirds' ? [3, 3] : []);
    guidePath(ctx, g, x0, y0, w, h); ctx.stroke(); ctx.setLineDash([]);
  }
  if (ex.shape !== 'land') {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    shapePath(ctx, ex.shape, x0 + ex.x * w, y0 + ex.y * h, ex.s * h);
    ctx.fill('evenodd');
    if (ex.shape === 'cup') { ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = '600 11px -apple-system, sans-serif'; ctx.textBaseline = 'bottom';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  const cap = ex.label ? `お手本:${ex.label}` : 'お手本';
  const tx = right ? x0 + w - 2 : x0 + 2;
  ctx.textAlign = right ? 'right' : 'left';
  ctx.strokeText(cap, tx, y0 - 3); ctx.fillText(cap, tx, y0 - 3);
  ctx.textAlign = 'left';
}

/** 目標の枠に、薄いお手本の形を重ねる */
function drawGhost(ctx, gh, tg, W, H, t) {
  const cx = tg.cx * W, cy = tg.cy * H, th = tg.h * H, tw = tg.w * W;
  // 丸い形は枠の短い辺に合わせる(はみ出さない)。縦長の形は高さに合わせる
  let h = th, y = cy;
  if (gh === 'bust') { h = th * 2.5; y = cy + th * 0.55; } // 頭の枠に合わせて肩まで
  else if (gh === 'catFace') h = Math.min(th, tw) * 1.1;
  else if (gh === 'plate') h = Math.min(th, tw);
  else if (gh === 'catSit') h = Math.min(th, tw * 1.8);
  ctx.save();
  ctx.globalAlpha = 0.22 + 0.06 * Math.sin(t / 300);
  ctx.fillStyle = '#fff';
  shapePath(ctx, gh, cx, y, h);
  ctx.fill('evenodd');
  ctx.globalAlpha = 0.6; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
  ctx.stroke(); ctx.setLineDash([]);
  ctx.restore();
}

let arrowSide = 'low';
let exSide = false;
function exRight(v) { if (v.exRight !== undefined) exSide = v.exRight; return exSide; }
const ANG = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };

export function drawOverlay(ctx, W, H, v, t) {
  ctx.clearRect(0, 0, W, H);
  const S = Math.min(W, H);
  const pulse = (Math.sin(t / 180) + 1) / 2;

  // 三分割の線(うっすら)
  ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (const f of [1 / 3, 2 / 3]) { ctx.moveTo(W * f, 0); ctx.lineTo(W * f, H); ctx.moveTo(0, H * f); ctx.lineTo(W, H * f); }
  ctx.stroke();

  const col = v.matched ? GREEN : WHITE;

  // 場面の線(L字・T字・真上からの四角)
  if (v.guide) {
    ctx.strokeStyle = v.matched ? GREEN : 'rgba(253,224,71,0.8)'; ctx.lineWidth = 3; ctx.setLineDash([]);
    // T字の横線は「地平線の目標」なので点線(実際の地平線の実線と見分ける)
    ctx.setLineDash(v.guide.type === 'T' ? [14, 10] : []);
    guidePath(ctx, v.guide, 0, 0, W, H); ctx.stroke(); ctx.setLineDash([]);
  }
  // お手本の形(目標の位置に薄く)
  if (v.ghost && v.target?.type === 'point' && !v.matched) drawGhost(ctx, v.ghost, v.target, W, H, t);

  // 地平線と目標の線
  if (v.horizon && v.horizon.conf >= 0.5 && v.showHorizon) {
    ctx.strokeStyle = v.matched ? GREEN : YELLOW; ctx.lineWidth = 3; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(0, v.horizon.y * H); ctx.lineTo(W, v.horizon.y * H); ctx.stroke();
  }
  if (v.target?.type === 'line') {
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.setLineDash([14, 10]);
    ctx.beginPath(); ctx.moveTo(0, v.target.y * H); ctx.lineTo(W, v.target.y * H); ctx.stroke();
    ctx.setLineDash([]);
  }

  // 主役の枠(いまの位置)
  if (v.subject) {
    const b = v.subject.head || v.subject.box;
    ctx.strokeStyle = v.matched ? GREEN : 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2; ctx.setLineDash([]);
    roundRect(ctx, b.x * W, b.y * H, b.w * W, b.h * H, 12); ctx.stroke();
    ctx.fillStyle = v.matched ? GREEN : WHITE;
    ctx.beginPath(); ctx.arc(v.subject.focus.x * W, v.subject.focus.y * H, 6, 0, Math.PI * 2); ctx.fill();
  }

  // 目標の枠(行き先)
  if (v.target?.type === 'point') {
    const tg = v.target;
    const w = tg.w * W, h = tg.h * H, x = tg.cx * W - w / 2, y = tg.cy * H - h / 2;
    ctx.lineWidth = v.matched ? 5 : 3;
    ctx.strokeStyle = col; ctx.setLineDash(v.matched ? [] : [12, 9]);
    ctx.lineDashOffset = -t / 40;
    roundRect(ctx, x, y, w, h, 14); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(tg.x * W, tg.y * H, 14 + (v.matched ? 0 : pulse * 4), 0, Math.PI * 2); ctx.stroke();
  }

  // 水平の目印(傾きを見る場面)
  if (v.tilt && v.tilt.roll != null && v.showLevel) {
    const cx = W / 2, cy = H / 2, L = S * 0.5;
    const ok = Math.abs(v.tilt.roll) <= (v.levelThr || 1.5);
    ctx.save(); ctx.translate(cx, cy);
    // 動かない基準の目盛り
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-L / 2 - 26, 0); ctx.lineTo(-L / 2 - 8, 0); ctx.moveTo(L / 2 + 8, 0); ctx.lineTo(L / 2 + 26, 0); ctx.stroke();
    // 実際の水平(端末の傾きと逆に回る)
    ctx.rotate(-v.tilt.roll * Math.PI / 180);
    ctx.strokeStyle = ok ? GREEN : YELLOW; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-L / 2, 0); ctx.lineTo(L / 2, 0); ctx.stroke();
    ctx.restore();
  }

  // 矢印(スマホを動かす向き)
  const a = v.instr?.arrow;
  if (a && !v.matched) {
    // 移動の矢印は主役に重ならないよう、主役と反対側の半分に出す
    const move = a.type === 'move' || a.type === 'tilt';
    const fy = v.subject ? v.subject.focus.y : (v.target?.type === 'point' ? v.target.y : 0.5);
    // 境目で行ったり来たりしないよう、前に出した側を少し優先する
    if (fy < 0.45) arrowSide = 'low'; else if (fy > 0.55) arrowSide = 'high';
    const cx = W / 2, cy = move && (v.subject || v.target?.type === 'point') ? H * (arrowSide === 'low' ? 0.72 : 0.28) : H / 2;
    // 目標に近いほど矢印を小さくする(「あと少し」が見て分かる)
    const near = v.err != null ? Math.max(0.5, Math.min(1, v.err / 0.18)) : 1;
    const len = S * 0.24 * near, head = S * 0.09 * near, shaft = S * 0.045 * near;
    const bob = pulse * S * 0.025;
    ctx.save(); ctx.translate(cx, cy);
    if (a.type === 'move' || a.type === 'tilt') {
      ctx.rotate(ANG[a.dir]); ctx.translate(bob, 0);
      arrowShape(ctx, len, head, shaft); fillArrow(ctx, 'rgba(255,255,255,0.92)');
    } else if (a.type === 'zoom') {
      const d = S * 0.17 + (a.dir === 'in' ? bob : -bob);
      for (const q of [Math.PI / 4, 3 * Math.PI / 4, -Math.PI / 4, -3 * Math.PI / 4]) {
        ctx.save(); ctx.rotate(q); ctx.translate(d, 0);
        if (a.dir === 'out') ctx.rotate(Math.PI);
        arrowShape(ctx, S * 0.12, S * 0.06, S * 0.025); fillArrow(ctx, 'rgba(255,255,255,0.92)');
        ctx.restore();
      }
    } else if (a.type === 'rotate') {
      const r = S * 0.16, cw = a.dir === 'cw';
      ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = shaft; ctx.lineCap = 'round';
      const s0 = -Math.PI * 0.85, s1 = -Math.PI * 0.15;
      ctx.beginPath(); ctx.arc(0, 0, r, s0, s1); ctx.stroke();
      const endA = cw ? s1 : s0;
      const ex = Math.cos(endA) * r, ey = Math.sin(endA) * r;
      ctx.translate(ex, ey); ctx.rotate(endA + (cw ? Math.PI / 2 : -Math.PI / 2));
      ctx.beginPath(); ctx.moveTo(head * 0.7, 0); ctx.lineTo(-head * 0.3, -head * 0.6); ctx.lineTo(-head * 0.3, head * 0.6); ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
    }
    ctx.restore();
  }

  // 見本カード(左上。明るさの注意の下。下の指示の言葉と重ならないように)
  if (v.example) {
    const w = Math.round(Math.min(W * 0.24, 120)), h = Math.round(w * H / W);
    // 目標が左にあるときは右側に出して、目標やお手本の形と重ならないようにする
    const tx = v.target?.type === 'point' ? v.target.cx : (v.guide?.type === 'L' ? v.guide.x : 1);
    if (tx < 0.5) v.exRight = true; else if (tx > 0.55) v.exRight = false;
    const r = exRight(v);
    drawExample(ctx, v.example, r ? W - w - 10 : 10, 64, w, h, r);
  }

  // 合ったら画面のふちを緑に
  if (v.matched) {
    ctx.strokeStyle = GREEN; ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
  }
}
