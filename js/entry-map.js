// ===== 地図の部品の共通の設定（1段目と3段目で同じものを使う） =====
var NB_MAP_LOCALE = { 'GeolocateControl.FindMyLocation': '現在地を表示', 'GeolocateControl.LocationNotAvailable': '現在地を使えません' };
function nbStyleFor(name) {
  var s = MAP_CONFIG.styles[name];
  if (s.raster) return { version: 8, sources: { base: { type: 'raster', tiles: [s.raster], tileSize: 256, maxzoom: s.maxzoom, attribution: s.attribution } }, layers: [{ id: 'base', type: 'raster', source: 'base' }] };
  return s.url;
}
function nbJapaneseLabels(map) {   // 地名は日本語の名前を優先して出す
  var st = map.getStyle(); if (!st || !st.layers) return;
  st.layers.forEach(function (l) {
    if (l.type !== 'symbol' || !l.layout || !l.layout['text-field']) return;
    if (JSON.stringify(l.layout['text-field']).indexOf('name') < 0) return;
    map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ja'], ['get', 'name:nonlatin'], ['get', 'name']]);
  });
}
// 現在地ボタン。位置は端末の中で地図に表示するだけで、保存も送信もしない
function nbAddLocate(map) {
  try {
    var g = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true, timeout: 15000 },
      fitBoundsOptions: { maxZoom: 18 }, trackUserLocation: true });
    g.on('error', function () { toast('現在地を取得できません。端末とブラウザの位置情報の許可を確認してください', 5000); });
    map.addControl(g, 'bottom-right');   // 片手で押しやすい右下
  } catch (e) {}
}

