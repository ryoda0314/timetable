// 石橋阪大前 <-> 大阪梅田 の次の電車までをカウントダウンする。時刻表は train-data.js
const LANG_KEY = "timetable.lang";
const WALK_KEY = "timetable.walk";
const DAY_START = 4 * 60;  // 午前4時より前は前の日のダイヤとして扱う
const SWITCH_AT = 22 * 60; // 22時から翌朝4時までは「石橋へ」、それ以外は「梅田へ」を最初に出す
const RESET_AFTER = 30 * 60 * 1000; // 手で向きを選んでも、これより長く閉じていたら時間帯の自動に戻す
const DEFAULT_WALK = 10;
const MAX_WALK = 60;
const LIST_SIZE = 6;

const STATION = {
  ishibashi: { ja: "石橋阪大前", ko: "이시바시 한다이마에" },
  umeda: { ja: "大阪梅田", ko: "오사카우메다" },
};
const ROUTE = {
  up: { from: "ishibashi", to: "umeda" },
  down: { from: "umeda", to: "ishibashi" },
};
const TYPE_CLASS = { 普通: "local", 準急: "semi", 急行: "exp", 通勤急行: "exp", 通勤特急: "ltd", 直通特急: "ltd" };
const TYPE_KO = { 普通: "보통", 準急: "준급", 急行: "급행", 通勤急行: "통근급행", 通勤特急: "통근특급", 直通特急: "직통특급" };
const DEST_KO = {
  大阪梅田: "오사카우메다", 宝塚: "다카라즈카", 雲雀丘花屋敷: "히바리가오카하나야시키",
  川西能勢口: "가와니시노세구치", 池田: "이케다", 日生中央: "닛세이추오", 豊中: "도요나카",
};

const TEXT = {
  ja: {
    title: "電車",
    back: "時間割",
    dirs: { up: "梅田へ", down: "石橋へ" },
    weekday: "平日ダイヤ",
    holiday: "土休日ダイヤ",
    leave: "出発まで",
    depart: "発車まで",
    leaveBy: (t) => `${t}に出れば間に合う`,
    dep: (t) => `${t}発`,
    arr: (t, s) => `${t} ${s}着`,
    arrShort: (t) => `${t}着`,
    bound: (d) => `${d}行き`,
    beats: (t, type) => `${t}発の${type}より先に着く`,
    walkTo: (s) => `${s}駅まで`,
    walk: (n) => (n ? `徒歩${n}分` : "駅にいる"),
    less: "1分減らす",
    more: "1分増やす",
    list: "このあとの電車",
    faster: "先に着く",
    last: "終電",
    first: "始発",
    over: "今日の電車は終わりました",
    left: (h, m) => (h ? `あと${h}時間${m}分` : m ? `あと${m}分` : "すぐ"),
    note: "時刻表どおりの時刻です。遅れは反映されません。",
    railinfo: "阪急の運行状況を見る",
    source: (y, m, d) => `阪急電鉄の時刻表より（${y}年${m}月${d}日 時点）`,
    other: "한국어",
  },
  ko: {
    title: "전철",
    back: "시간표",
    dirs: { up: "우메다행", down: "이시바시행" },
    weekday: "평일 시간표",
    holiday: "주말·공휴일 시간표",
    leave: "출발까지",
    depart: "발차까지",
    leaveBy: (t) => `${t}까지 나서면 탈 수 있어요`,
    dep: (t) => `${t} 발`,
    arr: (t, s) => `${t} ${s} 도착`,
    arrShort: (t) => `${t} 도착`,
    bound: (d) => `${d}행`,
    beats: (t, type) => `${t} 발 ${type}보다 먼저 도착`,
    walkTo: (s) => `${s}역까지`,
    walk: (n) => (n ? `도보 ${n}분` : "역에 있음"),
    less: "1분 줄이기",
    more: "1분 늘리기",
    list: "다음 전철",
    faster: "먼저 도착",
    last: "막차",
    first: "첫차",
    over: "오늘 전철은 끝났어요",
    left: (h, m) => (h ? `${h}시간 ${m}분 후` : m ? `${m}분 후` : "곧"),
    note: "시간표 기준 시각이에요. 지연은 반영되지 않아요.",
    railinfo: "한큐 운행 정보 보기",
    source: (y, m, d) => `한큐전철 시간표 기준 (${y}.${m}.${d})`,
    other: "日本語",
  },
};

