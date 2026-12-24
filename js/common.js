// ===== 地図（3段目）の設定。配信元はここだけで切り替える =====
// ===== 動き（マイクロインタラクション）の設定。動きを見て不要なものは false にする =====
var MOTION = {
  areaZoom: true,     // 1段目：区域を押すと、その区域へなめらかに寄る（外すと元の広さに戻る）
  zoomBounce: true,   // 1段目：拡大・縮小の上限と下限で、わずかに行き過ぎてから戻る
  tabs: true,         // 1段目：地図と一覧のタブの切り替え
  screens: true,      // 画面の切り替え（丁目・番地を選んだとき、戻るとき）
  savePulse: true,    // 3段目：記録が反映されたとき、地図の目印とリストの行で知らせる
  press: true,        // ボタンなどを押した瞬間に、少し沈む（押した手応え）
  progress: true,     // 2段目：進み具合のバーが0から伸びる
  attrib: true        // 地図の権利表記（ⓘ）を開くと左から出て、閉じると左へしまわれる
};
(function () {
  var reduce = false;   // 端末で「視差効果を減らす」（動きを減らす）をオンにしている人には、すべて止める
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  if (reduce) Object.keys(MOTION).forEach(function (k) { MOTION[k] = false; });
  if (MOTION.tabs) document.body.classList.add('m-tabs');
  if (MOTION.screens) document.body.classList.add('m-screens');
  if (MOTION.press) document.body.classList.add('m-press');
  if (MOTION.progress) document.body.classList.add('m-progress');
  if (MOTION.attrib) document.body.classList.add('m-attrib');
  if (!reduce) document.body.classList.add('m-busy');   // ↻ を読み込み中に回す
})();
function playOnce(node, cls) {   // CSSの動きを1回だけ流す
  if (!node) return;
  node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls);
  node.addEventListener('animationend', function f() { node.classList.remove(cls); node.removeEventListener('animationend', f); });
}

var MAP_CONFIG = {
  defaultStyle: 'bright', fallbackStyle: 'osm', fallbackAfterMs: 10000,
  get center() { return LOCAL.center; }, zoom: 17, maxZoom: 20, japaneseLabels: true,
  styles: {
    bright: { url: 'https://tiles.openfreemap.org/styles/bright' },
    osm: { raster: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxzoom: 19,
           attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }
  }
};

var OPTIONS = [], AREA_OPTIONS = [];
var BYCHO = {};             // 町丁目 → [{ id, label, ... }]（いま選んでいる種類のもの）
// 区域の種類（2026-12-19 22:30）：g＝グループ区域、d＝大規模区域。d の項目は { kind:'d', label:建物名, caution:注意書き, stop:訪問停止, addr:住所 }
var KIND = 'g', DATA = { g: { items: [], bycho: {} }, d: { items: [], bycho: {} } };
function isD(it) { return !!(it && it.kind === 'd'); }
var ST = { picked: '', cho: '', item: null, from: '' };
// グループ（班）の選択（2026-12-19 23:55）：TEAMS＝目次の「担当グループ」タブのグループ名、TEAM＝選んでいるグループ（空＝すべて）。端末ごとに覚える
var TEAMS = [], TEAM = '', TEAM_KEY = 'nbTeam';
var LAST_KEY = 'nbLast';   // 2026-12-20：種類ごとに覚える（nbLast:g・nbLast:d）。前の版の nbLast は、その種類の前回として読む
var NAV_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l9.5 9.5-9.5 9.5L2.5 12z"/><path d="M9 14v-2.5a1.5 1.5 0 0 1 1.5-1.5H15"/><path d="M13 8l2 2-2 2"/></svg>';
// 道案内：Google マップで、現在地からその場所へのルートを開く（無料・キー不要）。ll は [緯度, 経度]
function shortName(t) { t = String(t || ''); return t.length > NAME_MAX ? t.slice(0, NAME_MAX) + '…' : t; }
var NAME_MAX = 12;   // 記録の画面の見出しに出す番地名・建物名の文字数（これを超えたら「…」。画面の幅が足りないときは、さらに「…」で切る）
function navUrl(ll) { return 'https://www.google.com/maps/dir/?api=1&destination=' + ll[0] + ',' + ll[1]; }
function $(id) { return document.getElementById(id); }
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
var VIEWS = ['vTop', 'vSheet'];
function show(id) {
  var from = VIEWS.filter(function (v) { return $(v).classList.contains('on'); })[0];
  VIEWS.forEach(function (v) { $(v).classList.toggle('on', v === id); });
  if (MOTION.screens && from && from !== id) {   // 奥へ進むときは右から、戻るときは左から
    var v = $(id); v.addEventListener('animationend', function f() { v.removeEventListener('animationend', f); if (id === 'vSheet') MapView.resize(); });
    playOnce(v, VIEWS.indexOf(id) > VIEWS.indexOf(from) ? 'in-r' : 'in-l');
  }
}
var toastTimer = 0;
function toast(text, ms) {   // ms を省くと、次の表示まで出したままにする
  var t = $('toast'); clearTimeout(toastTimer);
  t.textContent = text; t.classList.toggle('on', !!text);
  if (ms) toastTimer = setTimeout(function () { t.classList.remove('on'); }, ms);
}
function fail(where) { return function (e) { where.textContent = '読み込めませんでした：' + (e && e.message ? e.message : e); }; }

