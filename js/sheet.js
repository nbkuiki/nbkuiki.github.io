// from：'cho'（町の番地の一覧から）または 'top'（前回の続きから）。戻るボタンの文字と戻り先に使う。push：画面の履歴に積む
function openSheet(it, from, push) {
  ST.item = it; ST.from = from || 'cho'; sel = null; rows = [];
  EntryMap.parkOff();   // 番地・建物を開いたら、公園の表示は自動でオフ（戻ったときは、いつもの画面）
  try { localStorage.setItem(LAST_KEY + ':' + (isD(it) ? 'd' : 'g'), JSON.stringify({ id: it.id, cho: it.cho, kind: isD(it) ? 'd' : 'g' })); } catch (e) {}
  // 戻るボタンは「‹」だけにして、見出しの幅を空ける（2026-12-20 08:15。町名はリストのいちばん上の行にある）
  $('backBanchi').textContent = '‹'; $('backBanchi').setAttribute('aria-label', '戻る（' + (ST.from === 'top' ? '区域を選ぶ' : it.cho) + '）');
  // 見出しは番地名（大規模は建物名）だけを1行で。長いときは文字数で切り、はみ出す分は「…」（2026-12-20 08:15）
  $('sTitle').textContent = shortName(it.label); $('sTitle').title = it.label + (it.maint ? '（メンテ中）' : '');
  if (it.maint) $('sTitle').appendChild(maintDot(true));   // メンテ中：見出しの番地名・建物名の横に黄色い点（2026-12-20 23:10）
  if (it.wait) $('sTitle').appendChild(el('span', 'wtag', '準備中'));
  $('vSheet').classList.toggle('wait', !!it.wait);
  $('lsLock').hidden = !it.lock; $('foldAll').hidden = true; delete FOLDS[it.id];   // 開き直すたびに、はじめに開く階を決め直す
  $('lsCho').textContent = it.cho;   // 町名は、リストのいちばん上の行に
  $('lsCau').textContent = it.caution || '';   // 大規模の注意書き（赤字）も、リストのいちばん上の行に
  $('vSheet').classList.toggle('dai', isD(it));   // 大規模：訪問済みの数を出さない・リストを広く
  $('sNav').hidden = !it.center; if (it.center) $('sNav').href = navUrl(it.center);
  $('list').innerHTML = '<div class="loading">読み込み中…</div>'; $('count').textContent = '読み込み中…';
  show('vSheet');
  CENTER = it.center || MAP_CONFIG.center;
  if ($('map').style.display === 'none' && mapStarted) {} else $('map').style.display = '';
  if (!mapStarted) {
    mapStarted = true;
    MAPLIB.ready(function (ok) {
      if (!ok) { $('map').style.display = 'none'; $('splitter').style.display = 'none'; return; }   // 地図なしでもリストは使える
      MapView.init();
      if (rows.length) drawMarkers();   // 部品より先にリストが届いていたとき
    });
  } else { MapView.refit(CENTER); }
  setTimeout(function () { MapView.resize(); }, 50);
  if (push !== false) NAV.push({ v: 'sheet', id: it.id, cho: it.cho, kind: isD(it) ? 'd' : 'g', from: ST.from });
  openLoad(it);
}

// ===== 部屋の一覧の読み込み（2026-12-23 11:00 に作り直し） =====
// 前に読んだ内容を MEM に覚えておき、開き直したときはすぐ出して、裏で最新に置き換える。
// 覚えるのはアプリを開いている間だけ（備考を含むため、端末には保存しない。閉じる・読み直すと消える）。
// 記録との食い違いを防ぐ決まり：読んでいる間に記録が始まった・終わったときは、その結果は使わず、記録が全部終わってから読み直す（VER・PEND・AGAIN）
var MEM_KEEP = 60 * 60 * 1000;   // これより前に読んだ内容は出さない（ふつうの「読み込み中…」にする）
var MEM_NEW = 15 * 1000;         // 読んでからこの時間以内なら、開いたときに読み直さない（先に読んだ分を使う）
var MEM_MAX = 30;                // 覚えておく番地・建物の数
var MEM = {};                    // シートのID → { t:読んだ時刻, rows, pos, hint, options, center, skipped }
var INFL = {}, VER = {}, PEND = {}, AGAIN = {}, LATER = null, aheadTimer = 0;
function saveBegin(id) { PEND[id] = (PEND[id] || 0) + 1; VER[id] = (VER[id] || 0) + 1; }
function saveEnd(id) {
  PEND[id] = Math.max(0, (PEND[id] || 0) - 1); VER[id] = (VER[id] || 0) + 1;
  if (!PEND[id] && AGAIN[id]) { delete AGAIN[id]; setTimeout(function () { if (ST.item && ST.item.id === id) load(); }, 0); }
}
function busy(on) { $('reload').classList.toggle('busy', on); $('reload').setAttribute('aria-busy', on ? 'true' : 'false'); }

