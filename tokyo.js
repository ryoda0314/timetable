// 東京の電車。出発駅と到着駅を選ぶと、いちばん早く着く乗り方を探して、家や学校を出るまでをカウントダウンする。
// 時刻表は tokyo-data.js（tools/update_tokyo.py が作る）、共通の処理は rail.js
const ROUTE_KEY = "timetable.tokyo.route"; // 最後に選んだ出発駅と到着駅
const WALK_KEY = "timetable.tokyo.walk";   // 出発駅ごとの、駅まで歩く時間
const XFER_KEY = "timetable.tokyo.xfer";   // 駅ごとの、乗り換えにかける時間
const DEFAULT_WALK = 5;
const MAX_WALK = 60;
const MAX_XFER = 15;
const LIST_SIZE = 5;

// tokyo-data.js の駅番号と同じ並び
const STATIONS = [
  { ja: "大岡山", ko: "오오카야마" },
  { ja: "目黒", ko: "메구로" },
  { ja: "恵比寿", ko: "에비스" },
  { ja: "渋谷", ko: "시부야" },
  { ja: "自由が丘", ko: "지유가오카" },
  { ja: "赤羽", ko: "아카바네" },
  { ja: "大宮", ko: "오미야" },
  { ja: "新宿", ko: "신주쿠" },
  { ja: "池袋", ko: "이케부쿠로" },
];
const PICKABLE = [0, 1, 2, 3, 5, 6]; // 南から北の順。自由が丘・新宿・池袋は乗り換えにだけ使う
// 駅を選ぶ一覧で、駅名の下に出す線
const STATION_LINES = {
  0: ["meguro", "oimachi"],
  1: ["meguro", "yamanote"],
  2: ["yamanote", "saikyo", "shonan"],
  3: ["yamanote", "saikyo", "shonan", "toyoko"],
  5: ["saikyo", "shonan", "utl"],
  6: ["saikyo", "shonan", "utl"],
};
const DEFAULT_ROUTE = { from: 0, to: 3 };

// 乗り換えにかける時間の目安（分）。画面で変えられる駅だけ並べる
const XFER_DEFAULT = { 1: 5, 2: 4, 3: 4, 4: 3, 5: 3, 7: 6, 8: 4 };
const XFER_OTHER = 3; // それ以外の駅
const MAX_WAIT = 60;  // 乗り換えの駅でこれより長く待つ乗り方は使わない（夜中に駅で始発を待つような乗り方を外す）
// 渋谷の東横線ホームは地下深くにあるので、JR との乗り換えにはこれだけ足す
const XFER_EXTRA = { 3: { toyoko: 5 } };

