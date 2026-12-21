// 中身(データ):場面・構図・言葉。仕組み(guide.js)と分けて、ここを足すだけで増やせるようにする。

// 構図。checks は判定の種類(guide.js が中身を知っている)。
export const COMPOSITIONS = {
  sanbun:   { name: '三分割',   stage: 1, hint: '主役を線の交点に' },
  hinomaru: { name: '日の丸',   stage: 1, hint: '主役を真ん中に大きく' },
  yori:     { name: '寄り',     stage: 1, hint: '大きく寄る' },
  zujou:    { name: '頭上の余白', stage: 1, hint: '頭の上をほどよく空ける' },
  hashi:    { name: '端で切らない', stage: 1, hint: '耳やしっぽを切らない' },
  suihei:   { name: '水平・垂直', stage: 1, hint: '傾けない' },
  // 場面に合わせた構図(YoungPhoto を参考に追加)
  lji:      { name: 'L字',       stage: 1, hint: '飲み物は隅に、反対側を空ける' },
  shikaku:  { name: '真上から',   stage: 1, hint: '真上から、お皿を真ん中に' },
  tji:      { name: 'T字',       stage: 1, hint: '人を真ん中、地平線を胸の高さに' },
  mesen:    { name: '猫の目の高さ', stage: 1, hint: 'しゃがんで、猫の目の高さで' },
  kao:      { name: '顔アップ',   stage: 1, hint: '猫の顔を大きく', skipAlways: true },
};

// 場面。subject は主役の見つけ方。comps は選べる構図(先頭がおすすめ)。
// always はどの構図でも先に確かめるもの。level は傾きを見るか(度)。
export const SCENES = [
  { id: 'cat',      name: '猫',     subject: 'cat',     comps: ['mesen', 'sanbun', 'kao', 'yori'], always: ['hashi'], level: null },
  { id: 'person',   name: '人',     subject: 'person',  comps: ['sanbun', 'tji', 'zujou', 'hinomaru'], always: [], level: null },
  { id: 'food',     name: '料理',   subject: 'food',    comps: ['lji', 'shikaku', 'hinomaru'], always: ['hashi'], level: null },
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
  food: '料理や飲み物を画面に入れて',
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
  overhead: ['もう少し下に向けて', '真上から撮って'],
  lower:    ['スマホを少し低く', 'スマホを低く構えて'],
  higher:   ['スマホを少し高く', 'スマホを高く構えて'],
  crouch:   ['もう少ししゃがんで', 'しゃがんで猫の目の高さに'],
  ok:       'そのまま撮って',
  noTilt:   '傾きの許可が必要です',
  steady:   'そのまま止めて',
  dark:     '暗いので明るい所へ',
  backlit:  '逆光です。向きを変えて',
};

// 物の場面で主役にしないもの(大きすぎる家具など)
export const OBJECT_EXCLUDE = new Set(['person', 'dining table', 'bed', 'couch', 'bench']);

// 料理・飲み物として扱うもの(物の判定の名前)
export const FOOD_LABELS = new Set(['cup', 'wine glass', 'bottle', 'bowl', 'banana', 'apple', 'sandwich', 'orange',
  'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake']);

// お手本(見本カードと、画面に薄く重ねる形)。場面.構図 → なければ構図だけで探す。
// shape は形の種類、x,y は見本の中の中心(割合)、s は高さ(割合)。lines は一緒に出す線。horizon は見本の地平線。
export const EXAMPLES = {
  'cat.mesen':      { shape: 'catSit', x: 2 / 3, y: 0.56, s: 0.55, lines: 'thirds', note: '目の高さ' },
  'cat.sanbun':     { shape: 'catSit', x: 1 / 3, y: 0.56, s: 0.55, lines: 'thirds' },
  'cat.kao':        { shape: 'catFace', x: 0.5, y: 0.47, s: 0.62 },
  'cat.yori':       { shape: 'catSit', x: 0.5, y: 0.55, s: 0.75 },
  'person.sanbun':  { shape: 'person', x: 1 / 3, y: 0.6, s: 0.78, lines: 'thirds' },
  'person.tji':     { shape: 'person', x: 0.5, y: 0.6, s: 0.78, lines: 'T', horizon: 0.42 },
  'person.zujou':   { shape: 'bust', x: 0.5, y: 0.62, s: 0.72 },
  'person.hinomaru': { shape: 'bust', x: 0.5, y: 0.55, s: 0.7 },
  'object.hinomaru': { shape: 'object', x: 0.5, y: 0.5, s: 0.55 },
  'object.sanbun':  { shape: 'object', x: 1 / 3, y: 2 / 3, s: 0.4, lines: 'thirds' },
  'object.yori':    { shape: 'object', x: 0.5, y: 0.5, s: 0.8 },
  'food.lji':       { shape: 'cup', x: 1 / 3, y: 2 / 3, s: 0.36, lines: 'L' },
  'food.shikaku':   { shape: 'plate', x: 0.5, y: 0.5, s: 0.62, lines: 'rect' },
  'food.hinomaru':  { shape: 'plate', x: 0.5, y: 0.5, s: 0.55 },
  'nature.sanbun':  { shape: 'land', horizon: 2 / 3, lines: 'thirds' },
  'sky.sanbun':     { shape: 'land', horizon: 2 / 3, lines: 'thirds' },
  'snap.sanbun':    { shape: 'person', x: 1 / 3, y: 0.6, s: 0.6, lines: 'thirds' },
  suihei:           { shape: 'land', horizon: 0.5, lines: 'level' },
};
