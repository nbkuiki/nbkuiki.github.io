function drawGroups() {
  if (KIND === 'd') { drawGroupsD(); return; }
  var box = $('groups'); box.innerHTML = '';
  var known = {}, waiting = false, looking = false;   // waiting：準備中（データのない丁目）があるか。looking：準備中だが、見るだけならできる丁目があるか
  var chip = function (town, c) {
    var full = town + c.replace(/（[^）]*）/g, ''); known[full] = true; // 「4丁目（一部）」は、括弧を取った「4丁目」のデータを指す
    var has = !!BYCHO[full];
    if (!has && teamOn()) return null;   // グループを選んでいるときは、担当のない丁目を出さない
    var b = el('button', 'chip' + (c && c.length <= 4 ? '' : ' wide') + (ST.picked === full ? ' on' : ''), c || '番地を選ぶ');   // 丁目のない町は、左に町名、右に「番地を選ぶ」
    b.setAttribute('aria-label', full + (has ? '' : '（準備中）'));
    b.disabled = !has; if (!has) waiting = true;
    if (has && BYCHO[full].every(function (it) { return it.wait; })) { b.classList.add('wait'); b.appendChild(el('small', '', '準備中')); b.setAttribute('aria-label', full + '（準備中。見るだけ）'); looking = true; }
    if (has) b.addEventListener('click', function () { ST.picked = full; openCho(full); });
    return b;
  };
  LOCAL.towns.forEach(function (g) {
    var list = g[1].map(function (c) { return chip(g[0], c); }).filter(Boolean);
    if (!list.length) return;
    var grp = el('div', 'grp');
    grp.appendChild(el('div', 'name', g[0]));
    var chips = el('div', 'chips');
    list.forEach(function (b) { chips.appendChild(b); });
    grp.appendChild(chips); box.appendChild(grp);
  });
  // 地図にない町丁目のデータ（目次の追加など）は「その他」にまとめて出す
  var extra = Object.keys(BYCHO).filter(function (k) { return !known[k]; });
  if (extra.length) {
    var grp = el('div', 'grp'); grp.appendChild(el('div', 'name', 'その他'));
    var chips = el('div', 'chips');
    extra.forEach(function (k) {
      var b = el('button', 'chip', k || '町名なし');
      b.addEventListener('click', function () { openCho(k); });
      chips.appendChild(b);
    });
    grp.appendChild(chips); box.appendChild(grp);
  }
  if (waiting) box.appendChild(el('div', 'gnote', '灰色は準備中です'));
  if (looking) box.appendChild(el('div', 'gnote', '「準備中」とある丁目は、見るだけで記録はできません'));
  if (teamOn() && !box.children.length) box.appendChild(el('div', 'gnone', '「' + TEAM + '」の担当区域は、まだ登録されていません'));
}

// 大規模：町名ごとに、丁目のボタンを並べる（目次の並びのまま）
function drawGroupsD() {
  var box = $('groups'); box.innerHTML = '';
  var towns = [], byTown = {};
  DATA.d.items.forEach(function (it) {
    if (!byTown[it.town]) { byTown[it.town] = []; towns.push(it.town); }
    if (byTown[it.town].indexOf(it.cho) < 0) byTown[it.town].push(it.cho);
  });
  towns.forEach(function (t) {
    var grp = el('div', 'grp'); grp.appendChild(el('div', 'name', t || '町名なし'));
    var chips = el('div', 'chips');
    byTown[t].forEach(function (cho) {
      var c = cho.slice(t.length);
      var b = el('button', 'chip' + (c && c.length <= 4 ? '' : ' wide') + (ST.picked === cho ? ' on' : ''), c || '建物を選ぶ');
      b.setAttribute('aria-label', cho || '町名なし');
      b.addEventListener('click', function () { ST.picked = cho; openCho(cho); });
      chips.appendChild(b);
    });
    grp.appendChild(chips); box.appendChild(grp);
  });
}