// short は候補の一覧で使う短い名前
const LINES = {
  meguro: { ja: "目黒線", ko: "메구로선", color: "#009cd2" },
  oimachi: { ja: "大井町線", ko: "오이마치선", color: "#f18c43" },
  toyoko: { ja: "東横線", ko: "도요코선", color: "#da0442" },
  yamanote: { ja: "山手線", ko: "야마노테선", color: "#80c241" },
  saikyo: { ja: "埼京線", ko: "사이쿄선", color: "#00ac9a" },
  shonan: { ja: "湘南新宿ライン", ko: "쇼난신주쿠 라인", color: "#e21f26", short: { ja: "湘南新宿", ko: "쇼난신주쿠" } },
  utl: { ja: "上野東京ライン", ko: "우에노도쿄 라인", color: "#f68b1e", short: { ja: "上野東京", ko: "우에노도쿄" } },
};
const TYPE_CLASS = {
  各停: "local", 普通: "local", 急行: "exp", 快速: "exp",
  特急: "ltd", 通勤特急: "ltd", Fライナー: "ltd", 通勤快速: "ltd", 特別快速: "ltd",
};
const TYPE_KO = {
  各停: "각역정차", 普通: "보통", 急行: "급행", 快速: "쾌속",
  特急: "특급", 通勤特急: "통근특급", Fライナー: "F라이너", 通勤快速: "통근쾌속", 特別快速: "특별쾌속",
};
// 行先。山手線は行先の代わりに外回り・内回り
const LOOP = { 外回り: "외선순환", 内回り: "내선순환" };
const DEST_KO = {
  大岡山: "오오카야마", 目黒: "메구로", 恵比寿: "에비스", 渋谷: "시부야", 自由が丘: "지유가오카", 赤羽: "아카바네", 大宮: "오미야",
  池袋: "이케부쿠로", 川越: "가와고에", 新宿: "신주쿠", 新木場: "신키바", 海老名: "에비나", 武蔵浦和: "무사시우라와",
  大崎: "오사키", 平塚: "히라쓰카", 大船: "오후나", 高崎: "다카사키", 小金井: "고가네이", 小田原: "오다와라",
  籠原: "가고하라", 国府津: "고즈", 逗子: "즈시", 宇都宮: "우쓰노미야", 古河: "고가", 前橋: "마에바시",
  熱海: "아타미", 上野: "우에노", 品川: "시나가와", 伊東: "이토", 沼津: "누마즈", 東京: "도쿄", 新前橋: "신마에바시",
  浦和美園: "우라와미소노", 赤羽岩淵: "아카바네이와부치", 高島平: "다카시마다이라", 西高島平: "니시다카시마다이라",
  鳩ヶ谷: "하토가야", 王子神谷: "오지카미야", 白金高輪: "시로카네타카나와", 日吉: "히요시", 元住吉: "모토스미요시",
  武蔵小杉: "무사시코스기", 奥沢: "오쿠사와", 田園調布: "덴엔초후", 湘南台: "쇼난다이", 新横浜: "신요코하마",
  羽沢横浜国大: "하자와요코하마코쿠다이", 大井町: "오이마치", 溝の口: "미조노쿠치", 長津田: "나가쓰타",
  二子玉川: "후타코타마가와", 中央林間: "주오린칸", 鷺沼: "사기누마",
  "元町・中華街": "모토마치·주카가이", 横浜: "요코하마", 菊名: "기쿠나", 和光市: "와코시", 森林公園: "신린코엔",
  小川町: "오가와마치", 川越市: "가와고에시", 所沢: "도코로자와", 飯能: "한노", 小手指: "고테사시", 清瀬: "기요세",
  保谷: "호야", 石神井公園: "샤쿠지이코엔", 志木: "시키", 新宿三丁目: "신주쿠산초메", 湘南新宿: "쇼난신주쿠",
  西谷: "니시야", 大和: "야마토", 駒込: "고마고메", 東川口: "히가시카와구치",
};

