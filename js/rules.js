// build.mjs が Rules.gs と VisitAuto.gs から作ったもの。ここでは直さない
var NB_SHEET = 'list';
var NB_OPTIONS = ['未', '留1', '留2', '空き', '会えた', 'ポスティング', '拒否']; // 全角で持つ。シートの半角「ﾎﾟｽﾃｨﾝｸﾞ」も同じものとして扱う（nbNorm_）
var NB_UNVISITED = '未';
var NB_DATE_FORMAT = 'yy"/"mm"/"dd" "ddd'; // 今のシートと同じ表示（26/10/02 金）。時刻も保存される
function nbNorm_(v) {
  return String(v === null || v === undefined ? '' : v).normalize('NFKC').trim();
}
function nbTimeBand_(hour) {
  if (hour >= 9 && hour < 12) return '9-12';
  if (hour >= 12 && hour < 14) return '12-14';
  if (hour >= 14 && hour < 17) return '14-17';
  if (hour >= 17 && hour < 20) return '17-20';
  return '上記外';
}
/**
 * NB区域アプリ：決まりごと（2026-12-25 のリファクタリングで、App.gs と Daikibo.gs から取り出した）
 *
 * シートから読んだ値（行×列の配列）を受け取り、答えを返すだけの関数。シート・一時保存・ロックには触らない。
 * だから、シートの読み書きを Sheets API に書き直しても、GitHub の画面の側で動かしても、このまま使える。
 * 訪問状況の書き方・時間帯の決まり（nbNorm_・nbTimeBand_・NB_OPTIONS）は、区域のシートと同じ内容に保つ VisitAuto.gs のものを使う。
 */
var NO_BANCHI = '番地未設定（仮）';
var CHANGED_MESSAGE = '一覧が変わっています。最新の状態に読み直すので、もう一度記録してください';
var NB_MET = '会えた';     // 網羅率（会えた数）に数える（2026-12-20。VisitAuto.gs は区域のシートと同じ内容に保つため、ここに置く）
var NB_VACANT = '空き';    // 網羅率の分母から除く（2026-12-20）
// メンテ中の目印（2026-12-20 23:10）：目次の「目次」タブと「大規模」タブの、この名前の列に何か書いてあると、
// 利用者の地図に小さな黄色の点を出す。書く内容は区域係のメモ（例：位置合わせ中）で、アプリには出さない。列がなければ何も出さない
var MAINT_COL = 'メンテ';
var WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'];

/** 見出しの行から { 見出しの名前: 列（0始まり） }。空白は取り除く。同じ名前が2つあるときは、右の列。 */
function headIndex_(headRow) {
  var c = {};
  headRow.forEach(function (h, i) { c[String(h).replace(/\s/g, '')] = i; });
  return c;
}

