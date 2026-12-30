// ===== サーバーとのやり取りの窓口（GitHub版） =====
// 画面のほかの部分は、サーバーをここだけから呼ぶ。呼び方と返ってくる形は、GAS版の窓口と同じ。
// 目次と進み具合はGASから、部屋の一覧と記録はシートから直接。シートの値から答えを作る決まりごとは rules.js（GAS版の Rules.gs と同じもの）
// ok：答えが届いたとき。ng：失敗したとき（e.message に日本語の理由）。省いてもよい
var SERVER = (function () {
  function none() {}
  function done(p, ok, ng) { p.then(ok || none, ng || none).catch(function (e) { setTimeout(function () { throw e; }, 0); }); }
  function gridFields(cell) { return encodeURIComponent('properties.timeZone,sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(' + cell + '))))'); }
  var RULE = 'dataValidation(strict,condition(type,values(userEnteredValue)))';

  // ----- 起動 -----
  var first = null, begun = null;   // begun：起動の時にもらった進み具合
  function took(a) { NET.local(a.local); begun = a.prog; return a.index; }
  function boot() {
    if (first) { var f = first; first = null; return f; }
    return NET.gas({ act: 'start' }, 2).then(function (a) { NET.hold(a); return took(a); });
  }

  // ----- シートの形をそろえる -----
  // Sheets API の答え（1つのタブ）を、中身のある最後の行・列までの表に。v：表示の文字、raw：そのままの値、at(行,列)：セル
  function table(sheet) {
    var cells = [], H = 0, W = 0;
    (sheet.data || []).forEach(function (g) {
      (g.rowData || []).forEach(function (row, i) {
        (row.values || []).forEach(function (x, j) {
          var r = (g.startRow || 0) + i, c = (g.startColumn || 0) + j;
          (cells[r] = cells[r] || [])[c] = x;
          if (x.formattedValue !== undefined && x.formattedValue !== '') { H = Math.max(H, r + 1); W = Math.max(W, c + 1); }
        });
      });
    });
    function at(r, c) { return (cells[r] && cells[r][c]) || {}; }
    function make(f) { var v = []; for (var r = 0; r < H; r++) { v.push([]); for (var c = 0; c < W; c++) v[r].push(f(at(r, c))); } return v; }
    return { at: at, H: H, W: W, id: sheet.properties.sheetId,
      v: make(function (x) { return x.formattedValue === undefined ? '' : String(x.formattedValue); }),
      raw: function () { return make(function (x) { var e = x.effectiveValue || {}; return e.numberValue !== undefined ? e.numberValue : x.formattedValue === undefined ? '' : String(x.formattedValue); }); } };
  }
  function listOf(cell) {   // プルダウンの選択肢（直接書いてある形だけ）
    var c = cell.dataValidation && cell.dataValidation.condition;
    return c && c.type === 'ONE_OF_LIST' ? (c.values || []).map(function (o) { return o.userEnteredValue; }) : null;
  }
  function tabRange(tab, a1) { return 'ranges=' + encodeURIComponent("'" + String(tab).replace(/'/g, "''") + "'" + (a1 ? '!' + a1 : '')); }

  // ----- 開く -----
  var POSITION_SHEET = '位置';
  function readArea(id, back) {   // list と位置を1回で。位置のタブがない区域では断られるので、ある分だけで読み直す
    var path = '?fields=' + gridFields('formattedValue,effectiveValue(numberValue),' + RULE) + '&';
    return NET.sheets(id, path + tabRange(NB_SHEET) + '&' + tabRange(POSITION_SHEET), { back: back }).catch(function (e) {
      if (e.code !== 'bad') throw e;
      return NET.sheets(id, '?fields=sheets.properties.title', { back: back }).then(function (r) {
        var has = (r.sheets || []).some(function (s) { return s.properties.title === NB_SHEET; });
        if (!has) throw NET.fail('bad', 'refused', 'この区域に list タブがありません');
        return NET.sheets(id, path + tabRange(NB_SHEET), { back: back });
      });
    });
  }
  function byTitle(res, name) { return (res.sheets || []).filter(function (s) { return s.properties.title === name; })[0]; }

  function openArea(it) {
    return readArea(it.id).then(function (res) {
      var t = table(byTitle(res, NB_SHEET)), pos = {}, p = byTitle(res, POSITION_SHEET);
      var col = columnsFull_(t.v[0] || []);
      if (p) { p = table(p); if (p.H >= 2) pos = positionMap_(p.raw(), p.v); }
      var out = areaRows_(t.v, col, pos), lists = [];
      if (it.wait) return { rows: out.rows, pos: out.pos, hint: out.hint, multi: out.multi, center: it.center, options: [], placed: placedOf(p) };   // 準備中：見るだけ。進み具合には数えない
      for (var r = 1; r < t.H; r++) { var l = listOf(t.at(r, col['訪問状況'])); if (l) lists.push(l); }
      report(['=', 'g', it.id, countList_(t.v)]);   // 開いたついでに数え直して、みんなの進み具合に知らせる
      return { rows: out.rows, pos: out.pos, hint: out.hint, multi: out.multi, center: it.center, options: listOptionsFrom_(lists) };
    });
  }
  // 準備中の区域の位置合わせの状況（2026-12-30）。「更新者」が「住所データ」で始まる行は、住所から付けた仮の位置なので、まだに数える
  var TEMP_BY = '住所データ';
  function placedOf(p) {   // p：位置のタブの表。位置合わせが済んだ建物の手がかり → 位置
    if (!p || p.H < 2) return {};
    var by = headIndex_(p.v[0])['更新者'];
    function own(v) { return v.filter(function (_, r) { return r === 0 || by === undefined || p.v[r][by].indexOf(TEMP_BY) !== 0; }); }
    return positionMap_(own(p.raw()), own(p.v));
  }
  function places(it) {   // 一覧に出す数：{ done, total }（建物の数）
    return readArea(it.id, true).then(function (res) {
      var t = table(byTitle(res, NB_SHEET)), p = byTitle(res, POSITION_SHEET), out = areaRows_(t.v, columnsFull_(t.v[0] || []), placedOf(p && table(p))), seen = {};
      out.rows.forEach(function (r) { seen[r.key] = true; });
      return { done: Object.keys(out.pos).length, total: Object.keys(seen).length };
    });
  }
  function floorFields(rule) { return '?fields=' + gridFields('formattedValue' + (rule ? ',' + RULE : '')); }
  function openBuilding(it) {   // 全階を1回で
    return NET.sheets(it.id, floorFields(true)).then(function (res) {
      var floors = floorsFromApi_(res, true), out = buildingRows_(floors);
      report(['=', 'd', it.id, out.prog]);
      return { rows: out.rows, skipped: out.skipped, options: buildingOptionsFrom_(floors), center: it.center };
    });
  }

  // ----- 進み具合 -----
  function count(kind, id) {   // シートを開いて数える
    if (kind === 'd') return NET.sheets(id, floorFields(false), { back: true }).then(function (res) { return buildingRows_(floorsFromApi_(res, false)).prog; });
    return NET.sheets(id, '?fields=' + gridFields('formattedValue') + '&' + tabRange(NB_SHEET), { back: true }).then(function (res) { return countList_(table(res.sheets[0]).v); });
  }
  function progress(kind, ids, cachedOnly) {
    if (cachedOnly) return sending.then(function () {   // まだ送っていない知らせを一緒に送り、直したあとの数をもらう（記録してすぐ一覧に戻っても、数が前に戻らない）
      return NET.gas({ act: 'progress', kind: kind, ids: ids, ops: ops.splice(0, 200) }, 1);
    }).then(function (a) { return a.prog; });
    var out = {};
    return Promise.all(ids.map(function (id) {
      return count(kind, id).then(function (p) { out[id] = p; report(['=', kind, id, p]); }, function () { out[id] = { error: true }; });
    })).then(function () { return out; });
  }
  // みんなの進み具合への知らせ。少しためて、来た順にまとめて送る。届かなくても画面には出さない（次にだれかが開いた時に直る）
  var ops = [], timer = 0, sending = Promise.resolve();
  function report(op) { ops.push(op); if (!timer) timer = setTimeout(function () { timer = 0; sending = sending.then(flush); }, 1500); }
  function flush() {
    if (!ops.length) return null;
    return NET.gas({ act: 'counts', ops: ops.splice(0, 200) }, 1, true).then(none, none).then(flush);
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(); });   // アプリを閉じる・切り替える時は、待たずに送る

  // ----- 保存 -----
  // 1回目の通信：見出しと、その行と、プルダウンを読んで確かめる。2回目の通信：3つのセルを1回で書く
  var TRY = {};   // 書いたが返事が来なかったもの。送り直しの時、書けていたかを先に確かめる
  function parts(ms, tz) {
    var o = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = Number(p.value); });
    return { at: Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second), hour: o.hour };
  }
  function two(n) { return ('0' + n).slice(-2); }
  function options(id, cell) {   // このセルのプルダウンの選択肢。ほかの範囲を指す形なら、そこを読む
    var direct = listOf(cell), c = cell.dataValidation && cell.dataValidation.condition;
    if (direct) return Promise.resolve(direct);
    if (!c || c.type !== 'ONE_OF_RANGE') return Promise.resolve(null);
    return NET.sheets(id, '/values/' + encodeURIComponent(String(c.values[0].userEnteredValue).replace(/^=/, '')), { ms: 10000 }).then(function (r) {
      return (r.values || []).reduce(function (a, row) { return a.concat(row.map(String)); }, []);
    });
  }
  function rule(f) { try { return f(); } catch (e) { throw NET.fail('rule', e.message === CHANGED_MESSAGE ? 'changed' : 'refused', e.message); } }

  function save(it, r, value) {
    var dai = isD(it), kind = dai ? 'd' : 'g', tab = dai ? String(r.tab) : NB_SHEET, headRow = dai ? D_HEAD_ROW : 1, row = Number(r.row), key = it.id + '|' + tab + '|' + row;
    var status = nbNorm_(value);
    return Promise.resolve().then(function () {
      rule(function () {
        if (it.wait) throw new Error('準備中の区域には、まだ記録できません');
        if (!dai && NB_OPTIONS.indexOf(status) < 0) throw new Error('不正な訪問状況です');
        if ((dai && !D_FLOOR_TAB.test(tab)) || !(row > headRow)) throw new Error(CHANGED_MESSAGE);
      });
      return NET.sheets(it.id, '?fields=' + gridFields('formattedValue,' + RULE) + '&' + tabRange(tab, headRow + ':' + headRow) + '&' + tabRange(tab, row + ':' + row), { ms: 10000 });
    }).catch(function (e) { throw e.code === 'bad' ? NET.fail('rule', 'changed', CHANGED_MESSAGE) : e; }).then(function (res) {
      var t = table(res.sheets[0]), head = t.v[headRow - 1] || [], cur = t.v[row - 1] || head.map(function () { return ''; });
      var c = rule(function () {
        if (!dai) { var a = columnsFull_(head); checkListRow_(cur, a, { no: r.no, building: r.building, room: r.room }); return a; }
        var b = floorCols_(head); if (!b) throw new Error('この階のシートの見出しがそろっていないため、保存できません');
        checkRoomRow_(cur, b, { room: r.room }); return b;
      });
      var cell = t.at(row - 1, c['訪問状況']), was = nbNorm_(cur[c['訪問状況']]);
      return options(it.id, cell).then(function (items) {
        var text = rule(function () {
          if (dai) checkFloorStatus_(status, listOf(cell) || []);
          var s = spellingIn_(items || [], status);
          // GASの書き込みと違い、直接の書き込みはプルダウンにない値も通ってしまう（2026-12-25、本物のシートの形で確かめた）。書く前にここで止める
          if (items && cell.dataValidation.strict && items.indexOf(s) < 0) throw saveError_(new Error('入力規則'), status);
          return s;
        });
        var tz = (res.properties && res.properties.timeZone) || 'Asia/Tokyo', p = parts(NET.now(), tz), d = new Date(p.at);
        var shown = visitShown_(status, two(d.getUTCFullYear() % 100) + '/' + two(d.getUTCMonth() + 1) + '/' + two(d.getUTCDate()), d.getUTCDay() || 7, p.hour);
        var before = TRY[key];
        if (before && before.status === status && was === status && cur[c['訪問日']] === before.shown.date && cur[c['時間帯']] === before.shown.band) {   // 前の1回が、届いていた
          delete TRY[key]; report(['>', kind, it.id, before.was, status]); return before.shown;
        }
        var none = status === NB_UNVISITED;
        TRY[key] = { status: status, was: was, shown: shown };
        return NET.sheets(it.id, ':batchUpdate?fields=spreadsheetId', { ms: 10000, body: { requests: [
          cellPut(t.id, row, c['訪問状況'], { userEnteredValue: { stringValue: text } }),
          none ? cellPut(t.id, row, c['訪問日'], {}) : cellPut(t.id, row, c['訪問日'], { userEnteredValue: { numberValue: p.at / 86400000 + 25569 }, userEnteredFormat: { numberFormat: { type: 'DATE_TIME', pattern: NB_DATE_FORMAT } } }),
          cellPut(t.id, row, c['時間帯'], { userEnteredValue: { stringValue: shown.band } })
        ] } }).then(function () {
          delete TRY[key]; report(['>', kind, it.id, was, status]); return shown;
        }, function (e) { if (e.code !== 'net' && e.code !== 'busy') delete TRY[key]; throw e; });
      });
    });
  }
  function cellPut(sheetId, row, col, cell) {
    return { updateCells: { start: { sheetId: sheetId, rowIndex: row - 1, columnIndex: col }, rows: [{ values: [cell] }],
      fields: 'userEnteredValue' + (cell.userEnteredFormat ? ',userEnteredFormat.numberFormat' : '') } };
  }

  return {
    // 目次：{ options, items, dai, teams, parks, stale }
    index: function (ok, ng) { done(boot(), ok, ng); },
    // とっておいた目次が古いとき、裏で読み直してもらう
    refreshIndex: function () { done(NET.gas({ act: 'refresh' })); },
    // とっておいた進み具合を全部：{ g: { id: 進み具合 }, d: { id: 進み具合 } }。起動の時に、目次と一緒にもらっている
    progressAll: function (ok) { done(Promise.resolve(begun || { g: {}, d: {} }), ok); },
    // 進み具合：{ id: { done, total, fixed, met, base } }。kind：'g'（グループ区域）・'d'（大規模）。cachedOnly：とっておいた分だけ
    progress: function (kind, ids, cachedOnly, ok, ng) { done(progress(kind, ids, cachedOnly), ok, ng); },
    // 準備中の区域の、位置合わせが済んだ建物の数：{ done, total }
    places: function (it, ok, ng) { done(places(it), ok, ng); },
    // 1つの区域・建物の部屋の一覧：{ rows, pos, hint, options, center, skipped }
    open: function (it, ok, ng) { done(isD(it) ? openBuilding(it) : openArea(it), ok, ng); },
    // 訪問状況の保存：{ date, band }。シートの行がずれていたら保存しない
    save: function (it, r, value, ok, ng) { done(save(it, r, value), ok, ng); },
    // 保存の失敗の種類：'changed'（シートの行が変わっていた→読み直す）・'refused'（送り直しても通らない）・'retry'（電波など。送り直せば通るかもしれない）
    saveFailure: function (msg, e) { return (e && e.kind) || 'retry'; },
    // ログインの直後：その返事に入っている目次を、起動に使う
    took: function (a) { first = Promise.resolve(took(a)); }
  };
})();
// 画面の履歴（戻る操作）のしくみ：{ push(状態), replace(状態), setChangeHandler(関数) }。使えないときは null
var pageHistory = (function () {
  var h = { push: function (s) { history.pushState(s, ''); }, replace: function (s) { history.replaceState(s, ''); },
    setChangeHandler: function (f) { window.addEventListener('popstate', function (e) { f({ state: e.state }); }); } };
  return function () { return window.history && history.pushState ? h : null; };
})();