function prepData(it, d) {   // サーバーの答えを、画面で使う形に
  var m = { t: Date.now(), rows: d.rows, pos: d.pos || {}, hint: d.hint || {}, options: d.options || OPTIONS, center: d.center, skipped: d.skipped || [], placed: d.placed };
  if (isD(it)) {   // 大規模：1棟の全階を1つの一覧に。建物の目印は1つ（手がかり 'B'）。行は { tab:階のタブ, row, room, status, date, band }
    m.pos = it.center ? { B: it.center } : {};
    m.rows.forEach(function (r) {
      r.key = 'B'; r.no = ''; r.building = it.label; r.note = ''; r.type = '';
      r.floor = String(r.tab).replace(/F$/, '階');
    });
  } else m.rows.forEach(function (r) { if (!r.key) r.key = r.no; });   // 建物の手がかり：ふつうは住宅番号。番地が2つ以上のシートは「エリア|住宅番号」
  return m;
}
// 1つの区域・建物を読む。同じものを読んでいる途中なら、その結果を待つ。ok(good)：good が false なら、途中で記録があったので使わなかった
function fetchData(it, ok, ng) {
  var id = it.id, f = INFL[id];
  if (f) { f.push([ok, ng]); return; }
  f = INFL[id] = [[ok, ng]];
  var v = VER[id] || 0;
  SERVER.open(it, function (d) {
    delete INFL[id];
    var good = v === (VER[id] || 0) && !PEND[id];
    if (good) accept(it, prepData(it, d));
    f.forEach(function (w) { w[0](good); });
  }, function (e) {
    delete INFL[id];
    f.forEach(function (w) { w[1](e); });
  });
}
function rowId(r) { return (r.tab || '') + '|' + r.row + '|' + r.key + '|' + r.room; }
function sig(m) {   // 画面に出る内容が同じかを比べるための文字
  return JSON.stringify([m.pos, m.hint, m.options, m.skipped, m.placed, m.rows.map(function (r) { return [r.tab, r.row, r.no, r.key, r.area, r.building, r.type, r.room, r.note, r.status, r.date, r.band]; })]);
}
function keepMem(it, m) {
  MEM[it.id] = m; PROG[it.id] = countRows(m.rows);
  var ids = Object.keys(MEM);
  if (ids.length > MEM_MAX) {   // 古いものから捨てる（開いているもの・記録の途中のものは残す）
    ids.filter(function (x) { return !PEND[x] && !(ST.item && ST.item.id === x); }).sort(function (a, b) { return MEM[a].t - MEM[b].t; })
      .slice(0, ids.length - MEM_MAX).forEach(function (x) { delete MEM[x]; });
  }
}
// 新しく届いた内容を受け取る。開いている画面と同じ内容なら、描き直さない
function accept(it, m) {
  var cur = MEM[it.id];
  if (ST.item !== it) { keepMem(it, m); return; }
  if (!cur || cur.rows !== rows || !rows.length) { keepMem(it, m); showData(it, m); return; }
  if (sig(cur) === sig(m)) { cur.t = m.t; return; }
  if (picking()) { LATER = { it: it, m: m, v: VER[it.id] || 0 }; return; }   // 訪問状況を選んでいる途中に描き直すと、選択が閉じてしまうため、終わるまで待つ
  replace(it, m);
}
function replace(it, m) {
  var kept = {}; rows.forEach(function (r) { if (r.keep) kept[rowId(r)] = true; });   // 「未のみ」で、いま記録した行を残しておく印を引き継ぐ
  m.rows.forEach(function (r) { if (kept[rowId(r)]) r.keep = true; });
  keepMem(it, m); showData(it, m);
}
function picking() { var a = document.activeElement; return !!(a && a.tagName === 'SELECT' && $('list').contains(a) && !a.disabled); }
function flushLater() {
  var x = LATER; if (!x) return; LATER = null;
  var id = x.it.id;
  if (PEND[id]) { AGAIN[id] = true; return; }                       // 選んで記録した：記録が終わってから読み直す
  if (x.v !== (VER[id] || 0)) { if (ST.item === x.it) load(); return; }
  if (ST.item === x.it) replace(x.it, x.m); else keepMem(x.it, x.m);
}
$('list').addEventListener('focusout', function () { setTimeout(flushLater, 0); });
document.addEventListener('pointerdown', function (e) { if (LATER && e.target.tagName !== 'SELECT') setTimeout(flushLater, 0); }, true);