// URL の ?lang=ko → 時間割で選んだ言語 → 端末の言語 の順で決める
function loadLang() {
  const q = new URLSearchParams(location.search).get("lang");
  if (q in TEXT) return q;
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved in TEXT) return saved;
  } catch (e) {}
  return (navigator.language || "").toLowerCase().startsWith("ko") ? "ko" : "ja";
}

let lang = loadLang();
const T = () => TEXT[lang];
const station = (id) => STATION[id][lang];
const typeName = (t) => (lang === "ko" && TYPE_KO[t]) || t;
const destName = (d) => (lang === "ko" && DEST_KO[d]) || d;

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// 確認用: URL に ?t=2026-12-08T23:50 を付けるとその時刻から時計が進む
const openedAt = Date.now();
const fixedStart = (() => {
  const t = new URLSearchParams(location.search).get("t");
  const d = t ? new Date(t) : null;
  return d && !isNaN(d) ? d.getTime() : null;
})();
function now() {
  return new Date(fixedStart === null ? Date.now() : fixedStart + (Date.now() - openedAt));
}

function toMin(hm) {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}
const pad = (n) => String(n).padStart(2, "0");
// データの "24:12" は画面では "0:12"
function clockText(hm) {
  const m = toMin(hm) % (24 * 60);
  return `${Math.floor(m / 60)}:${pad(m % 60)}`;
}
function dateText(d) {
  return `${d.getHours()}:${pad(d.getMinutes())}`;
}

// ---- 祝日（内閣府の決まりを計算で出す。春分・秋分は 2099 年まで使える近似式） ----
const holidayCache = new Map();
function holidaysOf(y) {
  if (holidayCache.has(y)) return holidayCache.get(y);
  const key = (m, d) => `${m}-${d}`;
  const nthMonday = (m, n) => 1 + ((8 - new Date(y, m - 1, 1).getDay()) % 7) + (n - 1) * 7;
  const t = y - 1980, leap = Math.floor(t / 4);
  const base = new Set([
    key(1, 1), key(2, 11), key(2, 23), key(4, 29), key(5, 3), key(5, 4), key(5, 5),
    key(8, 11), key(11, 3), key(11, 23),
    key(1, nthMonday(1, 2)), key(7, nthMonday(7, 3)), key(9, nthMonday(9, 3)), key(10, nthMonday(10, 2)),
    key(3, Math.floor(20.8431 + 0.242194 * t - leap)),
    key(9, Math.floor(23.2488 + 0.242194 * t - leap)),
  ]);
  const has = (set, d) => set.has(key(d.getMonth() + 1, d.getDate()));
  const all = new Set(base);
  for (let d = new Date(y, 0, 2); d.getFullYear() === y; d.setDate(d.getDate() + 1)) {
    const prev = new Date(y, d.getMonth(), d.getDate() - 1);
    const next = new Date(y, d.getMonth(), d.getDate() + 1);
    // 祝日にはさまれた日は休み（国民の休日）
    if (!has(base, d) && d.getDay() !== 0 && has(base, prev) && has(base, next)) all.add(key(d.getMonth() + 1, d.getDate()));
  }
  for (let d = new Date(y, 0, 1); d.getFullYear() === y; d.setDate(d.getDate() + 1)) {
    // 日曜の祝日のあと、最初の祝日でない日が振替休日
    if (d.getDay() === 0 && has(base, d)) {
      const s = new Date(d);
      do s.setDate(s.getDate() + 1); while (has(all, s));
      all.add(key(s.getMonth() + 1, s.getDate()));
    }
  }
  holidayCache.set(y, all);
  return all;
}

// 土日・祝日と年末年始（12/30〜1/3）は土休日ダイヤ
function dayKind(d) {
  const w = d.getDay(), m = d.getMonth() + 1, day = d.getDate();
  if (w === 0 || w === 6) return "holiday";
  if ((m === 12 && day >= 30) || (m === 1 && day <= 3)) return "holiday";
  return holidaysOf(d.getFullYear()).has(`${m}-${day}`) ? "holiday" : "weekday";
}

