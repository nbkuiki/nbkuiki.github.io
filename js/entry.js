// ===== 1段目 =====
function start() {
  EntryMap.prepare();   // 目次を待たずに、地図を同時に準備する（2026-12-23 10:45）。目印は目次が届いてから
  SERVER.index(function (res) {
    OPTIONS = res.options;
    TEAMS = res.teams || [];
    EntryMap.setParks(res.parks || []);   // 集合場所の公園（目次の「公園」タブ。2026-12-22 22:00）
    try { TEAM = localStorage.getItem(TEAM_KEY) || ''; } catch (e) {}
    if (TEAMS.indexOf(TEAM) < 0) TEAM = '';   // 名前が変わった・なくなったグループは選び直してもらう
    buildTeamSelect();
    [['g', res.items || []], ['d', res.dai || []]].forEach(function (x) {
      var b = {}; x[1].forEach(function (it) { (b[it.cho] = b[it.cho] || []).push(it); });
      DATA[x[0]] = { items: x[1], bycho: b };
    });
    $('kinds').hidden = !DATA.d.items.length;   // 大規模の目次がないときは、種類のタブを出さない
    var k = 'g'; try { k = localStorage.getItem('nbKind') || 'g'; } catch (e) {}
    setKind(k === 'd' && DATA.d.items.length ? 'd' : 'g', true);
    drawLast();
    NAV.init();
    afterStart(!!res.stale);
  }, fail($('groups')));
}

// 画面が出たあとに裏でする（2026-12-23 11:00）。失敗しても何も出さない（次に必要なときに読む）
//  - とっておいた「訪問 n／n」を全部まとめてもらう（町を選んだときに、すぐ出すため）
//  - 目次が古くなっていたら読み直してもらう（直した内容は、次に開いたときに出る）
function afterStart(stale) {
  SERVER.progressAll(function (all) {
    ['g', 'd'].forEach(function (k) { Object.keys((all && all[k]) || {}).forEach(function (id) { if (!PROG[id]) PROG[id] = all[k][id]; }); });
  });
  if (stale) SERVER.refreshIndex();
}

// ----- 区域の種類（グループ区域／大規模）の切り替え -----
function setKind(k, first) {
  var changed = !first && KIND !== k;
  KIND = k; BYCHO = bychoFor(k); ST.picked = '';
  $('kinds').classList.toggle('right', k === 'd');
  [['g', 'kG'], ['d', 'kD']].forEach(function (x) {
    var on = x[0] === k; $(x[1]).classList.toggle('on', on); $(x[1]).setAttribute('aria-selected', on ? 'true' : 'false');
  });
  try { localStorage.setItem('nbKind', k); } catch (e) {}
  EntryMap.setItems(DATA[k].items, k, teamOn() ? inTeam : null); drawGroups(); showTopPanel(false); updateTeamUI(); drawLast();
  if (changed && MOTION.tabs) playOnce($('pTop'), k === 'd' ? 'in-r' : 'in-l');
}
// ----- グループ（班）の選択：一覧は担当区域だけに絞り込み、地図は担当以外を灰色・半透明に。グループ区域だけ（大規模には出さない） -----
function teamOn() { return KIND === 'g' && !!TEAM; }
function inTeam(it) { return it.team === TEAM; }
function bychoFor(k) {
  if (k !== 'g' || !TEAM) return DATA[k].bycho;
  var b = {};
  DATA.g.items.forEach(function (it) { if (inTeam(it)) (b[it.cho] = b[it.cho] || []).push(it); });
  return b;
}
function buildTeamSelect() {
  var s = $('gsel'); s.innerHTML = '';
  var o = el('option', '', 'グループを選ぶ'); o.value = ''; s.appendChild(o);
  TEAMS.forEach(function (n) { var x = el('option', '', n); x.value = n; s.appendChild(x); });
  s.value = TEAM;
}
function updateTeamUI() {
  $('gpick').hidden = !TEAMS.length || KIND !== 'g';
  EntryMap.parkRoom();
  $('gpick').classList.toggle('on', teamOn());
  $('gsel').value = TEAM;
  $('gbar').hidden = !teamOn();
  $('gbarName').textContent = TEAM;
}
function setTeam(t) {
  TEAM = t || '';
  try { localStorage.setItem(TEAM_KEY, TEAM); } catch (e) {}
  setKind(KIND);        // 一覧・地図を描き直し、町の一覧に戻る（地図は担当の範囲へ）
  NAV.replaceTop();
}
$('gsel').addEventListener('change', function () { setTeam(this.value); });
$('gall').addEventListener('click', function () { setTeam(''); });

$('kG').addEventListener('click', function () { if (KIND !== 'g') { setKind('g'); NAV.replaceTop(); } });
$('kD').addEventListener('click', function () { if (KIND !== 'd') { setKind('d'); NAV.replaceTop(); } });

function readLast(k) {
  var last = null;
  try { last = JSON.parse(localStorage.getItem(LAST_KEY + ':' + k) || 'null'); } catch (e) {}
  if (!last) {   // 前の版で覚えたもの
    try { var old = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); if (old && (old.kind === 'd' ? 'd' : 'g') === k) last = old; } catch (e) {}
  }
  return last;
}
// 前回の続き：いま選んでいる種類（グループ区域／大規模）の前回を、地図の左上に出す
function drawLast() {
  var lk = KIND, last = readLast(lk);
  var it = last && (DATA[lk].bycho[last.cho] || []).filter(function (x) { return x.id === last.id; })[0];
  $('last').hidden = !it;
  if (it) {
    var t = lk === 'd' ? it.label : it.cho + ' ' + it.label;
    $('lastText').textContent = t;
    $('last').setAttribute('aria-label', '前回の続き：' + t + 'を開く');
    $('last').onclick = function () { openSheet(it, 'top'); };
  }
}