// ===== 町の番地の一覧（入口の下半分。もとの2段目） =====
// opt.zoom：地図もその町へ寄せる（既定 true。地図から選んだときは地図がもう寄っているので false）
// opt.push：画面の履歴に積む（既定 true。戻る・スワイプで戻ったときは false）
function openCho(cho, opt) {
  opt = opt || {};
  var same = ST.cho === cho && !$('pCho').hidden;
  ST.cho = cho;
  $('bTitle').textContent = cho;
  $('bSum').textContent = KIND === 'd' ? '建物を選んでください' : '番地を選んでください';
  var box = $('bList'); box.innerHTML = '';
  var items = BYCHO[cho] || [], parts = {};
  items.forEach(function (it) {
    var b = el('button', 'ban' + (it.stop ? ' stop' : ''));
    b.setAttribute('data-id', it.id);
    var lb = el('span', 'lb'); lb.appendChild(el('span', '', it.label));
    if (it.wait) lb.firstChild.append(' ', el('span', 'wtag', '準備中'));
    if (it.lock) lb.firstChild.append(' ', el('span', 'alock', 'オートロック'));
    if (it.caution) lb.appendChild(el('span', 'caution', it.caution));
    b.appendChild(lb);
    var pg = el('span', 'pg'), st = el('span', 'st', '…'), bar = el('span', 'bar'), fill = el('i'), met = el('i', 'met');
    bar.appendChild(fill); bar.appendChild(met); pg.appendChild(st); pg.appendChild(bar); b.appendChild(pg);
    b.appendChild(el('span', '', '›'));
    b.addEventListener('click', function () { openSheet(it, 'cho'); });
    var line = el('div', 'banrow'); line.appendChild(b);
    if (it.center) {   // 道案内（2026-12-20）：Google マップで、現在地からこの番地（建物）へ
      var a = el('a', 'navlink'); a.href = navUrl(it.center); a.target = '_blank'; a.rel = 'noopener';
      a.setAttribute('aria-label', it.label + 'への道案内（Google マップ）'); a.innerHTML = NAV_SVG;
      line.appendChild(a);
    }
    box.appendChild(line);
    parts[it.id] = { st: st, fill: fill, met: met };
  });
  $('eTitle').hidden = true; $('backTop').hidden = false;   // 見出しに戻るボタン
  if (!same) {
    $('pTop').hidden = true; $('pCho').hidden = false; $('escroll').scrollTop = 0;
    if (MOTION.tabs) playOnce($('pCho'), 'in-r');
  }
  markRow(EntryMap.pickedId(), false);
  EntryMap.setCho(cho);   // ほかの丁目を薄く（2026-12-20）
  if (opt.zoom !== false && !same) EntryMap.focusCho(cho);
  if (opt.push !== false && !same) NAV.push({ v: 'cho', cho: cho, kind: KIND });
  loadProgress(items, parts);
}
// 一覧の行を選んだ状態にする（地図のピンを押したとき）。scroll：その行まで一覧を動かす
function markRow(id, scroll) {
  [].forEach.call(document.querySelectorAll('#bList .ban'), function (b) {
    var on = !!id && b.getAttribute('data-id') === id;
    b.classList.toggle('sel', on);
    if (on && scroll) b.scrollIntoView({ block: 'nearest', behavior: MOTION.screens ? 'smooth' : 'auto' });
  });
}
// 町の一覧に戻す（地図は区域の全体へ）。animate：一覧を左から出す
function showTopPanel(animate) {
  var was = !$('pCho').hidden;
  ST.cho = ''; $('pCho').hidden = true; $('pTop').hidden = false; EntryMap.setCho('');
  $('eTitle').hidden = false; $('backTop').hidden = true;
  if (was) { $('escroll').scrollTop = 0; if (animate && MOTION.tabs) playOnce($('pTop'), 'in-l'); }
}