// ダイヤ上の「その日」の0時。午前4時より前なら前の日
function serviceDay(d) {
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (d.getHours() * 60 + d.getMinutes() < DAY_START) day.setDate(day.getDate() - 1);
  return day;
}

function autoDir(d) {
  const m = d.getHours() * 60 + d.getMinutes();
  return m >= SWITCH_AT || m < DAY_START ? "down" : "up";
}

// ---- 歩く時間（向きごとに覚えておく） ----
function loadWalk() {
  const walk = { up: DEFAULT_WALK, down: DEFAULT_WALK };
  try {
    const saved = JSON.parse(localStorage.getItem(WALK_KEY) || "{}");
    for (const k of Object.keys(walk)) if (Number.isInteger(saved[k])) walk[k] = saved[k];
  } catch (e) {}
  return walk;
}
function saveWalk() {
  try { localStorage.setItem(WALK_KEY, JSON.stringify(walk)); } catch (e) {}
}

// 今から出て間に合う電車を、今日と明日のダイヤから順に並べる
function upcoming(dir, date, walkMin) {
  const base = serviceDay(date);
  const out = [];
  for (let k = 0; k < 2; k++) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + k);
    const kind = dayKind(day);
    const list = TRAINS[dir][kind];
    list.forEach(([dep, arr, type, dest], i) => {
      const depAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, toMin(dep)).getTime();
      const leaveAt = depAt - walkMin * 60 * 1000;
      if (leaveAt <= date.getTime()) return;
      out.push({
        dep, arr, type, dest, kind, depAt, leaveAt,
        arrAt: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, toMin(arr)).getTime(),
        tomorrow: k > 0, first: i === 0, last: i === list.length - 1,
      });
    });
  }
  // 自分より先に出た電車を追い越して着くものに印を付ける
  let latest = -Infinity;
  for (const x of out) {
    x.faster = x.arrAt < latest;
    latest = Math.max(latest, x.arrAt);
  }
  return out;
}

// 一番早く着く電車。同じ時刻に着くなら、遅く出るほう（ゆっくりできる）
function bestOf(list) {
  let best = 0;
  list.forEach((x, i) => {
    const b = list[best];
    if (x.arrAt < b.arrAt || (x.arrAt === b.arrAt && x.depAt > b.depAt)) best = i;
  });
  return best;
}

