// ===== 地図の部品（MapLibre）の読み込み。自分の場所に置いたものを使う。だめなら、地図なしでリストだけ使う =====
var MAPLIB = (function () {
  var DIR = 'lib/maplibre-5.24.1/', state = 'loading', waiting = [];
  function done(ok) { if (state !== 'loading') return; state = ok ? 'ok' : 'ng'; waiting.splice(0).forEach(function (f) { f(ok); }); }
  function load(again) {
    var sc = document.createElement('script'), timer = setTimeout(next, 12000);
    function next() { clearTimeout(timer); sc.onload = sc.onerror = null; if (again) load(false); else done(false); }   // 電波が弱い時のために、1回だけやり直す
    sc.src = DIR + 'maplibre-gl-csp.js';
    sc.onload = function () {
      clearTimeout(timer);
      if (!window.maplibregl) { next(); return; }
      maplibregl.setWorkerUrl(new URL(DIR + 'maplibre-gl-csp-worker.js', location.href.split('#')[0]).href);
      done(true);
    };
    sc.onerror = next;
    document.head.appendChild(sc);
  }
  load(true);
  return { ready: function (f) { if (state === 'loading') waiting.push(f); else f(state === 'ok'); } };
})();