function showData(it, m) {
  POS = m.pos; HINT = m.hint; PLACED = m.placed || {}; rows = m.rows; if (m.center) CENTER = m.center;
  AREA_OPTIONS = m.options;   // この区域のシートのプルダウンにある選択肢だけを出す
  var first = isD(it) && !FOLDS[it.id];
  render();
  if (first && foldOn()) foldShowOpen();
  if (first && m.skipped.length) toast('見出しがそろっていない階は出していません（' + m.skipped.join('・') + '）', 4000);
}
// 開いたとき：覚えている内容があればすぐ出し、裏で最新を読む
function openLoad(it) {
  var m = MEM[it.id], id = it.id;
  LATER = null; busy(false);
  if (!m || !(PEND[id] || Date.now() - m.t < MEM_KEEP)) { load(); return; }
  Promise.resolve().then(function () {   // 地図の高さが決まってから描く（境目の割合は、画面を切り替えた直後に決まる）
    if (ST.item !== it || rows.length) return;
    MapView.resize();
    m.rows.forEach(function (r) { r.keep = false; });
    showData(it, m);
  });
  if (PEND[id]) AGAIN[id] = true;                       // 記録の途中：終わってから最新を読む
  else if (Date.now() - m.t >= MEM_NEW) load();
}
// 最新を読む（↻ を押したとき、開いたとき）
function load() {
  var it = ST.item; $('msg').textContent = ''; busy(true);
  fetchData(it, function (good) {
    if (ST.item !== it) return;
    if (good) { busy(false); return; }
    if (PEND[it.id]) { AGAIN[it.id] = true; busy(false); } else load();
  }, function (e) {
    if (ST.item !== it) return;
    busy(false);
    if (rows.length) { toast('最新の内容を読み込めませんでした。前に読んだ内容を出しています（↻ でもう一度）', 6000); return; }
    $('list').innerHTML = ''; $('count').textContent = ''; fail($('msg'))(e);
  });
}
// 地図のピンを選んだとき：続けて開くことが多いので、先に読む。続けて押している間は待ち、最後の1つだけ読む
function readAhead(it) {
  clearTimeout(aheadTimer);
  aheadTimer = setTimeout(function () {
    var m = MEM[it.id];
    if (INFL[it.id] || PEND[it.id] || (m && Date.now() - m.t < MEM_NEW)) return;
    fetchData(it, function () {}, function () {});   // 失敗しても何も出さない（開いたときに読み直す）
  }, 300);
}
// 部屋の一覧から進み具合を数える（App.gs の countList_ と同じ数え方）
function countRows(list) {
  var p = { done: 0, total: 0, fixed: 0, met: 0, base: 0 };
  list.forEach(function (r) {
    if (isFixed(r)) { p.fixed++; return; }
    p.total++;
    if (r.status !== '未') p.done++;
    if (r.status !== '空き') p.base++;
    if (r.status === '会えた') p.met++;
  });
  return p;
}

function groupsOf() {
  var order = [], by = {};
  rows.forEach(function (r) { if (!by[r.key]) { by[r.key] = { key: r.key, no: r.no, rows: [] }; order.push(by[r.key]); } by[r.key].rows.push(r); });
  return order;
}