// ===== 目次 =====
/** 全角数字・丸数字のゆれと空白をそろえる。 */
function norm_(s) {
  return String(s)
    .replace(/[０-９]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
    .replace(/➀/g, '①').replace(/➁/g, '②')
    .replace(/[\s　]/g, '');
}

/** 区域名から町丁目を読み取る形。「○○3丁目」か、丁目のない町の名前（Local.gs の towns で丁目が [''] の町）。 */
var TOWN_PATTERN = null;
function townPattern_() {
  if (!TOWN_PATTERN) {
    var single = LOCAL.towns.filter(function (t) { return t[1].indexOf('') >= 0; }).map(function (t) { return t[0]; });
    TOWN_PATTERN = new RegExp('^(' + ['.*?丁目'].concat(single).join('|') + ')(.*)$');
  }
  return TOWN_PATTERN;
}

/** ファイル名（例：1-1みほん町6丁目4番地）から、町丁目と番地の表示を作る。 */
function parseName_(name) {
  var s = norm_(name).replace(/^\d+-\d+/, '');
  var m = s.match(townPattern_());
  if (!m) return { cho: '', label: NO_BANCHI, n: 9999, suf: '' };
  var nums = (m[2].match(/\d+(?=番地)/g) || []).map(Number);
  var suf = m[2].replace(/\d+番地/g, '');
  return { cho: m[1], label: nums.length ? nums.join('・') + '番地' + suf : NO_BANCHI, n: nums.length ? nums[0] : 9999, suf: suf };
}

/** 「目次」タブの値から、対象（○）の区域の一覧。 */
function indexItems_(v) {
  var c = headIndex_(v[0]);
  ['区域名', 'スプレッドシートID', '対象'].forEach(function (k) {
    if (c[k] === undefined) throw new Error('目次に「' + k + '」の列がありません');
  });
  var get = function (row, k) { return c[k] === undefined ? '' : String(row[c[k]]).trim(); };
  var items = [];
  for (var r = 1; r < v.length; r++) {
    var row = v[r];
    // 「準備中」（2026-12-30）：画面には出すが、見るだけ（記録はできない）。今の版（App.gs）は「○」だけを出す
    var wait = get(row, '対象') === '準備中';
    if ((get(row, '対象') !== '○' && !wait) || !get(row, 'スプレッドシートID')) continue;
    var p = parseName_(get(row, '区域名'));
    if (get(row, '町丁目')) p.cho = norm_(get(row, '町丁目'));   // 目次で町丁目を手で直したとき
    if (get(row, '表示名')) p.label = get(row, '表示名');        // 目次で番地の表示を手で決めたとき
    var lat = Number(get(row, '中心緯度')), lng = Number(get(row, '中心経度'));
    items.push({ id: get(row, 'スプレッドシートID'), cho: p.cho, label: p.label, n: p.n, suf: p.suf,
      center: (lat && lng) ? [lat, lng] : null,
      folder: norm_(get(row, 'グループ')),   // 目次の「グループ」の列＝区域（フォルダ名）。担当グループとの結びつけに使う
      // メンテ中（2026-12-20 23:10）：目次の「メンテ」の列に何か書いてある番地。中身（メモ）は画面に送らない
      maint: get(row, MAINT_COL) !== '',
      wait: wait, posv: get(row, '位置済み') });   // 点検（checkSheets）が書く位置合わせの進み具合。位置合わせの画面だけで使う
  }
  items.sort(function (a, b) {
    var na = (a.label.match(/^\d+/) || [a.n])[0], nb = (b.label.match(/^\d+/) || [b.n])[0];
    return (a.cho < b.cho ? -1 : a.cho > b.cho ? 1 : 0) || (na - nb) || (a.label < b.label ? -1 : 1);
  });
  // 1項目の上限（100KB）に近いので、並べ替えのあとに要らないもの・空のものは省く（2026-12-23 11:00）
  items.forEach(function (it) { delete it.n; delete it.suf; if (!it.maint) delete it.maint; if (!it.wait) delete it.wait; if (!it.posv) delete it.posv; });
  return items;
}

/** 区域の一覧を、画面に送る形に（担当グループの名前を付け、画面で使わないものは外す）。gr は groupTable_ の答え。 */
function screenItems_(items, gr) {
  return items.map(function (it) {
    var o = {}; Object.keys(it).forEach(function (k) { if (k !== 'folder' && k !== 'posv') o[k] = it[k]; });
    if (!o.maint) delete o.maint;               // メンテ中のときだけ送る
    o.team = gr.assign[it.folder] || '';       // この番地を担当するグループ（なければ空）
    return o;
  });
}

/** 「公園」タブの値から、集合場所の公園の一覧。見出しがそろわなければ空。 */
function parkItems_(v) {
  var c = headIndex_(v[0]);
  var out = [];
  if (c['公園名'] !== undefined && c['位置'] !== undefined && c['対象'] !== undefined) {
    var opt = function (row, k) { return c[k] === undefined ? '' : String(row[c[k]]).trim(); };
    for (var r = 1; r < v.length; r++) {
      var name = String(v[r][c['公園名']]).trim();
      var ll = parkLatLng_(v[r][c['位置']]);
      if (name && ll && /^[○〇◯]$/.test(String(v[r][c['対象']]).trim())) out.push({ name: name, ll: ll, yomi: opt(v[r], 'よみ'), town: opt(v[r], '町名') });
    }
  }
  return out;
}

/** 「35.68, 139.76」の形を [緯度, 経度] に。読めない・地域（Local.gs の bounds）から外れているときは null。 */
function parkLatLng_(s) {
  var t = String(s).replace(/[０-９．]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); });
  var m = t.match(/^\s*[(（]?\s*(\d+\.\d+)\s*[,、，]\s*(\d+\.\d+)\s*[)）]?\s*$/);
  if (!m) return null;
  var lat = Number(m[1]), lng = Number(m[2]);
  var b = LOCAL.bounds;
  return (lat > b.lat[0] && lat < b.lat[1] && lng > b.lng[0] && lng < b.lng[1]) ? [lat, lng] : null;
}