function countText(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function leftText(ms) {
  const min = Math.floor(ms / 60000);
  return T().left(Math.floor(min / 60), min % 60);
}

function typeTag(type) {
  return `<span class="type ${TYPE_CLASS[type] || "local"}">${esc(typeName(type))}</span>`;
}

// ---- 描画 ----
let walk = loadWalk();
// 手で選んだ向き。確認用に URL の #up / #down でも選べる
let manualDir = location.hash.slice(1) in ROUTE ? location.hash.slice(1) : null;
let hiddenAt = 0;

function currentDir() {
  return manualDir || autoDir(now());
}

function renderStatic() {
  document.documentElement.lang = lang;
  document.title = T().title;
  document.getElementById("title").textContent = T().title;
  document.getElementById("back").textContent = T().back;
  document.getElementById("list-title").textContent = T().list;
  document.getElementById("note").textContent = T().note;
  document.getElementById("railinfo").textContent = T().railinfo;
  document.getElementById("source").textContent = T().source(...TRAINS.fetched.split("-").map(Number));
  document.getElementById("lang").textContent = T().other;
}

function renderDirs(dir) {
  document.getElementById("dirs").innerHTML = Object.keys(ROUTE).map((id) =>
    `<button role="tab" data-dir="${id}" aria-selected="${id === dir}">${esc(T().dirs[id])}</button>`
  ).join("");
}

function renderWalk(dir) {
  const n = walk[dir];
  document.getElementById("walk").innerHTML =
    `<span class="walk-to">${esc(T().walkTo(station(ROUTE[dir].from)))}</span>`
    + `<span class="stepper">`
    + `<button type="button" data-step="-1" aria-label="${esc(T().less)}"${n <= 0 ? " disabled" : ""}>−</button>`
    + `<span class="walk-val">${esc(T().walk(n))}</span>`
    + `<button type="button" data-step="1" aria-label="${esc(T().more)}"${n >= MAX_WALK ? " disabled" : ""}>+</button>`
    + `</span>`;
}

function renderTimes(dir) {
  const date = now();
  const list = upcoming(dir, date, walk[dir]);
  const to = station(ROUTE[dir].to);
  const hero = document.getElementById("hero");
  const route = document.getElementById("route");
  if (!list.length) {
    route.textContent = `${station(ROUTE[dir].from)} → ${to}`;
    hero.innerHTML = "";
    document.getElementById("trains").innerHTML = "";
    return;
  }

  const bi = bestOf(list);
  const best = list[bi];
  route.textContent = `${station(ROUTE[dir].from)} → ${to} · ${T()[best.kind]}`;

  const sub = [];
  if (dir === "down") sub.push(T().bound(destName(best.dest)));
  if (best.last) sub.push(T().last);
  if (best.tomorrow && best.first) sub.push(T().first);
  if (bi > 0) sub.push(T().beats(clockText(list[0].dep), typeName(list[0].type)));
  const leaveBy = walk[dir] ? `<span class="leave-by">${esc(T().leaveBy(dateText(new Date(best.leaveAt))))}</span>` : "";

  hero.innerHTML =
    (list[0].tomorrow ? `<p class="over">${esc(T().over)}</p>` : "")
    + `<div class="hero-head"><span>${walk[dir] ? T().leave : T().depart}</span>${leaveBy}</div>`
    + `<div class="count">${countText(best.leaveAt - date.getTime())}</div>`
    + `<div class="target">${typeTag(best.type)}<b class="t">${esc(T().dep(clockText(best.dep)))}</b>`
    + `<span class="t"><span class="arrow">→</span>${esc(T().arr(clockText(best.arr), to))}</span></div>`
    + (sub.length ? `<div class="hero-sub">${sub.map(esc).join(" · ")}</div>` : "");

  document.getElementById("trains").innerHTML = list.slice(0, LIST_SIZE).map((x, i) => {
    const tags = [];
    if (x.faster) tags.push(`<span class="tag">${esc(T().faster)}</span>`);
    if (x.last) tags.push(`<span class="tag">${esc(T().last)}</span>`);
    const dest = dir === "down" ? `<span class="dest">${esc(T().bound(destName(x.dest)))}</span>` : "";
    return `<li class="${i === bi ? "best" : ""}">`
      + `<span class="dep">${clockText(x.dep)}</span>`
      + typeTag(x.type)
      + `<span class="mid"><span class="arr">→ ${esc(T().arrShort(clockText(x.arr)))}</span>${dest}${tags.join("")}</span>`
      + `<span class="left">${esc(leftText(x.leaveAt - date.getTime()))}</span>`
      + `</li>`;
  }).join("");
}

function render() {
  const dir = currentDir();
  renderStatic();
  renderDirs(dir);
  renderWalk(dir);
  renderTimes(dir);
}

document.getElementById("dirs").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-dir]");
  if (!btn) return;
  manualDir = btn.dataset.dir;
  shownDir = manualDir;
  render();
});

document.getElementById("walk").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-step]");
  if (!btn) return;
  const dir = currentDir();
  walk[dir] = Math.min(MAX_WALK, Math.max(0, walk[dir] + Number(btn.dataset.step)));
  saveWalk();
  renderWalk(dir);
  renderTimes(dir);
});

document.getElementById("lang").addEventListener("click", () => {
  lang = lang === "ja" ? "ko" : "ja";
  try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
  // URL の ?lang= は外しておく（残っていると次に開いたとき選んだ言語より優先されるため）
  const params = new URLSearchParams(location.search);
  params.delete("lang");
  const q = params.toString();
  history.replaceState(null, "", (q ? "?" + q : location.pathname) + location.hash);
  render();
});

render();

// 見ている間だけ1秒ごとに数字を進める。時間帯で向きが変わったときは全体を描き直す
let shownDir = currentDir();
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  const dir = currentDir();
  if (dir !== shownDir) {
    shownDir = dir;
    render();
  } else {
    renderTimes(dir);
  }
}, 1000);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    hiddenAt = Date.now();
    return;
  }
  if (manualDir !== null && Date.now() - hiddenAt > RESET_AFTER) {
    manualDir = null;
    history.replaceState(null, "", location.pathname + location.search);
  }
  shownDir = currentDir();
  render();
});

// iOS Safari は viewport の指定を無視して拡大するので、ジェスチャー自体を止める
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