function drawMarkers() {
  var extra = 0;
  var gs = groupsOf().map(function (g) {
    var ll = POS[g.key] || HINT[g.key];   // HINT：番地ごとに置き直す前の、住宅番号だけの位置（目安）
    if (!ll) { ll = toLL(10 + (extra % 12) * 28 + 12, 250 + Math.floor(extra / 12) * 28 + 12); extra++; }
    markerPos[g.key] = ll;
    var multi = g.rows.length > 1;
    var act = g.rows.filter(function (r) { return !isFixed(r); });   // 拒否確定の行は数えない
    var d = act.filter(function (r) { return r.status !== '未'; }).length;
    return { key: g.key, no: g.no, ll: ll,
      cls: ST.item.wait ? (PLACED[g.key] ? 'wdone' : 'wtmp') : multi ? (!act.length ? 'mx' : d === 0 ? 'p0' : d === act.length ? 'p2' : 'p1') : isFixed(g.rows[0]) ? 'mx' : 'm' + OPTIONS.indexOf(g.rows[0].status),
      w: multi ? 44 : 28, h: multi ? 34 : 28, sub: multi && act.length && !ST.item.wait ? d + '/' + act.length : '',
      onPick: function () { pickNo(g.key, true); } };
  });
  MapView.draw(gs, sel);
}

// ----- 長押しで部屋の情報をコピーする（短く押したときは、今までどおり建物を選ぶ） -----
// 0.5秒押し続けて指を離すとコピー。途中で指が動いたら（スクロール）何もしない。
// 指を離した瞬間にコピーする（iPhoneのSafariは、押した操作の中でないとコピーを許さないため）
var longPressed = false, LONG_MS = 500;
function onLongPress(node, row, fn) {
  var timer = 0, armed = false, x0 = 0, y0 = 0;
  function cancel() { clearTimeout(timer); armed = false; row.classList.remove('held'); }
  node.addEventListener('pointerdown', function (e) {
    cancel(); x0 = e.clientX; y0 = e.clientY;
    timer = setTimeout(function () { armed = true; row.classList.add('held'); }, LONG_MS);
  });
  node.addEventListener('pointermove', function (e) { if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 10) cancel(); });
  node.addEventListener('pointerup', function () {
    var go = armed; cancel();
    if (go) { longPressed = true; fn(); setTimeout(function () { longPressed = false; }, 400); }
  });
  node.addEventListener('pointercancel', cancel);
  node.addEventListener('pointerleave', cancel);
  node.addEventListener('contextmenu', function (e) { e.preventDefault(); });   // Androidの長押しメニューを出さない
}
// コピーする内容：町丁目・番地・建物名・部屋番号。位置が設定されている建物は、Googleマップのリンクも付ける（備考と訪問状況は入れない）
function roomText(r) {
  var it = ST.item || {};
  var line = isD(it) ? [it.addr, it.label, r.floor, r.room].filter(Boolean).join('　')   // 大規模：住所・建物名・階・部屋
    : [it.cho, r.area || it.label, r.building || '戸建', r.room].filter(Boolean).join('　');   // 番地が2つ以上のシートは、その行の番地
  var ll = POS[r.key];   // 位置タブにある本当の位置だけ（仮の並びの位置は使わない）
  return ll ? line + '\n' + 'https://www.google.com/maps?q=' + Number(ll[0]).toFixed(6) + ',' + Number(ll[1]).toFixed(6) : line;
}
function copyText(text) {
  var ok = false, ta = document.createElement('textarea');   // まず古い方式（枠の中でも通りやすい）
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  try { ok = document.execCommand('copy'); } catch (e) {}
  document.body.removeChild(ta);
  if (ok) return Promise.resolve();
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
  return Promise.reject(new Error('copy'));
}
function copyRoom(r) {
  copyText(roomText(r)).then(function () { toast('✓ コピーしました（' + (r.room || r.no) + '）', 1800); },
    function () { toast('コピーできませんでした', 2500); });
}

// 備考に「拒」がある行は、担当者が拒否を確定した行（シートの運用に合わせる）
function isFixed(r) { return String(r.note || '').indexOf('拒') >= 0; }

