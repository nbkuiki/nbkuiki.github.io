// ===== 通信（2026-12-25、GitHub版） =====
// NET.gas    ：GASへの頼みごと（ログインの係・目次と進み具合の係）
// NET.sheets ：シートへの読み書き。ログインした本人の短い許可で、画面から直接
// 端末に残すのは、GASの場所（住所の # の後ろから受け取る）・合言葉・地域だけの値だけ。短い許可はこの中の変数だけに置き、シートの中身は残さない
var LOCAL = { towns: [], center: [35.68, 139.76] };   // 地域だけの値（町の一覧と地図の中心）。GASから受け取る。ここの中心は、届くまでの仮の値（東京駅の近く）

var NET = (function () {
  var K = { gas: 'nbGas', sid: 'nbSid', local: 'nbLocal' };
  var WORDS = {
    net: '通信できませんでした',
    busy: '混み合っています。少し待ってから、もう一度お試しください',
    login: 'もう一度ログインが必要です',
    noshare: 'このアカウントでは使えません。区域係から共有を受けたアカウントでログインしてください',
    google: 'Googleのログインが途中で終わりました。もう一度お試しください',
    who: 'ログインを始めた時と合いませんでした。もう一度お試しください',
    scope: 'シートを使う許可のチェックが入っていませんでした。もう一度ログインして、チェックを入れてください',
    norefresh: 'Googleから必要な返事が届きませんでした。もう一度ログインしてください',
    closed: 'この区域のシートを開く権限がありません（担当者に連絡してください）',
    readonly: 'この区域のシートに書き込む権限がありません（担当者に連絡してください）',
    locked: 'シートのこの場所は保護されていて、書き込めません（担当者に連絡してください）',
    setup: '目次の設定がまだ終わっていません（区域係に連絡してください）',
    error: 'うまくいきませんでした'
  };
  // 失敗。code：番号。kind：保存の失敗の種類（SERVER.saveFailure の答え。省くと 'retry'）
  function fail(code, kind, text) { var e = new Error(text || WORDS[code] || WORDS.error); e.code = code; e.kind = kind || 'retry'; return e; }

  function get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function put(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // 返事が ms だけ来なければ、あきらめて「通信できない」にする
  function ask(url, opt, ms) {
    var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, ms);
    opt.signal = stop.signal; opt.credentials = 'omit'; opt.referrerPolicy = 'no-referrer';
    return fetch(url, opt).then(function (r) { return r.text().then(function (t) { return { status: r.status, text: t }; }); })
      .catch(function () { throw fail('net'); })
      .finally(function () { clearTimeout(timer); });
  }

  // ----- GAS -----
  var skew = 0, sid = get(K.sid), pass = null, making = null, onLost = function () {};
  // tries：届かなかった・混んでいる時に、やり直してよい回数（ログインの引換券は1回しか使えないので0）
  function gas(q, tries, keepalive) {
    var body = {}; Object.keys(q).forEach(function (k) { body[k] = q[k]; });
    if (q.act !== 'config' && q.act !== 'login') body.sid = sid;
    var t0 = Date.now();
    return ask('https://script.google.com/macros/s/' + get(K.gas) + '/exec', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), keepalive: !!keepalive }, 30000)
      .then(function (r) {
        var a = null; try { a = JSON.parse(r.text); } catch (e) {}
        if (!a) throw fail('busy');   // GASが混んでいる時などは、決まった形でない返事が来る
        if (a.now) { var d = a.now - (t0 + Date.now()) / 2; skew = Math.abs(d) > 30000 ? d : 0; }
        if (a.ng) throw fail(a.ng, a.ng === 'login' || a.ng === 'noshare' ? 'refused' : 'retry');
        return a;
      }).catch(function (e) {
        if (tries > 0 && (e.code === 'net' || e.code === 'busy')) return wait(1500).then(function () { return gas(q, tries - 1, keepalive); });
        if (e.code === 'login' || (e.code === 'noshare' && q.act !== 'login')) { signOut(); onLost(e); }
        throw e;
      });
  }
  function hold(a) { pass = { token: a.token, end: Date.now() + (a.sec - 120) * 1000 }; }
  // 短い許可。切れていたら、GASに作り直してもらう。同時に何度も頼まない
  function permit() {
    if (pass && pass.end > Date.now()) return Promise.resolve(pass.token);
    if (!sid) return Promise.reject(fail('login', 'refused'));
    if (!making) making = gas({ act: 'renew' }, 1).then(function (a) { hold(a); return a.token; }).finally(function () { making = null; });
    return making;
  }
  function signOut() { sid = null; pass = null; put(K.sid, null); put(K.local, null); }

  // ----- シート -----
  // Googleの決まりで、読むのは1人1分60回まで。裏で数える分は、開く・記録する分を残して使う
  var READS = [], ROOM = 40;
  function room() {
    var now = Date.now(); while (READS.length && now - READS[0] > 60000) READS.shift();
    return READS.length < ROOM ? Promise.resolve() : wait(Math.min(5000, 60100 - (now - READS[0]))).then(room);
  }
  // opt.body：書く時の中身。opt.back：裏で数える分（空きを待つ）。opt.ms：待つ時間。
  // 失敗の番号：bad（タブや行がない）・closed・readonly・locked・busy・net
  function sheets(id, path, opt, n) {
    opt = opt || {}; n = n || 0;
    return (opt.back ? room() : Promise.resolve()).then(permit).then(function (token) {
      if (!opt.body) READS.push(Date.now());
      var o = { headers: { Authorization: 'Bearer ' + token } };
      if (opt.body) { o.method = 'POST'; o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opt.body); }
      return ask('https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(id) + path, o, opt.ms || 20000);
    }).then(function (r) {
      if (r.status === 200) return JSON.parse(r.text);
      if (r.status === 401 && n < 1) { pass = null; return sheets(id, path, opt, n + 1); }
      if (r.status === 429 || r.status >= 500) {
        if (n < 3 && !(opt.body && r.status !== 429)) return wait((opt.back ? 8000 : 1000) * Math.pow(2, n) * (0.75 + Math.random() / 2)).then(function () { return sheets(id, path, opt, n + 1); });
        throw fail('busy');
      }
      if (r.status === 403 || r.status === 404) throw fail(opt.body ? 'readonly' : 'closed', 'refused');
      if (r.status === 400) throw /protected/i.test(r.text) ? fail('locked', 'refused') : fail('bad', 'refused');
      throw fail('error');
    });
  }

  // GASの場所は、住所の # の後ろで受け取る。ホーム画面に置く時も残るよう、住所からは消さない
  function pick() {
    var m = location.hash.match(/^#([A-Za-z0-9_-]{40,120})$/);
    if (m && get(K.gas) !== m[1]) { signOut(); put(K.gas, m[1]); }
  }
  pick();
  var kept = get(K.local);
  if (sid && kept && kept.towns && kept.center) LOCAL = kept;

  return {
    fail: fail, gas: gas, sheets: sheets, hold: hold, signOut: signOut, get: get, put: put, pick: pick,
    ready: function () { return !!get(K.gas); }, signedIn: function () { return !!sid; }, known: function () { return LOCAL === kept; },
    address: function () { return get(K.gas); },
    signIn: function (a) { sid = a.sid; put(K.sid, sid); hold(a); },
    local: function (x) { LOCAL = x; put(K.local, x); },
    now: function () { return Date.now() + skew; },   // 端末の時計がずれている時は、GASの時計に合わせる
    lost: function (f) { onLost = f; }
  };
})();