/** 「担当グループ」タブの値から { names: グループ名の一覧, assign: { 区域: グループ } }。 */
function groupTable_(v) {
  var c = headIndex_(v[0]);
  var out = { names: [], assign: {} };
  var known = {};
  if (c['グループ名'] !== undefined) {
    for (var r = 1; r < v.length; r++) {
      var n = String(v[r][c['グループ名']]).trim();
      if (n && !known[n]) { known[n] = true; out.names.push(n); }
    }
  }
  if (c['区域'] !== undefined && c['グループ'] !== undefined) {
    for (var q = 1; q < v.length; q++) {
      var f = norm_(v[q][c['区域']]), g = String(v[q][c['グループ']]).trim();
      if (f && g && known[g]) out.assign[f] = g;   // 一覧にない名前（書き間違い・古い名前）は使わない
    }
  }
  return out;
}

/** 「大規模」タブの値から、対象（○）の建物の一覧。 */
function buildingItems_(v) {
  var c = headIndex_(v[0]);
  var items = [];
  var get = function (row, k) { return c[k] === undefined ? '' : String(row[c[k]]).trim(); };
  for (var r = 1; r < v.length; r++) {
    var row = v[r], id = get(row, 'スプレッドシートID');
    if (get(row, '対象') !== '○' || !id) continue;
    var town = norm_(get(row, '町名')), chome = norm_(get(row, '丁目'));
    var name = get(row, '建物名');
    var m = name.match(/^(.*?)\s*([（(].*)$/);          // 「みほんハイツ(管理人いるとき訪問不可)」→ 名前と注意書き
    var lat = Number(get(row, '緯度')), lng = Number(get(row, '経度'));
    var banchi = get(row, '番地'), go = get(row, '号');
    items.push({ id: id, kind: 'd', no: get(row, 'No.'), town: town,
      cho: town + (chome ? chome + '丁目' : ''),
      label: (m ? m[1] : name).trim() || name, caution: m ? m[2].trim() : '',
      stop: name.indexOf('訪問停止') >= 0,
      maint: get(row, MAINT_COL) !== '' || undefined,   // メンテ中（2026-12-20 23:10）
      lock: (get(row, D_LOCK_COL) !== '' && !D_LOCK_NO.test(get(row, D_LOCK_COL))) || undefined,
      addr: town + (chome ? chome + '丁目' : '') + [banchi, go].filter(Boolean).join('-'),
      center: (lat && lng) ? [lat, lng] : null });
  }
  return items;
}

// 入口がオートロックの建物（2026-12-21 20:10）：目次の「大規模」タブのこの列に「○」などを書くと、画面に小さく「オートロック」と出る。
// 列がない・空欄・「なし」「×」などのときは、何も出さない
var D_LOCK_COL = 'オートロック';
var D_LOCK_NO = /^(なし|無し|無|ない|×|✕|x|-|ー|－|false)$/i;

// ===== 進み具合の数え方 =====
/** 1行分を進み具合に足す（k = 1）か引く（k = -1）。s は nbNorm_ した訪問状況（空欄は ''）。 */
function progressTally_(p, s, k) {
  p.total += k;
  if (s !== '' && s !== NB_UNVISITED) p.done += k;
  if (s !== NB_VACANT) p.base += k;   // 網羅率の分母：「空き」を除いた部屋
  if (s === NB_MET) p.met += k;
}

/** とっておいた進み具合を、変わった1行の分だけ直して返す。使えない形・計算が合わないときは null。 */
function progressMoved_(p, oldS, newS) {
  if (p.error || p.done === undefined) return null;
  progressTally_(p, oldS, -1);
  progressTally_(p, newS, 1);
  return (p.done < 0 || p.met < 0 || p.base < 0 || p.done > p.total) ? null : p;
}

/** list シートの値から進み具合を数える（getProgress と getArea で同じ数え方にする）。 */
function countList_(v) {
  var head = v[0].map(function (h) { return String(h).replace(/\s/g, ''); });
  var cNo = head.indexOf('住宅番号'), cSt = head.indexOf('訪問状況'), cNote = head.indexOf('備考');
  var p = { done: 0, total: 0, fixed: 0, met: 0, base: 0 };
  for (var r = 1; r < v.length; r++) {
    if (cNo >= 0 && v[r][cNo] === '') continue;
    if (cNote >= 0 && String(v[r][cNote]).indexOf('拒') >= 0) { p.fixed++; continue; }   // 拒否確定の行は数えない
    progressTally_(p, nbNorm_(v[r][cSt]), 1);
  }
  return p;
}

/** 大規模の1つの階を、進み具合 p に足す。見出しがそろわない階は数えない。 */
function countFloor_(p, v) {
  if (v.length <= D_HEAD_ROW) return;
  var c = floorCols_(v[D_HEAD_ROW - 1]);
  if (!c) return;
  for (var r = D_HEAD_ROW; r < v.length; r++) {
    if (String(v[r][c['部屋']]).trim() === '') continue;
    progressTally_(p, nbNorm_(v[r][c['訪問状況']]), 1);
  }
}

// ----- エリア（番地）：1つのシートに2つ以上の番地が入っている区域への対応（2026-12-19） -----
// list シートの「エリア」列に番地が書いてある。シートの中に違うエリアが2つ以上あるときだけ、
// 建物を「エリア＋住宅番号」で区別する（同じ住宅番号が別の番地にあるため）。
// エリアが1つだけ・列がないシートは、今までどおり住宅番号だけで区別する（今ある位置タブをそのまま使う）。
var AREA_COL = 'エリア';

/** エリアの値の比べ方（全角数字・空白のゆれをそろえる）。 */
function areaNorm_(s) { return norm_(String(s || '').trim()); }

/** 画面に出すエリアの名前。数字だけなら「番地」を付ける（例：10 → 10番地）。 */
function areaLabel_(s) {
  var a = String(s || '').trim();
  if (!a) return 'エリア未記入';
  return /^\d+$/.test(areaNorm_(a)) ? areaNorm_(a) + '番地' : a;
}

/**
 * 建物の手がかり。multi（エリアが2つ以上）のときは「エリア|住宅番号」、そうでなければ住宅番号。
 * エリアが空の行は、multi でも住宅番号だけ（位置タブの、エリアが空の行と対応させるため）。
 */
function bKey_(no, area, multi) {
  no = String(no).trim();
  var a = multi ? areaNorm_(area) : '';
  return a ? a + '|' + no : no;
}

/** list シートの値（v）に、違うエリアが2つ以上あるか。 */
function isMultiArea_(v, col) {
  var c = col[AREA_COL];
  if (c === undefined) return false;
  var seen = {}, n = 0;
  for (var r = 1; r < v.length; r++) {
    if (String(v[r][col['住宅番号']]).trim() === '') continue;
    var a = areaNorm_(v[r][c]);
    if (!seen.hasOwnProperty(a)) { seen[a] = true; n++; if (n > 1) return true; }
  }
  return false;
}

/** 位置タブの1行の手がかり。エリアが書いてある行は「エリア|住宅番号」、空の行は住宅番号。 */
function posRowKey_(no, area) {
  no = String(no).trim();
  var a = areaNorm_(area);
  return a ? a + '|' + no : no;
}

// ===== グループ区域のシート =====
/** 見出しの行から列（0始まり）。必要な見出しがそろわなければ止める。 */
function columnsFull_(headRow) {
  var col = headIndex_(headRow);
  ['住宅番号', '建物名', 'タイプ', '部屋番号', '備考', '訪問状況', '訪問日', '時間帯'].forEach(function (k) {
    if (col[k] === undefined) throw new Error('この区域のシートに「' + k + '」の列がありません');
  });
  return col;
}

/** list シートの値（v）と、位置（raw。positionMap_ の答え）から、画面に出す部屋と建物の位置。 */
function areaRows_(v, col, raw) {
  var multi = isMultiArea_(v, col);
  var rows = [], pos = {}, hint = {};
  for (var r = 1; r < v.length; r++) {
    var x = v[r];
    if (x[col['住宅番号']] === '') continue;
    var area = multi ? x[col[AREA_COL]] : '';
    var key = bKey_(x[col['住宅番号']], area, multi);
    rows.push({ row: r + 1, no: x[col['住宅番号']], key: key, area: multi ? areaLabel_(area) : '',
      building: x[col['建物名']], type: x[col['タイプ']],
      room: x[col['部屋番号']], note: x[col['備考']], status: nbNorm_(x[col['訪問状況']]) || NB_UNVISITED,   // 画面では全角にそろえる
      date: x[col['訪問日']], band: x[col['時間帯']] });
    if (raw[key]) pos[key] = raw[key];
    // エリアごとに置き直す前の、住宅番号だけの位置（どちらの番地のものか分からない）。地図の目安にだけ使い、コピーのリンクには使わない
    else if (multi && raw[String(x[col['住宅番号']]).trim()]) hint[key] = raw[String(x[col['住宅番号']]).trim()];
  }
  return { rows: rows, pos: pos, hint: hint, multi: multi };
}

/** 位置タブの値（v：そのままの値、d：表示の文字）から { 手がかり: [緯度, 経度] }。手がかりは posRowKey_ のとおり。 */
function positionMap_(v, d) {
  var out = {};
  var c = headIndex_(v[0]);
  if (c['住宅番号'] === undefined || c['緯度'] === undefined || c['経度'] === undefined) return out;
  for (var r = 1; r < v.length; r++) {
    var no = String(v[r][c['住宅番号']]).trim();
    var lat = Number(v[r][c['緯度']]), lng = Number(v[r][c['経度']]);
    if (!no || v[r][c['緯度']] === '' || v[r][c['経度']] === '') continue;
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    out[posRowKey_(no, c[AREA_COL] === undefined ? '' : d[r][c[AREA_COL]])] = [lat, lng];
  }
  return out;
}

/** シートのプルダウンにある選択肢（lists：行ごとの一覧）から、画面に出す選択肢。プルダウンが1つもなければ、すべて。 */
function listOptionsFrom_(lists) {
  if (!lists.length) return NB_OPTIONS;
  var seen = {};
  lists.forEach(function (list) { list.forEach(function (x) { seen[nbNorm_(x)] = true; }); });
  return NB_OPTIONS.filter(function (o) { return seen[o] || o === NB_UNVISITED; });
}

// ===== 大規模のシート =====
var D_FLOOR_TAB = /^(\d+)F$/;
var D_HEAD_ROW = 2;

/** 2行目の見出しから列（0始まり）。部屋・訪問状況・訪問日・時間帯のどれかがなければ null。 */
function floorCols_(headRow) {
  var c = {};
  headRow.forEach(function (h, i) { var k = String(h).replace(/\s/g, ''); if (k && c[k] === undefined) c[k] = i; });
  var need = ['部屋', '訪問状況', '訪問日', '時間帯'];
  for (var i = 0; i < need.length; i++) if (c[need[i]] === undefined) return null;
  return c;
}

function floorNo_(tab) { return Number(tab.match(D_FLOOR_TAB)[1]); }

/** empty：部屋の行がない階（何も出さない）。c が null：見出しがそろわない階（skipped に出す）。 */
function floorShape_(tab, v) {
  var empty = v.length <= D_HEAD_ROW;
  return { tab: tab, v: v, empty: empty, c: empty ? null : floorCols_(v[D_HEAD_ROW - 1]), lists: [] };
}

/** Sheets API の答えから、階のタブを階の順に。形は floorShape_ と同じ。 */
function floorsFromApi_(res, needLists) {
  return (res.sheets || []).filter(function (s) { return D_FLOOR_TAB.test(s.properties.title); })
    .sort(function (a, b) { return floorNo_(a.properties.title) - floorNo_(b.properties.title); })
    .map(function (s) {
      var cells = [], width = 0, last = 0;
      (s.data || []).forEach(function (g) {
        var r0 = g.startRow || 0, c0 = g.startColumn || 0;
        (g.rowData || []).forEach(function (row, i) {
          (row.values || []).forEach(function (x, j) {
            var r = r0 + i, c = c0 + j;
            (cells[r] = cells[r] || [])[c] = x;
            if (x.formattedValue !== undefined && x.formattedValue !== '') {
              if (r + 1 > last) last = r + 1;
              if (c + 1 > width) width = c + 1;
            }
          });
        });
      });
      var v = [];   // 中身のある最後の行・列まで（getDataRange と同じ範囲にそろえる）
      for (var r = 0; r < last; r++) {
        var line = [];
        for (var c = 0; c < width; c++) {
          var x = cells[r] && cells[r][c];
          line.push(x && x.formattedValue !== undefined ? String(x.formattedValue) : '');
        }
        v.push(line);
      }
      var f = floorShape_(s.properties.title, v);
      if (needLists && f.c) {
        for (var k = D_HEAD_ROW; k < last; k++) {
          var y = cells[k] && cells[k][f.c['訪問状況']];
          var cond = y && y.dataValidation && y.dataValidation.condition;
          if (cond && cond.type === 'ONE_OF_LIST') {
            f.lists.push((cond.values || []).map(function (o) { return o.userEnteredValue; }));
          }
        }
      }
      return f;
    });
}

/**
 * 階のタブ（floorShape_ の形）を、1棟の部屋の一覧に。rows は階の順・行の順。
 * skipped：見出しがそろわず読まなかった階、prog：進み具合、floors：読んだ階の数
 */
function buildingRows_(list) {
  var rows = [], skipped = [], floors = 0;
  var prog = { done: 0, total: 0, fixed: 0, met: 0, base: 0 };
  list.forEach(function (f) {
    if (f.empty) return;
    if (!f.c) { skipped.push(f.tab); return; }
    floors++;
    for (var r = D_HEAD_ROW; r < f.v.length; r++) {
      var x = f.v[r], room = String(x[f.c['部屋']]).trim();
      if (!room) continue;
      var raw = nbNorm_(x[f.c['訪問状況']]);
      progressTally_(prog, raw, 1);
      rows.push({ tab: f.tab, row: r + 1, room: room,
        status: raw || NB_UNVISITED,
        date: x[f.c['訪問日']], band: x[f.c['時間帯']] });
    }
  });
  return { rows: rows, skipped: skipped, prog: prog, floors: floors };
}

/** 建物のプルダウンにある選択肢（アプリの並び順。シートにだけある選択肢は後ろに足す）。 */
function buildingOptionsFrom_(list) {
  var seen = {}, extra = [];
  list.forEach(function (f) {
    if (f.empty || !f.c) return;
    f.lists.forEach(function (items) {
      items.forEach(function (o) {
        var k = nbNorm_(o); if (!k || seen[k]) return;
        seen[k] = true; if (NB_OPTIONS.indexOf(k) < 0) extra.push(k);
      });
    });
  });
  return Object.keys(seen).length
    ? NB_OPTIONS.filter(function (o) { return seen[o] || o === NB_UNVISITED; }).concat(extra)
    : NB_OPTIONS.filter(function (o) { return o !== '拒否'; });   // プルダウンがないときは標準（大規模に「拒否」はない）
}

// ===== 保存の前の確かめと、保存した値 =====
/** プルダウンの選択肢（items）の中から、status と同じもの（半角・全角は区別しない）の書き方。なければ status のまま。 */
function spellingIn_(items, status) {
  var hit = items.filter(function (x) { return nbNorm_(x) === status; })[0];
  return hit === undefined ? status : hit;
}

/** グループ区域：画面に出ていた行（key）と、今のシートの行（cur）が同じか。拒否が確定した行は変えられない。だめなら止める。 */
function checkListRow_(cur, c, key) {
  if (!key || cur[c['住宅番号']] !== String(key.no) || cur[c['建物名']] !== String(key.building) ||
      cur[c['部屋番号']] !== String(key.room)) throw new Error(CHANGED_MESSAGE);
  if (String(cur[c['備考']]).indexOf('拒') >= 0) throw new Error('拒否が確定した行は、アプリからは変更できません（担当者に連絡してください）');
}

/** 大規模：画面に出ていた部屋（key）と、今のシートの行（cur）が同じか。違えば止める。 */
function checkRoomRow_(cur, c, key) {
  if (!key || String(cur[c['部屋']]).trim() !== String(key.room)) throw new Error(CHANGED_MESSAGE);
}

/** 大規模：選んでよい値か。標準の選択肢か、その行のプルダウン（items）にあるもの。違えば止める。 */
function checkFloorStatus_(status, items) {
  var allowed = NB_OPTIONS.indexOf(status) >= 0 || items.some(function (x) { return nbNorm_(x) === status; });
  if (!allowed) throw new Error('不正な訪問状況です');
}

/** 時間帯の列に書く値。hour は記録した時刻の時（0〜23）。「未」に戻したときは「未」。 */
function visitBand_(status, hour) {
  return status === NB_UNVISITED ? NB_UNVISITED : nbTimeBand_(Number(hour));
}

/** 画面に返す訪問日・時間帯（シートの表示 NB_DATE_FORMAT「26/10/02 金」と同じ形）。weekday：1=月 … 7=日 */
function visitShown_(status, ymd, weekday, hour) {
  if (status === NB_UNVISITED) return { date: '', band: NB_UNVISITED };
  return { date: ymd + ' ' + WEEKDAY_JA[Number(weekday) % 7], band: visitBand_(status, hour) };
}

/** 書き込みの失敗を、分かる言葉に。プルダウンにない値で断られたときだけ言い換える。 */
function saveError_(e, status) {
  if (/入力規則|validation/i.test(String(e && e.message))) {
    return new Error('この行のプルダウンに「' + status + '」がないため、保存できません。シートのプルダウンの設定を確認してください');
  }
  return e;
}
