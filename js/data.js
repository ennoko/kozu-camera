// 中身(データ):場面・構図・言葉。仕組み(guide.js)と分けて、ここを足すだけで増やせるようにする。

// 構図。checks は判定の種類(guide.js が中身を知っている)。
export const COMPOSITIONS = {
  sanbun:   { name: '三分割',   stage: 1, hint: '主役を線の交点に' },
  hinomaru: { name: '日の丸',   stage: 1, hint: '主役を真ん中に大きく' },
  yori:     { name: '寄り',     stage: 1, hint: '大きく寄る' },
  zujou:    { name: '頭上の余白', stage: 1, hint: '頭の上をほどよく空ける' },
  hashi:    { name: '端で切らない', stage: 1, hint: '耳やしっぽを切らない' },
  suihei:   { name: '水平・垂直', stage: 1, hint: '傾けない' },
};

// 場面。subject は主役の見つけ方。comps は選べる構図(先頭がおすすめ)。
// always はどの構図でも先に確かめるもの。level は傾きを見るか(度)。
export const SCENES = [
  { id: 'cat',      name: '猫',     subject: 'cat',     comps: ['sanbun', 'yori', 'hashi'], always: ['hashi'], level: null },
  { id: 'person',   name: '人',     subject: 'person',  comps: ['sanbun', 'zujou', 'hinomaru'], always: [], level: null },
  { id: 'object',   name: '物',     subject: 'object',  comps: ['hinomaru', 'sanbun', 'yori'], always: ['hashi'], level: null },
  { id: 'nature',   name: '自然',   subject: 'horizon', comps: ['sanbun', 'suihei'], always: [], level: 1.5, horizonTargets: [1 / 3, 2 / 3] },
  { id: 'sky',      name: '空',     subject: 'horizon', comps: ['sanbun', 'suihei'], always: [], level: 1.5, horizonTargets: [2 / 3] },
  { id: 'building', name: '建築物', subject: 'none',    comps: ['suihei'], always: [], level: 1.5, vertical: 3 },
  { id: 'snap',     name: 'スナップ', subject: 'snap',  comps: ['sanbun', 'suihei'], always: [], level: 1.5 },
];

// 主役が見つからないときの言葉
export const MISSING_TEXT = {
  cat: '猫を画面に入れて',
  person: '人を画面に入れて',
  object: '撮りたい物を画面に入れて',
  snap: '撮りたいものを画面に入れて',
};

// 指示の言葉(一度に1つだけ出す)
export const TEXT = {
  left:     ['スマホを少し左へ', 'スマホを左へ'],
  right:    ['スマホを少し右へ', 'スマホを右へ'],
  up:       ['スマホを少し上へ', 'スマホを上へ'],
  down:     ['スマホを少し下へ', 'スマホを下へ'],
  aimUp:    ['少し上に向けて', '上に向けて'],
  aimDown:  ['少し下に向けて', '下に向けて'],
  closer:   ['少し寄って', 'もっと寄って'],
  back:     ['少し離れて', 'もっと離れて'],
  rotate:   ['スマホをまっすぐに', 'スマホをまっすぐに'],
  upright:  ['スマホをまっすぐ立てて', 'スマホをまっすぐ立てて'],
  ok:       'そのまま撮って',
  noTilt:   '傾きの許可が必要です',
  steady:   'そのまま止めて',
  dark:     '暗いので明るい所へ',
  backlit:  '逆光です。向きを変えて',
};

// 物の場面で主役にしないもの(大きすぎる家具など)
export const OBJECT_EXCLUDE = new Set(['person', 'dining table', 'bed', 'couch', 'bench']);
