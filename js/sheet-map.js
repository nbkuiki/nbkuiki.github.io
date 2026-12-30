// ===== 3段目：地図とリスト（2026-12-01 の画面をもとに、選んだ区域に記録できるようにした） =====
var rows = [], sel = null, POS = {}, HINT = {}, PLACED = {}, CENTER = MAP_CONFIG.center, SCALE = 0.5, markerPos = {}, mapStarted = false;

function toLL(x, y) {
  var dx = (x - 180) * SCALE, dy = (y - 118) * SCALE;
  return [CENTER[0] - dy / 111320, CENTER[1] + dx / (111320 * Math.cos(CENTER[0] * Math.PI / 180))];
}
function lngLat(ll) { return [ll[1], ll[0]]; }

// 地図の権利表記：左下に置き（2026-12-20 08:25 まで左上）、「ⓘ」に折りたたむ（開いた直後は文字が出て、地図を動かすと縮む。ⓘ を押すと開く）。
// リストとの境目のそばで誤って押さないよう、右下から移した。リンクは別のタブで開き、アプリの画面は残す。
// OpenStreetMap の帰属表示の指針：どの角でもよく、地図の操作で折りたたんでも、ⓘ から見られればよい
function addAttribution(map) {
  var ctrl = new maplibregl.AttributionControl({ compact: true });
  map.addControl(ctrl, 'bottom-left');   // 2026-12-20 08:25：左上から左下へ（一般的な地図アプリと同じ）
  if (MOTION.attrib) {   // 開け閉めを動かすため、中身はいつも置いておき（details を開いたまま）、見せる・隠すは CSS の切り抜きで行う
    var box = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    if (box) box.addEventListener('click', function (e) {
      if (!e.target.closest('.maplibregl-ctrl-attrib-button')) return;
      e.preventDefault();                 // 開閉の切り替え（compact-show）は地図の部品に任せる
      box.setAttribute('open', '');
    });
  }
  map.getContainer().addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.maplibregl-ctrl-attrib a');
    if (a) { a.target = '_blank'; a.rel = 'noopener'; }
  }, true);
}

var MapView = (function () {
  var byNo = {}, map = null, markers = [], fitted = false, ready = false, pending = null, current = null, fellBack = false, timer = 0;
  function styleFor(name) { return nbStyleFor(name); }
  function useJapaneseLabels() { nbJapaneseLabels(map); }
  function fallback() { clearTimeout(timer); if (fellBack) return; fellBack = true; current = MAP_CONFIG.fallbackStyle; map.setStyle(styleFor(current)); }
  function addLocate() { nbAddLocate(map); }
  function init() {
    current = MAP_CONFIG.defaultStyle;
    try {
      map = new maplibregl.Map({ container: 'map', style: styleFor(current), center: lngLat(CENTER), zoom: MAP_CONFIG.zoom,
        maxZoom: MAP_CONFIG.maxZoom, attributionControl: false, dragRotate: false, pitchWithRotate: false,
        locale: NB_MAP_LOCALE });
      addAttribution(map);
      addLocate();
      map.touchZoomRotate.disableRotation();
      map.on('style.load', function () {
        clearTimeout(timer);
        if (MAP_CONFIG.japaneseLabels) { try { useJapaneseLabels(); } catch (e) {} }
        ready = true;
        if (pending) { draw(pending.groups, pending.sel); pending = null; }
      });
      map.on('error', function () { if (!ready) fallback(); });
      timer = setTimeout(function () { if (!ready) fallback(); }, MAP_CONFIG.fallbackAfterMs);
    } catch (e) { map = null; $('map').style.display = 'none'; }
  }
  function draw(gs, selNo) {
    if (!map) return;
    if (!ready) { pending = { groups: gs, sel: selNo }; return; }
    markers.forEach(function (m) { m.remove(); }); markers = []; byNo = {};
    var bounds = new maplibregl.LngLatBounds();
    gs.forEach(function (g) {
      var e = el('div', 'mk ' + g.cls + (selNo === g.key ? ' sel' : ''), g.no);   // 目印は住宅番号だけ（番地が違っても同じ番号）
      e.style.width = g.w + 'px'; e.style.height = g.h + 'px';
      if (g.sub) e.appendChild(el('small', '', g.sub));
      e.addEventListener('click', function (ev) { ev.stopPropagation(); g.onPick(); });
      markers.push(new maplibregl.Marker({ element: e, anchor: 'center' }).setLngLat(lngLat(g.ll)).addTo(map));
      byNo[g.key] = e;
      bounds.extend(lngLat(g.ll));
    });
    if (!fitted && gs.length) { map.fitBounds(bounds, { padding: 20, maxZoom: 19, duration: 0 }); fitted = true; }
  }
  // 記録が反映された建物の目印から、輪を1回広げる
  function pulse(no) {
    var e = byNo[no]; if (!e) return;
    var r = el('span', 'ring'); e.appendChild(r);
    r.addEventListener('animationend', function () { r.remove(); });
  }
  return { init: init, draw: draw, pulse: pulse,
    panTo: function (ll) { if (map) map.panTo(lngLat(ll)); },
    resize: function () { if (map) map.resize(); },
    refit: function (c) { fitted = false; if (map && c) map.jumpTo({ center: lngLat(c), zoom: MAP_CONFIG.zoom }); } };
})();

