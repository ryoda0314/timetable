// 石橋阪大前 <-> 大阪梅田 の次の電車までをカウントダウンする。時刻表は train-data.js、共通の処理は rail.js
const RIDE_KEY = "timetable.osaka.ride"; // 「これに乗る」で選んだ電車
const SWITCH_AT = 22 * 60; // 22時から翌朝4時までは「石橋へ」、それ以外は「梅田へ」を最初に出す
const RESET_AFTER = 30 * 60 * 1000; // 手で向きを選んでも、これより長く閉じていたら時間帯の自動に戻す
const LIST_SIZE = 6;
const SOON = 2 * 60 * 1000;     // 残りがこれ以下になったら数字を赤く点滅させる
const RIDE_KEEP = 60 * 1000;    // 選んだ電車は、発車してからこれだけたったら消す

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
    cities: { osaka: "大阪", tokyo: "東京" },
    dirs: { up: "梅田へ", down: "石橋へ" },
    weekday: "平日ダイヤ",
    holiday: "土休日ダイヤ",
    depart: "発車まで",
    dep: (t) => `${t}発`,
    arr: (t, s) => `${t} ${s}着`,
    arrShort: (t) => `${t}着`,
    bound: (d) => `${d}行き`,
    beats: (t, type) => `${t}発の${type}より先に着く`,
    list: "このあとの電車",
    faster: "先に着く",
    last: "終電",
    first: "始発",
    over: "今日の電車は終わりました",
    left: (h, m) => (h ? `あと${h}時間${m}分` : m ? `あと${m}分` : "すぐ"),
    rideBtn: "これに乗る",
    rideOpen: "乗る電車の画面を開く",
    rideShort: "乗る",
    rideLabel: "乗る電車",
    toTable: "時刻表",
    unride: "この電車をやめる",
    departing: "発車時刻です",
    tomorrow: "明日",
    note: "時刻表どおりの時刻です。遅れは反映されません。",
    railinfo: "阪急の運行状況を見る",
    source: (y, m, d) => `阪急電鉄の時刻表より（${y}年${m}月${d}日 時点）`,
    other: "한국어",
  },
  ko: {
    title: "전철",
    back: "시간표",
    cities: { osaka: "오사카", tokyo: "도쿄" },
    dirs: { up: "우메다행", down: "이시바시행" },
    weekday: "평일 시간표",
    holiday: "주말·공휴일 시간표",
    depart: "발차까지",
    dep: (t) => `${t} 발`,
    arr: (t, s) => `${t} ${s} 도착`,
    arrShort: (t) => `${t} 도착`,
    bound: (d) => `${d}행`,
    beats: (t, type) => `${t} 발 ${type}보다 먼저 도착`,
    list: "다음 전철",
    faster: "먼저 도착",
    last: "막차",
    first: "첫차",
    over: "오늘 전철은 끝났어요",
    left: (h, m) => (h ? `${h}시간 ${m}분 후` : m ? `${m}분 후` : "곧"),
    rideBtn: "이 전철 타기",
    rideOpen: "탈 전철 화면 열기",
    rideShort: "타기",
    rideLabel: "탈 전철",
    toTable: "시간표",
    unride: "이 전철 취소",
    departing: "발차 시각이에요",
    tomorrow: "내일",
    note: "시간표 기준 시각이에요. 지연은 반영되지 않아요.",
    railinfo: "한큐 운행 정보 보기",
    source: (y, m, d) => `한큐전철 시간표 기준 (${y}.${m}.${d})`,
    other: "日本語",
  },
};

let lang = loadLang(TEXT);
const T = () => TEXT[lang];
const station = (id) => STATION[id][lang];
const typeName = (t) => (lang === "ko" && TYPE_KO[t]) || t;
const destName = (d) => (lang === "ko" && DEST_KO[d]) || d;

function toMin(hm) {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}
// データの "24:12" は画面では "0:12"
function clockText(hm) {
  const m = toMin(hm) % (24 * 60);
  return `${Math.floor(m / 60)}:${pad(m % 60)}`;
}

function autoDir(d) {
  const m = d.getHours() * 60 + d.getMinutes();
  return m >= SWITCH_AT || m < DAY_START ? "down" : "up";
}

// ---- 「これに乗る」で選んだ電車。画面を閉じても残り、発車1分後に消える ----
function loadRide() {
  try {
    const r = JSON.parse(localStorage.getItem(RIDE_KEY) || "null");
    if (r && r.dir in ROUTE && Number.isFinite(r.depAt)) return r;
  } catch (e) {}
  return null;
}
function saveRide() {
  try {
    if (ride) localStorage.setItem(RIDE_KEY, JSON.stringify(ride));
    else localStorage.removeItem(RIDE_KEY);
  } catch (e) {}
}
function liveRide(t) {
  if (ride && t > ride.depAt + RIDE_KEEP) {
    ride = null;
    saveRide();
  }
  return ride;
}
const isRide = (dir, x) => !!ride && ride.dir === dir && ride.depAt === x.depAt;

