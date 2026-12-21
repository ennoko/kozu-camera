// 合ったときの合図:振動(できる端末だけ)と短い音。
// iPhone の Safari は振動の命令(navigator.vibrate)に対応していないため、
// スイッチ部品を切り替えたときの触覚を借りる方法も試す(iOS の版によっては効かない)。

let audio = null, soundOn = true, sw = null;

export function setupFeedback() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // 消音モードでは鳴らさない
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch { audio = null; }
  if (!sw) {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    const input = document.createElement('input');
    input.type = 'checkbox'; input.setAttribute('switch', ''); input.tabIndex = -1;
    label.appendChild(input); document.body.appendChild(label);
    sw = label;
  }
}

export function setSound(on) { soundOn = on; }

export function haptic() {
  if (navigator.vibrate) { try { navigator.vibrate(40); } catch {} }
  else if (sw) { try { sw.click(); } catch {} }
}

export function chime() {
  if (!soundOn || !audio) return;
  if (audio.state !== 'running') { try { audio.resume(); } catch {} }
  const t = audio.currentTime;
  for (const [f, d] of [[880, 0], [1320, 0.09]]) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + d);
    g.gain.exponentialRampToValueAtTime(0.18, t + d + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.12);
    o.connect(g).connect(audio.destination); o.start(t + d); o.stop(t + d + 0.14);
  }
}