// key：建物の手がかり（ふつうは住宅番号。番地が2つ以上のシートは「エリア|住宅番号」）
function pickNo(key, fromMap) {
  sel = key; render();
  if (markerPos[key]) MapView.panTo(markerPos[key]);
  if (fromMap) {
    var h = [].filter.call(document.querySelectorAll('#list h3'), function (x) { return x.getAttribute('data-key') === key; })[0];
    if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
}

// ----- 階ごとの開閉（2026-12-21 20:10、20:25 直し）：大規模の建物はどれも同じ見た目（階の見出しで開閉できる）。はじめに開いている階だけが違う -----
// 部屋の少ない建物：全部開いて始める（今までの一覧と同じように、そのままスクロールして使える）
// 部屋の多い建物（foldBig）：未が残っている、いちばん下の階だけ開いて始める。全部回り終わっていれば、全部閉じる
//   多い＝FOLD_FLOORS 階以上で FOLD_ROOMS 部屋以上、または、階の数によらず FOLD_ROOMS_ANY 部屋以上（35棟を数えて決めた。184棟のうち120棟ほどの見込み）
// 自分で開閉した建物は、開いている階をこの端末に FOLD_KEEP の間だけ覚える（書くのは開閉を押したときだけ。中身はシートのIDと階の名前だけ）。
// 開き直したとき、覚えた階に未が残っていればその形に戻し、残っていなければ、はじめの開き方で次の階を開く。↻ ではそのまま
var FOLD_FLOORS = 5, FOLD_ROOMS = 30, FOLD_ROOMS_ANY = 40, FOLDS = {};
var FOLD_KEY = 'nbFold', FOLD_KEEP = 12 * 3600 * 1000, FSAVE = {};   // FSAVE：{ シートのID: { t: 覚えた時刻, o: [開いている階] } }
try { FSAVE = JSON.parse(localStorage.getItem(FOLD_KEY)) || {}; } catch (e) {}
Object.keys(FSAVE).forEach(function (id) { var x = FSAVE[id]; if (!x || !x.o || !(Date.now() - x.t < FOLD_KEEP)) delete FSAVE[id]; });
function foldSave() {   // 使えない端末でも、アプリを開いている間は覚えている
  var s = foldState();
  FSAVE[ST.item.id] = { t: Date.now(), o: Object.keys(s).filter(function (t) { return s[t]; }) };
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(FSAVE)); } catch (e) {}
}
function foldTabs() { var t = []; rows.forEach(function (r) { if (t.indexOf(r.tab) < 0) t.push(r.tab); }); return t; }
function foldOn() { return isD(ST.item) && foldTabs().length > 1; }
function foldBig() { return rows.length >= FOLD_ROOMS_ANY || (rows.length >= FOLD_ROOMS && foldTabs().length >= FOLD_FLOORS); }
function foldState() {
  var id = ST.item.id, s = FOLDS[id];
  if (s) return s;
  s = FOLDS[id] = {};
  var m = FSAVE[id];
  if (m && Date.now() - m.t < FOLD_KEEP && rows.some(function (r) { return r.status === '未' && m.o.indexOf(r.tab) >= 0; })) m.o.forEach(function (t) { s[t] = true; });
  else if (!foldBig()) foldTabs().forEach(function (t) { s[t] = true; });
  else { var r = rows.filter(function (x) { return x.status === '未'; })[0]; if (r) s[r.tab] = true; }
  return s;
}
function foldShowOpen() {   // はじめて開いたとき：開いている階が画面の下に隠れていたら、見えるところまで動かす（1つ下の階の見出しも見せる）
  var s = foldSecs().filter(function (x) { return !x.lastChild.hidden; })[0], sc = $('scroll'); if (!s) return;
  var y = s.getBoundingClientRect().top - sc.getBoundingClientRect().top;
  if (y + 120 > sc.clientHeight) sc.scrollTop += y - 60;
}
function foldHead(r) {   // 階の見出し（押すと開閉）と、その階の部屋を入れる箱
  var open = !!foldState()[r.tab], sec = el('div', 'fl'), h = el('h3', 'fh'), b = el('button'), body = el('div', 'frows');
  var all = rows.filter(function (x) { return x.tab === r.tab; });
  var left = all.filter(function (x) { return x.status === '未'; }).length;   // 「未のみ」と同じ数え方
  h.setAttribute('data-key', r.key); sec.setAttribute('data-tab', r.tab);
  b.appendChild(el('span', 'tri')); b.appendChild(el('span', '', r.floor));
  b.appendChild(el('span', 'left' + (left ? '' : ' done'), left ? 'あと ' + left + '／' + all.length : '✓ 完了'));
  b.addEventListener('click', function () { setFold(sec, !foldState()[r.tab]); foldAllLabel(); foldSave(); });
  h.appendChild(b); sec.appendChild(h); sec.appendChild(body); $('list').appendChild(sec);
  setFold(sec, open);
  return body;
}
function setFold(sec, open) {
  var sc = $('scroll'), stuck = sec.getBoundingClientRect().top < sc.getBoundingClientRect().top;
  foldState()[sec.getAttribute('data-tab')] = open;
  sec.lastChild.hidden = !open;
  sec.querySelector('button').setAttribute('aria-expanded', open ? 'true' : 'false');
  if (!open && stuck && sec.offsetParent) sc.scrollTop += sec.getBoundingClientRect().top - sc.getBoundingClientRect().top;   // 途中まで見ていた階を閉じても、その階の見出しが見えるように
}
function foldSecs() { return [].slice.call(document.querySelectorAll('#list .fl')); }
function foldAllLabel() {
  var b = $('foldAll'), secs = foldSecs();
  b.hidden = !secs.length;
  b.textContent = secs.some(function (s) { return !s.lastChild.hidden; }) ? 'すべて閉じる' : 'すべて開く';
}
$('foldAll').addEventListener('click', function () {
  var secs = foldSecs(), open = !secs.some(function (s) { return !s.lastChild.hidden; });
  Object.keys(foldState()).forEach(function (k) { if (!open) foldState()[k] = false; });   // 「未のみ」で隠れている階も閉じる
  secs.forEach(function (s) { setFold(s, open); });
  foldAllLabel(); foldSave();
});