const TEXT = {
  ja: {
    title: "電車",
    back: "時間割",
    cities: { osaka: "大阪", tokyo: "東京" },
    from: "出発",
    to: "到着",
    swap: "出発と到着を入れ替える",
    pick: { from: "出発駅を選ぶ", to: "到着駅を選ぶ" },
    close: "閉じる",
    weekday: "平日ダイヤ",
    holiday: "土休日ダイヤ",
    leave: "出発まで",
    depart: "発車まで",
    leaveBy: (t) => `${t}に出れば間に合う`,
    dep: (t) => `${t}発`,
    arr: (t, s) => `${t} ${s}着`,
    arrShort: (t) => `${t}着`,
    bound: (d) => `${d}行き`,
    ride: (n, x) => (x ? `${n}分・乗り換え${x}回` : `${n}分・乗り換えなし`),
    xfer: (s, n) => `${s}で乗り換え（${n}分）`,
    walkTo: (s) => `${s}駅まで`,
    walk: (n) => (n ? `徒歩${n}分` : "駅にいる"),
    less: "1分減らす",
    more: "1分増やす",
    list: "このあとの候補",
    best: "一番早い",
    last: "終電",
    first: "始発",
    over: "今日の電車は終わりました",
    none: "この区間の電車が見つかりません",
    left: (h, m) => (h ? `あと${h}時間${m}分` : m ? `あと${m}分` : "すぐ"),
    xferTitle: "乗り換えにかける時間",
    xferNote: "ホームの移動と待ちの余裕をふくめた時間です。この時間より短い乗り換えは使いません。",
    min: (n) => `${n}分`,
    note: "時刻表どおりの時刻です。遅れは反映されません。",
    railinfo: "運行状況: ",
    tokyu: "東急",
    jr: "JR東日本",
    source: (y, m, d) => `東急電鉄・JR東日本の時刻表より（${y}年${m}月${d}日 時点）`,
    other: "한국어",
  },
  ko: {
    title: "전철",
    back: "시간표",
    cities: { osaka: "오사카", tokyo: "도쿄" },
    from: "출발",
    to: "도착",
    swap: "출발과 도착 바꾸기",
    pick: { from: "출발역 선택", to: "도착역 선택" },
    close: "닫기",
    weekday: "평일 시간표",
    holiday: "주말·공휴일 시간표",
    leave: "출발까지",
    depart: "발차까지",
    leaveBy: (t) => `${t}까지 나서면 탈 수 있어요`,
    dep: (t) => `${t} 발`,
    arr: (t, s) => `${t} ${s} 도착`,
    arrShort: (t) => `${t} 도착`,
    bound: (d) => `${d}행`,
    ride: (n, x) => (x ? `${n}분 · 환승 ${x}회` : `${n}분 · 환승 없음`),
    xfer: (s, n) => `${s}에서 환승 (${n}분)`,
    walkTo: (s) => `${s}역까지`,
    walk: (n) => (n ? `도보 ${n}분` : "역에 있음"),
    less: "1분 줄이기",
    more: "1분 늘리기",
    list: "다음 후보",
    best: "가장 빠름",
    last: "막차",
    first: "첫차",
    over: "오늘 전철은 끝났어요",
    none: "이 구간의 전철을 찾지 못했어요",
    left: (h, m) => (h ? `${h}시간 ${m}분 후` : m ? `${m}분 후` : "곧"),
    xferTitle: "환승에 걸리는 시간",
    xferNote: "승강장 이동과 여유 시간을 포함한 시간이에요. 이보다 짧은 환승은 쓰지 않아요.",
    min: (n) => `${n}분`,
    note: "시간표 기준 시각이에요. 지연은 반영되지 않아요.",
    railinfo: "운행 정보: ",
    tokyu: "도큐",
    jr: "JR 동일본",
    source: (y, m, d) => `도큐전철·JR 동일본 시간표 기준 (${y}.${m}.${d})`,
    other: "日本語",
  },
};

