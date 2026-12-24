// ===== 画面の履歴（iPhone の画面の端からのスワイプ・ブラウザの戻るで、アプリの中の前の画面に戻る） =====
// pageHistory()（窓口）に、画面の状態 { v:'top'|'cho'|'sheet', ... } を積む。
// アプリの「戻る」ボタンも履歴を1つ戻す（history.back）。履歴が使えない端末では、直接その画面へ移る（0.6秒待って変化がなければ）
var NAV = (function () {
  var depth = 0, ok = false, waiting = 0;
  function go(s) {   // 状態 s の画面を出す（履歴には積まない）
    clearTimeout(waiting); waiting = 0; EntryMap.parkShut();
    s = s || { v: 'top' };
    if (s.kind && s.kind !== KIND && DATA[s.kind] && DATA[s.kind].items.length) setKind(s.kind);
    if (s.v === 'sheet') {
      var it = ((DATA[s.kind || KIND].bycho[s.cho]) || []).filter(function (x) { return x.id === s.id; })[0];
      if (it) { openSheet(it, s.from, false); return; }
      s = { v: 'cho', cho: s.cho };
    }
    var fromSheet = $('vSheet').classList.contains('on');
    if (fromSheet) { show('vTop'); drawLast(); EntryMap.resize(); }
    if (s.v === 'cho' && BYCHO[s.cho]) openCho(s.cho, { push: false, zoom: !fromSheet || ST.cho !== s.cho });
    else if (!$('pCho').hidden || ST.cho) { showTopPanel(true); EntryMap.showAll(); }
  }
  return {
    init: function () {
      var h = pageHistory(); if (!h) return;
      try {
        h.replace({ v: 'top' });
        h.setChangeHandler(function (e) { if (depth > 0) depth--; go(e && e.state); });
        ok = true;
      } catch (e) { ok = false; }
    },
    push: function (s) {
      if (!ok) return;
      try { pageHistory().push(s); depth++; } catch (e) { ok = false; }
    },
    replaceTop: function () {   // 種類を切り替えたとき：町の一覧に戻ったので、今の履歴を入口にする
      if (!ok) return;
      try { pageHistory().replace({ v: 'top' }); } catch (e) {}
    },
    back: function (fallback) {
      if (ok && depth > 0) {
        waiting = setTimeout(function () { ok = false; depth = 0; go(fallback); }, 600);   // 履歴が動かないときは直接移る（以後は履歴を使わない）
        try { window.history.back(); return; } catch (e) {}
        clearTimeout(waiting);
      }
      go(fallback);
    }
  };
})();

// 入口の地図と一覧の境目をドラッグして、高さを変える（記録の画面とは別に覚える）
(function () {
  var box = $('mapbox'), bar = $('esplit'), head = document.querySelector('#vTop .ehead');
  // 2026-12-21 21:20：まず地図から大まかな行き先を選ぶので、最初は地図6割・一覧4割（前は42%）。境目を動かしたことのある端末は、覚えている割合のまま
  var KEY = 'entryMapRatio', MIN_MAP = 120, MIN_LIST = 160, ratio = 0.6, raf = 0;
  try { var saved = parseFloat(localStorage.getItem(KEY)); if (saved > 0 && saved < 1) ratio = saved; } catch (e) {}
  function avail() { return window.innerHeight - head.offsetHeight - bar.offsetHeight; }
  function clampPx(px) { return Math.max(MIN_MAP, Math.min(px, avail() - MIN_LIST)); }
  function noMap() { return $('vTop').classList.contains('nomap'); }   // 地図を読み込めなかった：地図の場所をいちばん小さくする（覚えている割合は変えない）
  function apply() { if (!$('vTop').classList.contains('on')) return; box.style.height = (noMap() ? MIN_MAP : Math.round(clampPx(avail() * ratio))) + 'px'; if (!raf) raf = requestAnimationFrame(function () { raf = 0; EntryMap.resize(); }); }
  function setPx(px) { ratio = clampPx(px) / avail(); apply(); }
  function keep() { try { localStorage.setItem(KEY, String(ratio)); } catch (e) {} }
  bar.addEventListener('pointerdown', function (e) { bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); e.preventDefault(); });
  bar.addEventListener('pointermove', function (e) { if (bar.classList.contains('drag')) setPx(e.clientY - head.getBoundingClientRect().bottom - bar.offsetHeight / 2); });
  function end() { if (bar.classList.contains('drag')) { bar.classList.remove('drag'); keep(); } }
  bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  window.addEventListener('resize', apply);
  new MutationObserver(apply).observe($('vTop'), { attributes: true, attributeFilter: ['class'] });
  apply();
})();

// 地図とリストの境目をドラッグして、高さを変える
(function () {
  var mapEl = $('map'), bar = $('splitter'), head = document.querySelector('#vSheet .shead');
  // 2026-12-20：大規模はリストを主に使うので、最初は地図3割・リスト7割。種類ごとに別々に覚える
  var KEY = 'mapRatio', MIN_MAP = 80, MIN_LIST = 120, ratio = 0.4, raf = 0;
  function loadRatio() {
    var d = isD(ST.item); KEY = d ? 'mapRatioD' : 'mapRatio'; ratio = d ? 0.3 : 0.4;
    try { var saved = parseFloat(localStorage.getItem(KEY)); if (saved > 0 && saved < 1) ratio = saved; } catch (e) {}
  }
  loadRatio();
  function avail() { return window.innerHeight - head.offsetHeight - bar.offsetHeight; }
  function clampPx(px) { return Math.max(MIN_MAP, Math.min(px, avail() - MIN_LIST)); }
  function apply() { mapEl.style.flex = '0 0 ' + Math.round(clampPx(avail() * ratio)) + 'px'; if (!raf) raf = requestAnimationFrame(function () { raf = 0; MapView.resize(); }); }
  function setPx(px) { ratio = clampPx(px) / avail(); apply(); }
  function keep() { try { localStorage.setItem(KEY, String(ratio)); } catch (e) {} }
  bar.addEventListener('pointerdown', function (e) { bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); e.preventDefault(); });
  bar.addEventListener('pointermove', function (e) { if (bar.classList.contains('drag')) setPx(e.clientY - head.getBoundingClientRect().bottom - bar.offsetHeight / 2); });
  function end() { if (bar.classList.contains('drag')) { bar.classList.remove('drag'); keep(); } }
  bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  window.addEventListener('resize', apply);
  new MutationObserver(function () { loadRatio(); apply(); }).observe($('vSheet'), { attributes: true, attributeFilter: ['class'] });
})();

LOGIN.begin(start);
