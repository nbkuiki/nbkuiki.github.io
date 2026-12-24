// ===== ログインの画面（GitHub版） =====
// 2段階：1. 名前とメールだけで、共有を受けている人かを確かめる → 2. シートを使う許可をもらう
// 引換券と確かめの文字は、Googleへ行って戻る間だけ端末に置き、戻ったらすぐ消す
var LOGIN = (function () {
  var AUTH = 'https://accounts.google.com/o/oauth2/v2/auth', SHEETS = 'https://www.googleapis.com/auth/spreadsheets', WAIT = 'nbWait';
  var HERE = location.origin + location.pathname.replace(/index\.html$/, '');
  var step = 'who', hint = '', client = '', begin = null, started = false;

  function b64(bytes) { return btoa(String.fromCharCode.apply(null, bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function rand() { return b64(crypto.getRandomValues(new Uint8Array(32))); }

  function draw(note, busy) {
    $('vLogin').hidden = false;
    $('lgLead').textContent = !NET.ready() ? 'この住所だけでは使えません。区域係から受け取った住所を、そのまま開いてください。'
      : step === 'who' ? '区域係から共有を受けた、Googleのアカウントでログインしてください。'
      : 'アカウントを確かめました。あと1つ、区域のシートを使う許可が必要です。';
    $('lgHelp').hidden = step !== 'sheet' || !NET.ready();
    $('lgGo').hidden = !NET.ready();
    $('lgGo').disabled = !!busy;
    $('lgGo').textContent = busy ? '確認しています…' : step === 'who' ? 'Googleでログイン' : '許可の画面へ進む';
    $('lgAlt').hidden = step !== 'sheet' || !!busy;
    $('lgNote').textContent = note || '';
  }
  function hide() { $('vLogin').hidden = true; }

  function go() {
    draw('', true);
    var w = { step: step, state: rand(), nonce: rand(), verifier: rand() };
    var id = client ? Promise.resolve(client) : NET.gas({ act: 'config' }, 1).then(function (a) { return (client = a.client); });
    Promise.all([id, crypto.subtle.digest('SHA-256', new TextEncoder().encode(w.verifier))]).then(function (x) {
      if (!NET.put(WAIT, w)) throw NET.fail('error', '', 'この端末では記録を残せないため、ログインできません。プライベートブラウズをやめて、開き直してください');
      var q = { client_id: x[0], redirect_uri: HERE, response_type: 'code', state: w.state, nonce: w.nonce, code_challenge: b64(new Uint8Array(x[1])), code_challenge_method: 'S256' };
      if (step === 'who') { q.scope = 'openid email'; q.prompt = 'select_account'; }
      else { q.scope = 'openid email ' + SHEETS; q.access_type = 'offline'; q.prompt = 'consent'; if (hint) q.login_hint = hint; }
      location.assign(AUTH + '?' + new URLSearchParams(q));
    }).catch(function (e) { draw(e.message); });
  }

  // Googleから戻ってきた時。引換券はすぐ住所から消し、GASに渡す
  function back() {
    var q = new URLSearchParams(location.search);
    if (!q.has('state')) return null;
    history.replaceState(null, '', location.pathname + (NET.address() ? '#' + NET.address() : ''));
    var w = NET.get(WAIT); NET.put(WAIT, null);
    if (!w || w.state !== q.get('state')) return Promise.reject(NET.fail('who'));
    step = w.step;
    if (!q.get('code')) return Promise.reject(NET.fail('google'));
    return NET.gas({ act: 'login', step: w.step, code: q.get('code'), verifier: w.verifier, nonce: w.nonce }).then(function (a) {
      if (w.step === 'who') { step = 'sheet'; hint = a.hint; client = a.client; draw(); return; }
      NET.signIn(a); SERVER.took(a); run();
    });
  }
  function run() { hide(); started = true; $('out').hidden = false; begin(); }
  function lost(e) {   // 使っている途中で、ログインが切れた・共有から外された
    step = 'who'; draw(e.message);
  }

  $('lgGo').addEventListener('click', function () { go(); });
  $('lgAlt').addEventListener('click', function () { step = 'who'; hint = ''; draw(); });
  $('out').addEventListener('click', function () {
    if (!confirm('ログアウトしますか？\nこの端末で使うには、もう一度ログインが必要になります')) return;
    NET.gas({ act: 'forget' }).catch(function () {}).then(function () { NET.signOut(); location.reload(); });
  });
  window.addEventListener('hashchange', function () { var a = NET.address(); NET.pick(); if (NET.address() !== a) location.reload(); });

  return {
    // f：目次を読み始める関数（entry.js の start）
    begin: function (f) {
      begin = f; NET.lost(function (e) { if (started) lost(e); });
      var came = back();
      if (came) { draw('', true); came.catch(function (e) { if (e.code === 'noshare' || e.code === 'who') step = 'who'; draw(e.message); }); return; }
      if (!NET.ready() || !NET.signedIn()) {
        draw(); if (NET.ready()) NET.gas({ act: 'config' }).then(function (a) { client = a.client; }, function () {});   // 押した時に待たせないため
        return;
      }
      run();
    }
  };
})();