// ===== 1段目：入り口の地図（2026-12-19。手描きの簡易地図をやめ、3段目と同じ地図に） =====
// 仕様：01_グループ区域\docs\2026-12-19_1855_入り口の地図_仕様.md
// 引いて見ると町名、寄せると番地のピン。番地の位置は目次の「中心緯度」「中心経度」。位置のない番地は一覧から選ぶ。
/** メンテ中の黄色い点（2026-12-20 23:10）。inline：見出しの文字の横に置くとき */
function maintDot(inline) { var d = el('em', 'mdot' + (inline ? ' in' : '')); d.setAttribute('aria-hidden', 'true'); return d; }
var ENTRY_SWITCH_ZOOM = 15;   // これより寄ると番地のピン、引くと町名（実機で見て調整する）
var EntryMap = (function () {
  var map = null, started = false, ready = false, fellBack = false, timer = 0;
  var items = [], marks = [], picked = null, needFit = true, mode = 'g', active = null;   // active：担当の番地か（グループを選んでいるとき）
  var choMarks = {}, curCho = '', pop = null;   // choMarks：町名（大規模はまとめた丸）の要素。curCho：一覧で開いている丁目（ほかを薄く）。pop：大規模の名前の吹き出し
  function placed() { return items.filter(function (it) { return it.center; }); }
  function isOff(it) { return !!active && !active(it); }
  function boundsOf(list) { var b = new maplibregl.LngLatBounds(); list.forEach(function (it) { b.extend(lngLat(it.center)); }); return b; }
  function banLabel(it) { return mode === 'd' ? it.label : String(it.label).replace(/番地/g, ''); }   // 「9・10・11番地」→「9・10・11」。大規模は建物名
  function hasSize() { var e = $('emap'); return e.clientWidth > 0 && e.clientHeight > 0; }
  function fitAll(animate) {   // 区域の全体（位置のある番地がすべて入る範囲）
    if (!map) return;
    var l = placed().filter(function (it) { return !isOff(it) && !it.wait; });   // グループを選んでいるときは、担当の範囲。準備中の区域は入れない
    if (!l.length) l = placed();
    if (!l.length) { map.jumpTo({ center: lngLat(MAP_CONFIG.center), zoom: 14 }); return; }
    map.fitBounds(boundsOf(l), { padding: { top: 56, bottom: 40, left: 64, right: 64 }, maxZoom: 16, duration: animate && MOTION.areaZoom ? 300 : 0 });   // 町名のラベルが端で切れないよう、左右を広めに空ける
  }
  // 前に開いたときの全体の表示位置（2026-12-23 10:45）。目次が届く前から同じ場所を出し、届いたときに地図が飛ばないようにする。区域の範囲だけで、現在地は入らない
  var CAM_KEY = 'nbEntryCam';
  function camSave() { try { var c = map.getCenter(); localStorage.setItem(CAM_KEY, JSON.stringify([c.lng, c.lat, map.getZoom()])); } catch (e) {} }
  function camRead() {
    try {
      var a = JSON.parse(localStorage.getItem(CAM_KEY));
      if (a && a.length === 3 && Math.abs(a[0] - MAP_CONFIG.center[1]) < 0.2 && Math.abs(a[1] - MAP_CONFIG.center[0]) < 0.2 && a[2] >= 8 && a[2] <= 18) return { center: [a[0], a[1]], zoom: a[2] };
    } catch (e) {}
    return { center: lngLat(MAP_CONFIG.center), zoom: 14 };
  }
  function firstFit() { if (!map || !items.length || !hasSize()) return; fitAll(false); needFit = false; camSave(); }   // 目次が届くまでは合わせない
  function setZoomClass() { if (map) $('emap').classList.toggle('z-ban', map.getZoom() >= ENTRY_SWITCH_ZOOM); }
  function drawMarks() {
    if (!map) return;
    closePop();
    marks.forEach(function (m) { m.remove(); }); marks = []; choMarks = {};
    var byCho = {}, order = [];
    placed().forEach(function (it) {
      if (!byCho[it.cho]) { byCho[it.cho] = []; order.push(it.cho); }
      byCho[it.cho].push(it);
      var w = el('div'), s;
      if (mode === 'd') {   // 大規模：青い丸の点（文字なし）。押すと名前の吹き出し（2026-12-20）
        s = el('span', 'emk-dot' + (it.stop ? ' stop' : '') + (picked === it ? ' sel' : '')); s.appendChild(el('i'));
      } else {
        s = el('span', 'emk-ban' + (isOff(it) ? ' off' : '') + (picked === it ? ' sel' : ''), banLabel(it));
      }
      if (it.wait) s.classList.add('wait');   // 準備中：点線の枠
      if (curCho && it.cho !== curCho) s.classList.add('dim');
      if (it.maint) (mode === 'd' ? s.firstChild : s).appendChild(maintDot());   // メンテ中：右上に黄色い点
      s.setAttribute('role', 'button'); s.setAttribute('aria-label', it.cho + ' ' + it.label + (it.wait ? '（準備中）' : it.maint ? '（メンテ中）' : ''));
      w.appendChild(s); it._mk = s;
      w.addEventListener('click', function (e) { e.stopPropagation(); pickBan(it); });
      marks.push(new maplibregl.Marker({ element: w, anchor: 'center' }).setLngLat(lngLat(it.center)).addTo(map));
    });
    order.forEach(function (cho) {   // 町名は、その町の番地の位置の平均に置く
      var l = byCho[cho], lat = 0, lng = 0;
      l.forEach(function (it) { lat += it.center[0]; lng += it.center[1]; });
      var w = el('div'), s;
      if (mode === 'd') {   // 大規模：引いたときは、エリア（町丁目）ごとにまとめた丸。中に建物の数、下に町名（2026-12-20）
        var n = l.length, size = n >= 10 ? 46 : n >= 5 ? 40 : 34;
        s = el('span', 'emk-clu'); var b = el('b', '', String(n)); b.style.width = b.style.height = size + 'px';
        s.appendChild(b); s.appendChild(el('span', '', cho || '町名なし'));
        s.setAttribute('aria-label', (cho || '町名なし') + '：建物 ' + n + ' 件。押すと寄ります');
      } else {
        var off = l.every(isOff);   // 担当の番地が1つもない町は、町名も灰色に
        s = el('span', 'emk-cho' + (off ? ' off' : '') + (l.every(function (x) { return x.wait; }) ? ' wait' : ''), cho || '町名なし');
        s.setAttribute('aria-label', (cho || '町名なし') + 'へ寄る');
      }
      if (curCho && cho !== curCho) s.classList.add('dim');
      // 町丁目のまとまり：中の番地・建物が1つでもメンテ中なら点（位置のない番地も含める）
      if (items.some(function (x) { return x.cho === cho && x.maint; })) {
        (mode === 'd' ? s.firstChild : s).appendChild(maintDot());
        s.setAttribute('aria-label', s.getAttribute('aria-label') + '（メンテ中を含む）');
      }
      s.setAttribute('role', 'button');
      w.appendChild(s); choMarks[cho] = s;
      w.addEventListener('click', function (e) { e.stopPropagation(); zoomCho(l); openCho(cho, { zoom: false }); });   // 地図が寄り、下の一覧もその町に
      marks.push(new maplibregl.Marker({ element: w, anchor: 'center' }).setLngLat([lng / l.length, lat / l.length]).addTo(map));
    });
  }
  // 一覧で開いている丁目（空＝町の一覧）。ほかの丁目の町名・ピンを薄くする（押せる）
  function setCho(cho) {
    curCho = cho || '';
    placed().forEach(function (it) { if (it._mk) it._mk.classList.toggle('dim', !!curCho && it.cho !== curCho); });
    Object.keys(choMarks).forEach(function (c) { choMarks[c].classList.toggle('dim', !!curCho && c !== curCho); });
  }
  function closePop() { if (pop) { pop.remove(); pop = null; } }
  function openPop(it) {   // 大規模：点の上に建物名（注意書きがあれば赤字で）
    closePop();
    var box = el('div'); box.appendChild(el('span', '', it.label));
    if (it.caution) box.appendChild(el('small', '', it.caution));
    pop = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 16, className: 'nb-pop', anchor: 'bottom' })
      .setLngLat(lngLat(it.center)).setDOMContent(box).addTo(map);
  }
  function zoomCho(l) {   // その町の番地が収まるまで寄る（番地のピンに切り替わる高さまでは必ず寄る）
    var cam = null;
    try { cam = map.cameraForBounds(boundsOf(l), { padding: 48, maxZoom: 17 }); } catch (e) {}
    var c = cam && cam.center ? cam.center : lngLat(l[0].center);
    var z = Math.max(cam && cam.zoom ? cam.zoom : 0, ENTRY_SWITCH_ZOOM + 0.3);
    if (MOTION.areaZoom) map.easeTo({ center: c, zoom: z, duration: 350 }); else map.jumpTo({ center: c, zoom: z });
  }
  // 番地のピンを押す：下の一覧のその行を選んだ状態にして見せる（開くのは一覧の行から。押し間違いで画面が変わらないように）
  function pickBan(it) {
    if (picked === it) { clearTimeout(aheadTimer); unpick(); return; }   // 選んでいる番地をもう一度押すと、選択を外す
    if (picked && picked._mk) picked._mk.classList.remove('sel');
    picked = it; if (it._mk) it._mk.classList.add('sel');
    if (mode === 'd') openPop(it);
    if (ST.cho !== it.cho || $('pCho').hidden) openCho(it.cho, { zoom: false });
    markRow(it.id, true);
    readAhead(it);   // 続けて開くことが多いので、先に読んでおく（2026-12-23 11:00）
  }
  function unpick() {
    if (picked && picked._mk) picked._mk.classList.remove('sel');
    picked = null; markRow('', false); closePop();
  }
  function fallback() { clearTimeout(timer); if (fellBack || !map) return; fellBack = true; map.setStyle(nbStyleFor(MAP_CONFIG.fallbackStyle)); }
  function init() {
    if (started) return; started = true;
    MAPLIB.ready(function (ok) {
      var box = $('emap');
      if (!ok) { $('vTop').classList.add('nomap'); box.appendChild(el('div', 'mapmsg', '地図を読み込めませんでした。下の一覧から選んでください')); return; }
      try {
        var cam = camRead();
        map = new maplibregl.Map({ container: 'emap', style: nbStyleFor(MAP_CONFIG.defaultStyle), center: cam.center, zoom: cam.zoom,
          maxZoom: MAP_CONFIG.maxZoom, attributionControl: false, dragRotate: false, pitchWithRotate: false, locale: NB_MAP_LOCALE });
        addAttribution(map);
        nbAddLocate(map);
        addFit();   // 現在地ボタンのあとに足すと、そのすぐ上に並ぶ
        addPark();  // さらにその上に、公園（公園のデータがあるときだけ）
        map.touchZoomRotate.disableRotation();
        map.on('style.load', function () {
          clearTimeout(timer); ready = true;
          if (MAP_CONFIG.japaneseLabels) { try { nbJapaneseLabels(map); } catch (e) {} }
        });
        map.on('error', function () { if (!ready) fallback(); });
        timer = setTimeout(function () { if (!ready) fallback(); }, MAP_CONFIG.fallbackAfterMs);
        map.on('zoom', setZoomClass);
        map.on('movestart', function () { if (!parkOwn) parkView = null; });   // 公園を選んだあとに自分で地図を動かしたら、選択を外しても元の位置へは戻さない
        map.on('click', unpick);   // 地図のほかの場所を押すと、選択を外す
        drawMarks(); setZoomClass();
        firstFit();
      } catch (e) { map = null; $('vTop').classList.add('nomap'); box.appendChild(el('div', 'mapmsg', '地図を表示できません。下の一覧から選んでください')); }
    });
  }
  // 「全体を表示」：現在地ボタンと同じ形の、アイコンだけのボタン（2026-12-19 23:55）。グループを選んでいるときは担当の範囲
  function addFit() {
    var box = el('div', 'maplibregl-ctrl maplibregl-ctrl-group nb-fit'), b = el('button');
    b.type = 'button'; b.title = '全体を表示'; b.setAttribute('aria-label', '全体を表示');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
    b.addEventListener('click', function () { fitAll(true); });
    box.appendChild(b);
    map.addControl({ onAdd: function () { return box; }, onRemove: function () { box.remove(); } }, 'bottom-right');
  }
  // ----- 集合場所の公園（2026-12-22 22:00）：木のボタンで公園リストを出し、選んだ公園だけを地図に出す。選ぶまでは地図も一覧も変えない -----
  // アイコンは Material Icons の「Nature People」（Apache License 2.0）
  var PARK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="4.5" cy="9.5" r="1.5"/><path d="M22.17 9.17c0-3.87-3.13-7-7-7s-7 3.13-7 7A6.98 6.98 0 0 0 14 16.06V20H6v-3h1v-4c0-.55-.45-1-1-1H3c-.55 0-1 .45-1 1v4h1v5h16v-2h-3v-3.88a7 7 0 0 0 6.17-6.95zm-7 5c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z"/></svg>';
  var PARK_ZOOM = 14.5;   // 公園を選んだとき、少なくともこの大きさまで寄る（番地のピンに切り替わる15より手前。町名が見えるまま）
  var parks = [], parkBox = null, parkBtn = null, parkSel = null, parkMark = null, parkView = null, parkOwn = false;   // parkView：公園を選ぶ前の地図の位置。parkOwn：地図を動かしているのがこの機能か
  function parkOpen() { return $('vTop').classList.contains('pkopen'); }
  function parkFull(p) { return p.name + (p.town ? '（' + p.town + '）' : ''); }   // 例：みほん公園（みほん町2丁目）
  function addPark() {
    if (!map || parkBox || !parks.length) return;
    parkBox = el('div', 'maplibregl-ctrl maplibregl-ctrl-group nb-park'); parkBtn = el('button');
    parkBtn.type = 'button'; parkBtn.setAttribute('aria-haspopup', 'dialog'); parkBtn.setAttribute('aria-expanded', 'false');
    parkBtn.innerHTML = PARK_SVG;
    // 公園を選んでいる間に押すと、選択を外す（2026-12-23 15:22。前の ✕ と同じ動き）。選んでいないときは、リストを出す・しまう
    parkBtn.addEventListener('click', function () { if (parkSel && !parkOpen()) pickPark(null); else parkSheet(!parkOpen()); });
    parkBox.appendChild(parkBtn);
    map.addControl({ onAdd: function () { return parkBox; }, onRemove: function () { parkBox.remove(); } }, 'bottom-right');
    $('pkIcon').innerHTML = PARK_SVG;
    parks.forEach(function (p) {
      var b = el('button'); b.type = 'button'; b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', parkFull(p));
      if (p.yomi) b.appendChild(el('small', '', p.yomi));
      b.appendChild(el('span', '', p.name.replace(/(.)公園$/, '$1')));   // 見出しが「集合場所の公園」なので、ボタンでは「公園」を省く
      if (p.town) b.appendChild(el('em', '', '（' + p.town.replace(/丁目$/, '') + '）'));
      b.addEventListener('click', function () { parkSheet(false); pickPark(p); });
      p._btn = b; $('pkGrid').appendChild(b);
    });
    parkGreen(); parkRoom();
  }
  function parkSheet(on) {   // 公園リストを出す・しまう
    if (!parkBtn || on === parkOpen()) return;
    $('vTop').classList.toggle('pkopen', on); parkBtn.setAttribute('aria-expanded', on ? 'true' : 'false'); parkGreen();
    if (on) $('pkGrid').scrollTop = 0;
    try { (on ? $('pkClose') : parkBtn).focus({ preventScroll: true }); } catch (e) {}
  }
  function parkGreen() {   // リストを出している間と、公園を選んでいる間は緑。読み上げの名前も、押したときの動きに合わせる
    parkBtn.classList.toggle('on', parkOpen() || !!parkSel); parkBox.classList.toggle('sel', !!parkSel);
    parkBtn.title = parkSel ? '公園の選択を外す' : '集合場所の公園';
    parkBtn.setAttribute('aria-label', parkSel ? '公園の選択を外す' : '集合場所の公園を選ぶ');
  }
  function parkMove(cam, quick) { parkOwn = true; try { if (quick || !MOTION.areaZoom) map.jumpTo(cam); else { cam.duration = 350; map.easeTo(cam); } } finally { parkOwn = false; } }
  function pickPark(p, quick) {   // 公園を選ぶ：地図に目印、地図と一覧の間に名前と道案内の1行。null で全部消して、地図も選ぶ前の位置へ
    if (!map || !parkBtn || (!p && !parkSel)) return;
    if (!parkSel) parkView = { center: map.getCenter(), zoom: map.getZoom() };
    if (parkSel) { parkSel._btn.classList.remove('sel'); parkSel._btn.setAttribute('aria-pressed', 'false'); }
    if (parkMark) { parkMark.remove(); parkMark = null; }
    parkSel = p; $('parkRow').hidden = !p; parkGreen(); parkRoom();
    if (!p) { var v = parkView; parkView = null; if (v) parkMove(v, quick); return; }
    p._btn.classList.add('sel'); p._btn.setAttribute('aria-pressed', 'true');
    var w = el('div', 'epk'), s = el('span', 'emk-park'), i = el('i'); i.innerHTML = PARK_SVG;
    s.appendChild(i); s.appendChild(el('b', '', p.name)); w.appendChild(s);
    parkMark = new maplibregl.Marker({ element: w, anchor: 'top', offset: [0, -20] }).setLngLat(lngLat(p.ll)).addTo(map);   // 丸の中心が公園の位置
    $('parkName').textContent = p.name; if (p.town) $('parkName').appendChild(el('em', '', '（' + p.town + '）'));
    $('parkNav').innerHTML = NAV_SVG; $('parkNav').href = navUrl(p.ll); $('parkNav').setAttribute('aria-label', p.name + 'への道案内（Google マップ）');
    parkMove({ center: lngLat(p.ll), zoom: Math.max(map.getZoom(), PARK_ZOOM) });
  }
  $('pkClose').addEventListener('click', function () { parkSheet(false); });
  $('pkDim').addEventListener('click', function () { parkSheet(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') parkSheet(false); });
  // 地図が低いとき：右側のボタン3つが、右上のグループの選択とぶつかるので、公園のボタンを隠す。公園を選んでいる間は、外せるように公園のボタンを残し、「全体を表示」を隠す
  function parkRoom() {
    if (!parkBox || !hasSize()) return;
    var low = $('emap').clientHeight < 190 + ($('gpick').hidden ? 8 : 52);
    parkBox.classList.toggle('low', low); $('emap').classList.toggle('pklow', low && !!parkSel);
  }
  $('mapbox').addEventListener('gesturestart', function (e) { e.preventDefault(); });   // iPhoneで画面全体が拡大されるのを防ぐ
  return {
    setItems: function (list, m, act) {
      items = list || []; mode = m || 'g'; active = act || null; picked = null; needFit = true; curCho = '';
      if (map) { drawMarks(); setZoomClass(); firstFit(); } else init();
    },
    prepare: function () { init(); },
    focusCho: function (cho) {   // 一覧で町を選んだとき：地図もその町へ寄る
      if (!map) return;
      var l = placed().filter(function (it) { return it.cho === cho && !isOff(it); });
      if (l.length) zoomCho(l);
    },
    showAll: function () { unpick(); fitAll(true); },
    setParks: function (list) { parks = list; addPark(); },
    parkOff: function () { parkSheet(false); pickPark(null, true); },
    parkShut: function () { parkSheet(false); },
    parkRoom: function () { parkRoom(); },
    setCho: function (cho) { setCho(cho); },
    unpick: function () { unpick(); },
    pickedId: function () { return picked ? picked.id : ''; },
    resize: function () {   // 地図が隠れていた（タブ・画面の切り替え）あとに呼ぶ
      if (!map || !hasSize()) return;
      parkOwn = true; try { map.resize(); } finally { parkOwn = false; } parkRoom();
      if (needFit) firstFit();
    }
  };
})();