function render() {
  var only = $('only').checked, sc = $('scroll'), top = sc.scrollTop, box = $('list');
  box.innerHTML = '';
  var act = rows.filter(function (r) { return !isFixed(r); });   // 拒否確定の行は数えない
  var done = act.filter(function (r) { return r.status !== '未'; }).length;
  $('count').textContent = '訪問 ' + done + '／' + act.length;   // 一覧と同じ書き方（2026-12-20 08:15）
  if (ST.item.wait) {   // 準備中（2026-12-30）：位置合わせの状況を出し、記録はできないようにする
    var gs = groupsOf(), ok = gs.filter(function (g) { return PLACED[g.key]; }).length;
    $('count').textContent = '位置 ' + ok + '／' + gs.length;
    box.appendChild(el('div', 'waitnote', '準備中の区域です。見るだけで、記録はできません。' + (ok < gs.length ? '地図の点線の建物は、まだ仮の位置です。' : '位置合わせは終わっています。')));
  }
  var lastKey = null, lastArea = null, shown = 0, fold = foldOn(), into = box;   // into：部屋の行を入れる場所（開閉があるときは、その階の箱）
  rows.forEach(function (r) {
    if (only && !r.keep && (r.status !== '未' || isFixed(r))) return;   // 未のみ：拒否確定の行も出さない
    if (r.area && r.area !== lastArea) box.appendChild(el('div', 'banchi', r.area));   // 番地が2つ以上あるシートだけ、番地の見出しを入れる
    lastArea = r.area;
    var key = r.tab ? 'F|' + r.tab : r.key + '|' + r.building;   // 大規模は階ごとに見出し
    if (key !== lastKey) {
      lastKey = key;
      if (fold) into = foldHead(r);
      else {
      var h = r.tab ? el('h3', 'floor' + (r.key === sel ? ' sel' : ''), r.floor) : el('h3', r.key === sel ? 'sel' : '', r.no + '　' + (r.building || '戸建'));
      h.setAttribute('data-key', r.key);
      h.addEventListener('click', function () { pickNo(r.key, false); });
      box.appendChild(h);
      }
    }
    shown++;
    var idx = OPTIONS.indexOf(r.status);
    var fixed = isFixed(r);
    var row = el('div', 'row s' + idx + (fixed ? ' fixed' : '') + (r.key === sel ? ' selb' : ''));
    row.setAttribute('data-row', r.row); if (r.tab) row.setAttribute('data-tab', r.tab);
    var room = el('div', 'room', r.room || '—');
    var mid = el('div', 'mid');
    [room, mid].forEach(function (x) {
      x.addEventListener('click', function () { if (longPressed) { longPressed = false; return; } pickNo(r.key, false); });
      onLongPress(x, row, function () { copyRoom(r); });   // 長押しで、この部屋の情報をコピーする
    });
    row.appendChild(room);
    if (r.note) mid.appendChild(el('div', 'note' + (r.note.indexOf('語') >= 0 ? ' lang' : ''), r.note));
    var info = el('div', 'info');
    [r.type, r.date, (r.band && r.band !== '未') ? r.band : ''].filter(Boolean).forEach(function (t) { info.appendChild(el('span', '', t)); });
    mid.appendChild(info);
    row.appendChild(mid);
    var s = el('select');
    s.setAttribute('aria-label', (r.room || r.no) + ' の訪問状況');
    var opts = AREA_OPTIONS.indexOf(r.status) < 0 ? [r.status].concat(AREA_OPTIONS) : AREA_OPTIONS;
    opts.forEach(function (o) { var op = el('option', '', o); op.value = o; if (o === (r.pending || r.status)) op.selected = true; s.appendChild(op); });
    s.disabled = !!r.pending || fixed || !!ST.item.wait;   // 拒否が確定した行は、アプリからは変えられない
    s.addEventListener('change', function () { save(r, s); });
    row.appendChild(s);
    into.appendChild(row);
  });
  $('msg').textContent = shown ? '' : '表示する行がありません';
  foldAllLabel();
  sc.scrollTop = top;
  drawMarkers();
}