// まだ出ていない電車を、今日と明日のダイヤから順に並べる
function upcoming(dir, date) {
  const base = serviceDay(date);
  const out = [];
  for (let k = 0; k < 2; k++) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + k);
    const kind = dayKind(day);
    const list = TRAINS[dir][kind];
    list.forEach(([dep, arr, type, dest], i) => {
      const depAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, toMin(dep)).getTime();
      if (depAt <= date.getTime()) return;
      out.push({
        dep, arr, type, dest, kind, depAt, day: day.getTime(),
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

function leftText(ms) {
  const min = Math.floor(ms / 60000);
  return T().left(Math.floor(min / 60), min % 60);
}

function typeTag(type) {
  return `<span class="type ${TYPE_CLASS[type] || "local"}">${esc(typeName(type))}</span>`;
}

// ---- 描画 ----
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
  for (const a of document.querySelectorAll("#city a")) a.textContent = T().cities[a.dataset.city];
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

// 1秒ごとに呼ぶ。並びが変わったときだけ組み直し、ふだんは残り時間の数字だけ書き換える
// （毎秒組み直すと、押した瞬間にボタンが入れ替わって押せないことがある）
let drawnSig = "";
let drawnList = [];
let drawnDir = null;

function renderTimes(dir) {
  const date = now();
  const t = date.getTime();
  const list = upcoming(dir, date);
  const bi = list.length ? bestOf(list) : -1;
  const r = liveRide(t);
  const sig = [lang, dir, serviceDay(date).getTime(), bi,
    list.slice(0, LIST_SIZE).map((x) => x.depAt).join(","),
    r ? `${r.dir}:${r.depAt}:${r.open}` : ""].join("/");
  if (sig !== drawnSig) {
    drawnSig = sig;
    drawTimes(dir, list, bi);
    drawRide(r, date);
  }
  tickTimes(list, bi, r, t);
}

function tickTimes(list, bi, r, t) {
  const count = document.getElementById("count");
  if (count && list.length) {
    const ms = list[bi].depAt - t;
    count.textContent = countText(ms);
    count.classList.toggle("soon", ms <= SOON);
  }
  document.querySelectorAll("#trains .left").forEach((el, i) => {
    el.textContent = leftText(list[i].depAt - t);
  });
  if (!r) return;
  const ms = r.depAt - t;
  const text = ms > 0 ? countText(ms) : T().departing;
  if (r.open) {
    document.getElementById("ride-head").textContent = ms > 0 ? T().depart : "";
    const el = document.getElementById("ride-count");
    el.textContent = text;
    el.classList.toggle("soon", ms > 0 && ms <= SOON);
    el.classList.toggle("done", ms <= 0);
  } else {
    const el = document.getElementById("rb-left");
    el.textContent = ms > 0 ? `${T().depart} ${text}` : text;
    el.classList.toggle("soon", ms <= SOON);
  }
}

const CHEVRON_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>`;

// 乗る電車の画面と、閉じているときに上に出す帯
function drawRide(r, date) {
  const view = document.getElementById("ride");
  const bar = document.getElementById("ride-bar");
  const open = !!(r && r.open);
  view.hidden = !open;
  bar.hidden = !r || open;
  document.body.classList.toggle("ride-open", open);
  if (!r) {
    view.innerHTML = bar.innerHTML = "";
    return;
  }
  const to = station(ROUTE[r.dir].to);
  const day = r.day > serviceDay(date).getTime() ? `${T().tomorrow} ` : "";
  const dep = esc(day + T().dep(clockText(r.dep)));
  const notes = [r.dir === "down" && T().bound(destName(r.dest)), r.last && T().last].filter(Boolean);
  bar.innerHTML = `<span class="rb-label">${esc(T().rideLabel)}</span>`
    + `<span class="rb-train">${typeTag(r.type)}<b>${dep}</b></span>`
    + `<span class="rb-left" id="rb-left"></span>${CHEVRON_ICON}`;
  view.innerHTML = `<div class="ride-top"><span class="ride-label" id="ride-label">${esc(T().rideLabel)}</span>`
    + `<button class="nav-link" type="button" data-close>${esc(T().toTable)}</button></div>`
    + `<div class="ride-main">`
    + `<p class="ride-route">${esc(station(ROUTE[r.dir].from))}<span class="arrow">→</span>${esc(to)}</p>`
    + `<p class="ride-dep">${dep}</p>`
    + `<p class="ride-train">${typeTag(r.type)}${notes.map((s) => `<span>${esc(s)}</span>`).join("")}</p>`
    + `<p class="ride-head" id="ride-head"></p>`
    + `<div class="ride-count" id="ride-count"></div>`
    + `<p class="ride-arr"><span class="arrow">→</span>${esc(T().arr(clockText(r.arr), to))}</p>`
    + `</div>`
    + `<button class="ride-cancel" type="button" data-unride>${esc(T().unride)}</button>`;
}

function drawTimes(dir, list, bi) {
  const to = station(ROUTE[dir].to);
  const hero = document.getElementById("hero");
  const route = document.getElementById("route");
  drawnDir = dir;
  drawnList = list.slice(0, Math.max(LIST_SIZE, bi + 1));
  if (!list.length) {
    route.textContent = `${station(ROUTE[dir].from)} → ${to}`;
    hero.innerHTML = "";
    document.getElementById("trains").innerHTML = "";
    return;
  }

  const best = list[bi];
  const riding = isRide(dir, best);
  route.textContent = `${station(ROUTE[dir].from)} → ${to} · ${T()[best.kind]}`;

  const sub = [];
  if (dir === "down") sub.push(T().bound(destName(best.dest)));
  if (best.last) sub.push(T().last);
  if (best.tomorrow && best.first) sub.push(T().first);
  if (bi > 0) sub.push(T().beats(clockText(list[0].dep), typeName(list[0].type)));

  hero.innerHTML =
    (list[0].tomorrow ? `<p class="over">${esc(T().over)}</p>` : "")
    + `<div class="hero-head"><span>${esc(T().depart)}</span></div>`
    + `<div class="count" id="count"></div>`
    + `<div class="target">${typeTag(best.type)}<b class="t">${esc(T().dep(clockText(best.dep)))}</b>`
    + `<span class="t"><span class="arrow">→</span>${esc(T().arr(clockText(best.arr), to))}</span></div>`
    + (sub.length ? `<div class="hero-sub">${sub.map(esc).join(" · ")}</div>` : "")
    + `<button class="ride-btn${riding ? " on" : ""}" type="button" data-ride="${best.depAt}">`
    + `${esc(riding ? T().rideOpen : T().rideBtn)}</button>`;

  document.getElementById("trains").innerHTML = list.slice(0, LIST_SIZE).map((x, i) => {
    const tags = [];
    if (x.faster) tags.push(`<span class="tag">${esc(T().faster)}</span>`);
    if (x.last) tags.push(`<span class="tag">${esc(T().last)}</span>`);
    const dest = dir === "down" ? `<span class="dest">${esc(T().bound(destName(x.dest)))}</span>` : "";
    return `<li class="${i === bi ? "best" : ""}">`
      + `<span class="when"><b class="dep">${clockText(x.dep)}</b><span class="left"></span></span>`
      + typeTag(x.type)
      + `<span class="mid"><span class="arr">→ ${esc(T().arrShort(clockText(x.arr)))}</span>${dest}${tags.join("")}</span>`
      + `<button class="ride-row" type="button" data-ride="${x.depAt}" aria-pressed="${isRide(dir, x)}">${esc(T().rideShort)}</button>`
      + `</li>`;
  }).join("");
}

function render() {
  const dir = currentDir();
  renderStatic();
  renderDirs(dir);
  renderTimes(dir);
}

document.getElementById("dirs").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-dir]");
  if (!btn) return;
  manualDir = btn.dataset.dir;
  shownDir = manualDir;
  render();
});

document.getElementById("lang").addEventListener("click", () => {
  lang = lang === "ja" ? "ko" : "ja";
  saveLang(lang);
  render();
});

// 「これに乗る」「乗る」で選ぶ。帯で開き、「時刻表」で閉じ、「やめる」で消す
document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-ride], [data-open], [data-close], [data-unride]");
  if (!btn) return;
  if ("ride" in btn.dataset) {
    const x = drawnList.find((y) => y.depAt === Number(btn.dataset.ride));
    if (!x) return;
    ride = {
      dir: drawnDir, depAt: x.depAt, day: x.day, dep: x.dep, arr: x.arr,
      type: x.type, dest: x.dest, last: x.last, open: true,
    };
  } else if ("unride" in btn.dataset) {
    ride = null;
  } else if (ride) {
    ride.open = "open" in btn.dataset;
    // 時刻表に戻ったら、乗る電車の向きを出しておく
    if (!ride.open && ride.dir !== currentDir()) manualDir = ride.dir;
  }
  saveRide();
  shownDir = currentDir();
  render();
});

saveCity("osaka");
let ride = loadRide();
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
