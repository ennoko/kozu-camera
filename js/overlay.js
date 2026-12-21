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

let arrowSide = 'low';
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

  // 合ったら画面のふちを緑に
  if (v.matched) {
    ctx.strokeStyle = GREEN; ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, W - 10, H - 10);
  }
}