// 訪問の進み具合（2026-12-23 10:45 に読み方を変えた）：
//  1. とっておいた分を、1回でまとめてもらって、すぐ出す（シートは開かない）
//  2. 残りだけを PROG_BATCH 件ずつ同時に読み、届いた順に出す。同時に送るのは PROG_MAX 回まで（Google の上限は1人30）
//  0. この端末で前に受け取った数があれば、通信を待たずに出しておく（2026-12-23 11:00）。1 と 2 で最新に置き換わる
var PROG = {};   // シートのID → 進み具合。アプリを開いている間だけ
var PROG_BATCH = 2, PROG_MAX = 10, PROG_CACHED = 100, progRun = 0, progBusy = 0, progQueue = [];
function progNext() {
  while (progBusy < PROG_MAX && progQueue.length) { progBusy++; progQueue.shift()(); }
}
function loadProgress(items, parts) {
  var seen = {}, d = KIND === 'd', run = ++progRun;   // run：別の町を開いたら、前の町の分は捨てる
  progQueue = [];
  var waits = items.filter(function (x) { return x.wait; }); items = items.filter(function (x) { return !x.wait; });
  loadPlaces(waits, parts, run, !items.length);
  if (!items.length) return;
  function call(ids, cachedOnly, ok, ng) { SERVER.progress(d ? 'd' : 'g', ids, cachedOnly, ok, ng); }
  function put(res) {
    var ids = Object.keys(res); if (!ids.length) return;
    ids.forEach(function (id) {
      var p = res[id], ui = parts[id];
      if (!ui) return;
      if (p.error) { if (!seen[id]) ui.st.textContent = '読めません'; return; }
      seen[id] = PROG[id] = p;
      if (!p.total && !p.fixed) { ui.st.textContent = '—'; return; }
      // 2026-12-20：文字は「訪問 n／n」だけ。バーは青＝訪問、薄い赤＝会えた（空きを除いた部屋のうち）。全員に会えたら緑（完了）
      // 拒否確定の行は数えない。空きだけの番地（会う相手がいない）も完了。met がない古い結果（公開直後）は会えたを出さない
      var hasMet = p.met !== undefined, base = p.base || 0;
      var full = hasMet && p.total > 0 && (base === 0 || p.met >= base);
      ui.st.textContent = p.total ? '訪問 ' + p.done + '／' + p.total : '—';
      ui.fill.style.width = (full ? 100 : p.total ? Math.round(p.done / p.total * 100) : 0) + '%';
      ui.fill.className = full ? 'done' : '';
      ui.met.style.width = (!full && hasMet && base ? Math.round(p.met / base * 100) : 0) + '%';
    });
    var done = 0, total = 0; Object.keys(seen).forEach(function (id) { done += seen[id].done; total += seen[id].total; });
    $('bSum').textContent = (d ? '建物' : '番地') + 'を選んでください　訪問 ' + done + '／' + total;
  }
  function rest(ids) {   // シートを開いて数える分
    for (var i = 0; i < ids.length; i += PROG_BATCH) (function (part) {
      progQueue.push(function () {
        function end() { progBusy--; progNext(); }
        call(part, false, function (res) { try { if (run === progRun) put(res); } finally { end(); } }, end);
      });
    })(ids.slice(i, i + PROG_BATCH));
    progNext();
  }
  var all = items.map(function (x) { return x.id; }), known = {};
  all.forEach(function (id) { if (PROG[id]) known[id] = PROG[id]; });
  put(known);
  for (var k = 0; k < all.length; k += PROG_CACHED) (function (ids) {
    call(ids, true, function (res) {
      if (run !== progRun) return;
      put(res); rest(ids.filter(function (id) { return !res[id]; }));
    }, function () { if (run === progRun) rest(ids); });   // まとめてもらえなかったときは、全部を読みに行く
  })(all.slice(k, k + PROG_CACHED));
}
// 準備中の区域（2026-12-30）：訪問の数の代わりに、位置合わせが済んだ建物の数を出す。only：この町が準備中の番地だけのとき、見出しに合計も出す
function loadPlaces(list, parts, run, only) {
  var sum = { done: 0, total: 0 };
  if (list.length && only) $('bSum').textContent = '準備中です（見るだけ）';
  list.forEach(function (it) {
    var ui = parts[it.id];
    progQueue.push(function () {
      function end() { progBusy--; progNext(); }
      SERVER.places(it, function (p) {
        try {
          if (run !== progRun) return;
          ui.st.textContent = p.total ? '位置 ' + p.done + '／' + p.total : '—';
          ui.fill.style.width = (p.total ? Math.round(p.done / p.total * 100) : 0) + '%';
          ui.fill.className = p.total && p.done >= p.total ? 'done' : '';
          sum.done += p.done; sum.total += p.total;
          if (only) $('bSum').textContent = '準備中です（見るだけ）　位置合わせ ' + sum.done + '／' + sum.total;
        } finally { end(); }
      }, function () { if (run === progRun) ui.st.textContent = '読めません'; end(); });
    });
  });
  progNext();
}
$('backTop').addEventListener('click', function () { NAV.back({ v: 'top' }); });