let lang = loadLang(TEXT);
const T = () => TEXT[lang];
const stName = (i) => STATIONS[i][lang];
const lineName = (id) => LINES[id][lang];
const lineShort = (id) => (LINES[id].short || LINES[id])[lang];
const typeName = (t) => (lang === "ko" && TYPE_KO[t]) || t;
function boundText(dest) {
  if (dest in LOOP) return lang === "ko" ? LOOP[dest] : dest;
  return dest ? T().bound((lang === "ko" && DEST_KO[dest]) || dest) : "";
}
// 0時からの分 → "12:05"。24時を過ぎたものは0時台にもどす
function clock(min) {
  const m = ((min % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${pad(m % 60)}`;
}

// ---- 覚えておく設定 ----
function loadJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v && typeof v === "object" ? v : fallback;
  } catch (e) {
    return fallback;
  }
}
function saveJSON(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {}
}

// 確認用: URL の #1-6 で出発駅と到着駅の番号を選べる（覚えている区間より優先）
let route = (() => {
  const m = location.hash.match(/^#(\d)-(\d)$/);
  const r = m ? { from: Number(m[1]), to: Number(m[2]) } : loadJSON(ROUTE_KEY, {});
  const ok = (i) => PICKABLE.includes(i);
  return ok(r.from) && ok(r.to) && r.from !== r.to ? { from: r.from, to: r.to } : { ...DEFAULT_ROUTE };
})();
const walkBy = loadJSON(WALK_KEY, {});
const xferBy = loadJSON(XFER_KEY, {});
const walkOf = (st) => (Number.isInteger(walkBy[st]) ? walkBy[st] : DEFAULT_WALK);
function xferBase(st) {
  if (Number.isInteger(xferBy[st])) return xferBy[st];
  return st in XFER_DEFAULT ? XFER_DEFAULT[st] : XFER_OTHER;
}

// ---- 時刻表を探索しやすい形にする ----
// 同じ線・同じ停車駅の列車をまとめた形から、列車ごとの { line, type, dest, stops, times } に戻す
const decoded = {};
function tripsOf(kind) {
  if (decoded[kind]) return decoded[kind];
  const out = [];
  for (const [line, stops, rows] of TOKYO_TRAINS[kind]) {
    const n = stops.length;
    for (const r of rows) {
      const times = [r[0]];
      for (let i = 1; i < n; i++) times.push(times[i - 1] + r[i]);
      out.push({ line, type: TOKYO_TRAINS.types[r[n]], dest: TOKYO_TRAINS.dests[r[n + 1]], stops, times });
    }
  }
  return (decoded[kind] = out);
}

// その日と次の日のダイヤから、駅と駅のあいだを1本ずつ「接続」にして発車順に並べる（Connection Scan Algorithm）。
// 時刻はすべて base（ダイヤ上のその日の0時）からの分
let network = null;
function networkFor(base) {
  if (network && network.key === base.getTime()) return network;
  const trips = [], conns = [];
  for (let k = 0; k < 2; k++) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + k);
    for (const t of tripsOf(dayKind(day))) {
      const id = trips.length;
      trips.push({ ...t, day: k });
      for (let i = 0; i + 1 < t.stops.length; i++) {
        conns.push({ trip: id, from: t.stops[i], to: t.stops[i + 1], dep: t.times[i] + k * 1440, arr: t.times[i + 1] + k * 1440 });
      }
    }
  }
  conns.sort((a, b) => a.dep - b.dep || a.arr - b.arr);
  network = { key: base.getTime(), trips, conns };
  return network;
}

// 乗り換えの時間。渋谷の東横線のように、同じ駅でもホームが離れている線どうしは足す
const groupOf = (st, line) => (XFER_EXTRA[st] && XFER_EXTRA[st][line] ? line : "");
const groupsAt = (st) => ["", ...Object.keys(XFER_EXTRA[st] || {})];
function xferTime(st, ga, gb) {
  const extra = XFER_EXTRA[st] || {};
  return xferBase(st) + (ga !== gb ? (extra[ga] || 0) + (extra[gb] || 0) : 0);
}

// start 分以降に origin を出て、dest にいちばん早く着く乗り方。着く時刻が同じなら乗り換えの少ないほう
function earliest(net, origin, dest, start) {
  const { trips, conns } = net;
  // "駅|ホームのまとまり" → 着いた乗り方の一覧 [{ t: 次の電車に乗れる時刻, leg: そこまでの最後の乗車 }]（t の順）。
  // 待つのは MAX_WAIT 分までなので、いちばん早く着いたものだけでは足りず、後から着いたものも持っておく
  const ready = new Map();
  const boarded = new Map(); // 列車 → { conn: 乗った接続, prev: その前の乗車 }
  let best = null;
  let lo = 0, hi = conns.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (conns[mid].dep < start) lo = mid + 1; else hi = mid;
  }
  for (let ci = lo; ci < conns.length; ci++) {
    const c = conns[ci];
    if (best && c.dep >= best.leg.alight.arr) break;
    const line = trips[c.trip].line;
    let b = boarded.get(c.trip);
    if (!b) {
      if (c.from === origin) {
        b = { conn: c, prev: null };
      } else {
        const arrived = ready.get(c.from + "|" + groupOf(c.from, line));
        if (!arrived) continue;
        // 発車順に見ているので、この電車にも待ちすぎになるものは、この先も使えない
        while (arrived.length && c.dep - arrived[0].t > MAX_WAIT) arrived.shift();
        let pick = null;
        for (const r of arrived) {
          if (r.t > c.dep) break;
          if (!pick || r.leg.n < pick.leg.n) pick = r;
        }
        if (!pick) continue;
        b = { conn: c, prev: pick.leg };
      }
      boarded.set(c.trip, b);
    }
    if (c.to === origin) continue;
    const leg = { trip: c.trip, board: b.conn, alight: c, prev: b.prev, n: (b.prev ? b.prev.n : 0) + 1 };
    if (c.to === dest) {
      if (!best || c.arr < best.leg.alight.arr || (c.arr === best.leg.alight.arr && leg.n < best.leg.n)) best = { leg };
      continue;
    }
    const ga = groupOf(c.to, line);
    for (const g of groupsAt(c.to)) {
      const t = c.arr + xferTime(c.to, ga, g);
      const key = c.to + "|" + g;
      let arrived = ready.get(key);
      if (!arrived) ready.set(key, (arrived = []));
      let i = arrived.length;
      while (i > 0 && arrived[i - 1].t > t) i--;
      if (i > 0 && arrived[i - 1].t === t) {
        if (leg.n < arrived[i - 1].leg.n) arrived[i - 1] = { t, leg };
      } else {
        arrived.splice(i, 0, { t, leg });
      }
    }
  }
  if (!best) return null;
  const legs = [];
  for (let l = best.leg; l; l = l.prev) {
    const t = trips[l.trip];
    legs.unshift({ line: t.line, type: t.type, dest: t.dest, day: t.day, from: l.board.from, to: l.alight.to, dep: l.board.dep, arr: l.alight.arr });
  }
  return { dep: legs[0].dep, arr: legs[legs.length - 1].arr, legs };
}

// 出る時刻をずらしながら探して、「これより遅く出ると着くのも遅くなる」乗り方を順に count 個集める。
// 着く時刻が同じなら、いちばん遅く出られるほうを残す
function options(net, origin, dest, start, count) {
  const out = [];
  let t = start;
  for (let guard = 0; guard < 60; guard++) {
    const j = earliest(net, origin, dest, t);
    if (!j) break;
    const last = out[out.length - 1];
    if (last && last.arr === j.arr) {
      out[out.length - 1] = j;
    } else {
      if (out.length === count) break;
      out.push(j);
    }
    t = j.dep + 1;
  }
  return out;
}

// 同じ分のうちは同じ答えなので、条件が変わったときだけ探し直す
let cache = { key: "", list: [], base: null };
function search(date) {
  const base = serviceDay(date);
  const walk = walkOf(route.from);
  const nowMin = Math.floor((date.getTime() - base.getTime()) / 60000);
  const key = [base.getTime(), nowMin, route.from, route.to, walk, JSON.stringify(xferBy)].join("/");
  if (cache.key !== key) {
    // 秒が残っている分は間に合わないかもしれないので、次の分から
    const start = nowMin + 1 + walk;
    cache = { key, base, list: options(networkFor(base), route.from, route.to, start, LIST_SIZE) };
  }
  return cache;
}

const atTime = (base, min) => new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, min).getTime();

function leftText(ms) {
  const min = Math.floor(ms / 60000);
  return T().left(Math.floor(min / 60), min % 60);
}

// ---- 描画 ----
function typeTag(type) {
  return `<span class="type ${TYPE_CLASS[type] || "local"}">${esc(typeName(type))}</span>`;
}

function renderStatic() {
  document.documentElement.lang = lang;
  document.title = T().title;
  document.getElementById("title").textContent = T().title;
  document.getElementById("back").textContent = T().back;
  for (const a of document.querySelectorAll("#city a")) a.textContent = T().cities[a.dataset.city];
  document.getElementById("list-title").textContent = T().list;
  document.getElementById("note").textContent = T().note;
  document.getElementById("railinfo-label").textContent = T().railinfo;
  document.getElementById("railinfo-tokyu").textContent = T().tokyu;
  document.getElementById("railinfo-jr").textContent = T().jr;
  document.getElementById("source").textContent = T().source(...TOKYO_TRAINS.fetched.split("-").map(Number));
  document.getElementById("lang").textContent = T().other;
}

// 細い線のアイコン（絵文字は使わない）
const icon = (d, size = 20) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const SWAP_ICON = icon("M8 4v15M4.5 15.5 8 19l3.5-3.5M16 20V5M12.5 8.5 16 5l3.5 3.5");
const CHEVRON_ICON = icon("m9.5 6 6 6-6 6", 16);
const CHECK_ICON = icon("m5 12.5 4.5 4.5L19 7.5");

// 出発駅と到着駅のカード。駅名を押すと一覧が下から出る
function renderPicker() {
  const end = (which) =>
    `<button type="button" class="end end-${which}" data-pick="${which}">`
    + `<span class="end-label">${esc(T()[which])}</span>`
    + `<span class="end-name">${esc(stName(route[which]))}</span>${CHEVRON_ICON}</button>`;
  document.getElementById("picker").innerHTML =
    `<span class="rail" aria-hidden="true"><i></i><b></b><i></i></span>`
    + end("from") + end("to")
    + `<button type="button" class="swap-btn" data-swap aria-label="${esc(T().swap)}" title="${esc(T().swap)}">${SWAP_ICON}</button>`;
}

let sheetFor = "from"; // 一覧で選んでいるのが出発駅か到着駅か

function renderSheet() {
  const which = sheetFor, other = which === "from" ? "to" : "from";
  document.getElementById("sheet").innerHTML =
    `<div class="sheet-head"><h2 id="sheet-title">${esc(T().pick[which])}</h2>`
    + `<button type="button" class="sheet-close" data-close>${esc(T().close)}</button></div>`
    + `<ol class="stations">` + PICKABLE.map((i) => {
      const current = route[which] === i;
      const lines = STATION_LINES[i].map((l) => `<span class="ln" style="--lc:${LINES[l].color}">${esc(lineShort(l))}</span>`).join("");
      // 反対側で選んでいる駅には印を付ける（選ぶと出発と到着が入れ替わる）
      const mark = current ? CHECK_ICON : route[other] === i ? `<span class="st-other">${esc(T()[other])}</span>` : "";
      return `<li><button type="button" class="st${current ? " current" : ""}" data-st="${i}" aria-pressed="${current}">`
        + `<span class="st-dot"></span><span class="st-text"><span class="st-name">${esc(stName(i))}</span>`
        + `<span class="st-lines">${lines}</span></span>${mark}</button></li>`;
    }).join("") + `</ol>`;
}

function openSheet(which) {
  sheetFor = which;
  renderSheet();
  document.getElementById("sheet").showModal();
}

function renderWalk() {
  const n = walkOf(route.from);
  document.getElementById("walk").innerHTML =
    `<span class="walk-to">${esc(T().walkTo(stName(route.from)))}</span>`
    + `<span class="stepper">`
    + `<button type="button" data-walk="-1" aria-label="${esc(T().less)}"${n <= 0 ? " disabled" : ""}>−</button>`
    + `<span class="walk-val">${esc(T().walk(n))}</span>`
    + `<button type="button" data-walk="1" aria-label="${esc(T().more)}"${n >= MAX_WALK ? " disabled" : ""}>+</button>`
    + `</span>`;
}

function renderXfer() {
  const rows = Object.keys(XFER_DEFAULT).map(Number).map((st) => {
    const n = xferBase(st);
    return `<li><span>${esc(stName(st))}</span><span class="stepper">`
      + `<button type="button" data-xfer="${st}" data-step="-1" aria-label="${esc(T().less)}"${n <= 0 ? " disabled" : ""}>−</button>`
      + `<span class="walk-val">${esc(T().min(n))}</span>`
      + `<button type="button" data-xfer="${st}" data-step="1" aria-label="${esc(T().more)}"${n >= MAX_XFER ? " disabled" : ""}>+</button>`
      + `</span></li>`;
  }).join("");
  document.getElementById("xfer").innerHTML =
    `<summary>${esc(T().xferTitle)}</summary><p>${esc(T().xferNote)}</p><ul>${rows}</ul>`;
}

// 乗る列車ごとのブロックと、そのあいだの乗り換え
function legsHTML(j) {
  return `<ol class="legs">` + j.legs.map((l, i) => {
    const xfer = i > 0 ? `<li class="xfer">${esc(T().xfer(stName(l.from), l.dep - j.legs[i - 1].arr))}</li>` : "";
    return xfer
      + `<li class="leg" style="--lc:${LINES[l.line].color}">`
      + `<div class="leg-times"><b>${clock(l.dep)}</b> ${esc(stName(l.from))}<span class="arrow">→</span><b>${clock(l.arr)}</b> ${esc(stName(l.to))}</div>`
      + `<div class="leg-ride"><span class="line">${esc(lineName(l.line))}</span>${typeTag(l.type)}<span class="dest">${esc(boundText(l.dest))}</span></div>`
      + `</li>`;
  }).join("") + `</ol>`;
}

function lineChips(j) {
  return j.legs.map((l) => `<span class="chip" style="--lc:${LINES[l.line].color}">${esc(lineShort(l.line))}</span>`).join("");
}

let openRow = -1; // 候補の一覧で開いている行
let shownSig = "";

// 中身が変わったときだけ全体を描き直し、毎秒は残り時間の数字だけ進める（押している途中のボタンを消さないため）
function renderTimes() {
  const date = now();
  const { list, base } = search(date);
  const walk = walkOf(route.from);
  const kind = dayKind(base);
  const sig = [lang, kind, walk, openRow, route.from, route.to,
    list.map((j) => j.legs.map((l) => `${l.line}${l.dep}-${l.arr}`).join(",")).join(";")].join("/");
  if (sig !== shownSig) {
    shownSig = sig;
    drawTimes(list, base, kind, walk);
  }
  if (!list.length) return;
  document.getElementById("count").textContent = countText(atTime(base, list[0].dep - walk) - date.getTime());
  document.querySelectorAll("#trains .left").forEach((el, i) => {
    el.textContent = leftText(atTime(base, list[i].dep - walk) - date.getTime());
  });
}

function drawTimes(list, base, kind, walk) {
  const hero = document.getElementById("hero");
  document.getElementById("list-title").hidden = !list.length;
  if (!list.length) {
    hero.innerHTML = `<p class="over">${esc(T().none)}</p>`;
    document.getElementById("trains").innerHTML = "";
    return;
  }

  const best = list[0];
  const leaveAt = atTime(base, best.dep - walk);
  const leaveBy = walk ? `<span class="leave-by">${esc(T().leaveBy(dateText(new Date(leaveAt))))}</span>` : "";
  hero.innerHTML =
    (best.legs[0].day > 0 ? `<p class="over">${esc(T().over)}</p>` : "")
    + `<div class="hero-head"><span>${walk ? T().leave : T().depart}</span>${leaveBy}</div>`
    + `<div class="count" id="count"></div>`
    + `<div class="target"><b class="t">${esc(T().dep(clock(best.dep)))}</b>`
    + `<span class="t"><span class="arrow">→</span>${esc(T().arr(clock(best.arr), stName(route.to)))}</span></div>`
    + `<div class="hero-sub">${esc(T().ride(best.arr - best.dep, best.legs.length - 1))} · ${esc(T()[kind])}</div>`
    + legsHTML(best);

  document.getElementById("trains").innerHTML = list.map((j, i) => {
    const open = i === openRow;
    const day = j.legs[0].day, next = list[i + 1], prev = list[i - 1];
    const tags = [];
    if (i === 0) tags.push(T().best);
    // 次の候補が次の日のダイヤなら、これがその日の最後。前の候補が前の日なら、これが次の日の最初
    if (day === 0 && next && next.legs[0].day > 0) tags.push(T().last);
    if (day > 0 && (!prev || prev.legs[0].day === 0)) tags.push(T().first);
    return `<li class="${i === 0 ? "best" : ""}">`
      + `<button type="button" class="opt" data-row="${i}" aria-expanded="${open}">`
      + `<span class="dep">${clock(j.dep)}</span>`
      + `<span class="mid"><span class="chips-line">${lineChips(j)}</span>`
      + `<span class="arr-line"><span class="arr">→ ${esc(T().arrShort(clock(j.arr)))}</span>`
      + tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")
      + `</span></span>`
      + `<span class="left"></span>`
      + `</button>`
      + (open ? legsHTML(j) : "")
      + `</li>`;
  }).join("");
}

function render() {
  renderStatic();
  renderPicker();
  renderWalk();
  renderXfer();
  renderTimes();
}

function setRoute(next) {
  route = next;
  openRow = -1;
  saveJSON(ROUTE_KEY, route);
  renderPicker();
  renderWalk();
  renderTimes();
}

document.getElementById("picker").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if ("swap" in btn.dataset) setRoute({ from: route.to, to: route.from });
  else openSheet(btn.dataset.pick);
});

const sheet = document.getElementById("sheet");
sheet.addEventListener("click", (e) => {
  // 一覧の外（暗いところ）を押したら閉じる
  if (e.target === sheet || e.target.closest("[data-close]")) {
    sheet.close();
    return;
  }
  const btn = e.target.closest("button[data-st]");
  if (!btn) return;
  const which = sheetFor, other = which === "from" ? "to" : "from";
  const st = Number(btn.dataset.st);
  // 反対側と同じ駅を選んだら入れ替える
  const next = { ...route, [which]: st };
  if (next[other] === st) next[other] = route[which];
  setRoute(next);
  sheet.close();
});

document.getElementById("walk").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-walk]");
  if (!btn) return;
  walkBy[route.from] = Math.min(MAX_WALK, Math.max(0, walkOf(route.from) + Number(btn.dataset.walk)));
  saveJSON(WALK_KEY, walkBy);
  renderWalk();
  renderTimes();
});

document.getElementById("xfer").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-xfer]");
  if (!btn) return;
  const st = Number(btn.dataset.xfer);
  xferBy[st] = Math.min(MAX_XFER, Math.max(0, xferBase(st) + Number(btn.dataset.step)));
  saveJSON(XFER_KEY, xferBy);
  renderXfer();
  renderTimes();
});

document.getElementById("trains").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-row]");
  if (!btn) return;
  const i = Number(btn.dataset.row);
  openRow = openRow === i ? -1 : i;
  renderTimes();
});

document.getElementById("lang").addEventListener("click", () => {
  lang = lang === "ja" ? "ko" : "ja";
  saveLang(lang);
  render();
});

saveCity("tokyo");
render();

// 見ている間だけ1秒ごとに数字を進める
setInterval(() => {
  if (document.visibilityState === "visible") renderTimes();
}, 1000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") renderTimes();
});