var saving = 0, RETRY_WAIT = [1500, 4000];   // 失敗したとき、自動でやり直すまでの待ち時間（2回まで）
function save(r, s) {
  var it = ST.item, value = s.value;
  if (it.wait) return;   // 準備中：記録しない
  r.pending = value; s.disabled = true; saving++; saveBegin(it.id);
  toast('保存中…');
  function finish() { saving--; delete r.pending; saveEnd(it.id); }
  function send(tries) {
    SERVER.save(it, r, value, function (res) {
      finish();
      var wasLeft = ST.item === it && rows.some(function (x) { return x.status === '未' && !isFixed(x); });   // 記録する前に、未の部屋が残っていたか
      r.status = value; r.date = res.date; r.band = res.band; r.keep = true;   // 別の区域へ移っていても、覚えている内容を直しておく
      var m = MEM[it.id];
      if (m && m.rows.indexOf(r) >= 0) PROG[it.id] = countRows(m.rows); else { delete MEM[it.id]; delete PROG[it.id]; }
      if (ST.item !== it) { toast('✓ 保存しました', 1800); return; }   // 保存中に別の区域へ移ったとき
      render();
      if (MOTION.savePulse) {   // 保存が完了したときだけ知らせる（失敗したときは出さない）
        MapView.pulse(r.key);
        var done1 = document.querySelector('.row[data-row="' + r.row + '"]' + (r.tab ? '[data-tab="' + r.tab + '"]' : ''));   // 大規模は階が違っても行の番号が同じなので、階も見る
        if (done1 && done1.offsetParent) playOnce(done1, 'flash');
      }
      var left = rows.filter(function (x) { return x.status === '未' && !isFixed(x); }).length;
      if (saving) toast('保存中…');
      else if (!left && wasLeft) toast('✓ 保存しました。この' + (isD(it) ? '建物' : '番地') + 'はすべて回りました', 3500);   // 最後の1件を記録したとき
      else toast('✓ 保存しました', 1800);
    }, function (e) {
      var msg = (e && e.message) || String(e);
      var kind = SERVER.saveFailure(msg, e), changed = kind === 'changed', retryable = kind === 'retry';
      // 電波が弱いときなどは、少し待って自動でやり直す（同じ内容を送り直すだけなので、2回届いても問題ない）
      if (retryable && tries < RETRY_WAIT.length) {
        toast('つながりにくいため、もう一度送っています…');
        setTimeout(function () { send(tries + 1); }, RETRY_WAIT[tries]);
        return;
      }
      finish();
      if (saving) toast('保存中…'); else toast('');
      if (ST.item === it) render();
      var label = (r.room || r.no);
      if (changed) {   // シートの行が変わっていたら、最新の状態に読み直す
        alert('保存できませんでした（' + label + '）\n' + msg);
        if (ST.item === it) load();
      } else if (retryable) {
        if (confirm('保存できませんでした（' + label + '）\n電波の良い場所で、もう一度送りますか？')) {
          r.pending = value; saving++; saveBegin(it.id); toast('保存中…'); if (ST.item === it) render(); send(0);
        }
      } else {
        alert('保存できませんでした（' + label + '）\n' + msg);
      }
    });
  }
  send(0);
}

$('only').addEventListener('change', function () { rows.forEach(function (r) { r.keep = false; }); render(); });
$('reload').addEventListener('click', function () { load(); });
// 戻る：来た画面へ（番地の一覧から開いたときはその一覧へ、前回の続きから開いたときは町の一覧へ）。地図は前の位置・拡大のまま
$('backBanchi').addEventListener('click', function () {
  NAV.back(ST.from === 'top' ? { v: 'top' } : { v: 'cho', cho: ST.item.cho, kind: KIND });
});

