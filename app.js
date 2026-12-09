const COLORS = ["#2f6fd6", "#d9483b", "#1f9d61", "#e07b14", "#8b4fd6", "#0f97a8", "#d0427f", "#6f8f12", "#b0662a", "#4955d1", "#c49a00", "#5c6b7a"];
const STORAGE_KEY = "timetable.tab";
const LANG_KEY = "timetable.lang";

const TEXT = {
  ja: {
    title: "時間割",
    train: "電車",
    days: ["月", "火", "水", "木", "金"],
    now: "いま",
    inClass: "授業中",
    before: "授業前",
    rest: "休み時間",
    free: "空きコマ",
    done: "今日の授業は終わり",
    none: "今日は授業なし",
    until: (room, end, left) => `${room} · ${end}まで（あと${left}）`,
    next: (start, name, room) => `次 ${start}〜 ${name}（${room}）`,
    duration: (h, m) => (h ? (m ? `${h}時間${m}分` : `${h}時間`) : `${m}分`),
    period: (n) => `${n}限`,
    slot: (day, range) => `${day}${range}`,
    slots: (list) => list.join("・") + "限",
    status: { tentative: "迷い中", either: "どちらか" },
    list: "履修科目",
    pop: (p) => `降水 ${p}%`,
    umbrella: "傘を持っていって",
    rainFrom: (h, p) => `${h}時から ${p}%`,
    source: "天気は気象庁の予報（大阪府・東京地方）",
    other: "한국어",
  },
  ko: {
    title: "시간표",
    train: "전철",
    days: ["월", "화", "수", "목", "금"],
    now: "지금",
    inClass: "수업 중",
    before: "수업 전",
    rest: "쉬는 시간",
    free: "공강",
    done: "오늘 수업 끝",
    none: "오늘은 수업 없음",
    until: (room, end, left) => `${room} · ${end}까지 (${left} 남음)`,
    next: (start, name, room) => `다음 ${start}~ ${name} (${room})`,
    duration: (h, m) => (h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`),
    period: (n) => `${n}`, // 「1교시」は時限の列に入りきらないので数字だけ
    slot: (day, range) => `${day} ${range}`,
    slots: (list) => list.join(", ") + "교시",
    status: { tentative: "고민 중", either: "둘 중 하나" },
    list: "수강 과목",
    pop: (p) => `강수 ${p}%`,
    umbrella: "우산 챙겨요",
    rainFrom: (h, p) => `${h}시부터 ${p}%`,
    source: "날씨는 일본 기상청 예보 (오사카부·도쿄 지방)",
    other: "日本語",
  },
};

// URL の ?lang=ko → 前回選んだ言語 → 端末の言語 の順で決める（電車のページと同じ設定を使う）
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

// data.js の ko があれば韓国語、なければ日本語のまま
function tr(obj, key) {
  return lang === "ko" && obj.ko && obj.ko[key] ? obj.ko[key] : obj[key];
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// 単語の切れ目でだけ改行できるように <wbr> を入れる（未対応ブラウザではそのまま）
const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
// 1文字の語（学・法・室など）と数字は前の語にくっつけ、「・」の後ろで切る
function units(s) {
  const out = [];
  for (const { segment: seg } of segmenter.segment(s)) {
    const prev = out[out.length - 1];
    const glue = prev !== undefined && !prev.endsWith("・") && (
      seg === "・" || seg.length === 1 || /^[0-9]+$/.test(seg) ||
      (/^[ァ-ヶー]+$/.test(seg) && /[ァ-ヶー]$/.test(prev))
    );
    if (glue) out[out.length - 1] = prev + seg;
    else out.push(seg);
  }
  return out;
}
// 韓国語は分かち書きのスペースで改行されるので、「·」の後ろだけ切れるようにする
function breakable(s) {
  if (lang === "ko") return esc(s).replace(/·/g, "·<wbr>");
  if (!segmenter) return esc(s);
  return units(s).map(esc).join("<wbr>");
}

// コマの中では末尾の（…）と「講義室」「大会議室」を省く。履修科目リストには全部出す
function shortName(name) {
  return name.replace(/\s*[（(][^（）()]*[）)]$/, "");
}
function shortRoom(room) {
  return room.replace(/\s*(講義室|大会議室|강의실|대회의실)$/, "");
}

function loadTab() {
  const fromHash = location.hash.slice(1);
  if (PEOPLE.some((p) => p.id === fromHash)) return fromHash;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (PEOPLE.some((p) => p.id === saved)) return saved;
  } catch (e) {}
  return PEOPLE[0].id;
}

function saveTab(id) {
  try { localStorage.setItem(STORAGE_KEY, id); } catch (e) {}
}

// 同じ科目名には同じ色（言語を切り替えても色は変わらない）
function colorMap(person) {
  const map = new Map();
  for (const c of person.classes) {
    if (!map.has(c.name)) map.set(c.name, COLORS[map.size % COLORS.length]);
  }
  return map;
}

// 確認用: URL に ?t=2026-10-07T13:40 を付けるとその時刻として表示する
function now() {
  const t = new URLSearchParams(location.search).get("t");
  const d = t ? new Date(t) : new Date();
  return isNaN(d) ? new Date() : d;
}

function toMin(hm) {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}

// その時刻に受けている授業、なければ今日の次の授業
function statusAt(person, date) {
  const day = date.getDay() - 1;
  const m = date.getHours() * 60 + date.getMinutes();
  const today = person.classes
    .filter((c) => c.day === day)
    .map((c) => ({ c, start: person.periods[c.from - 1].start, end: person.periods[c.to - 1].end }))
    .sort((a, b) => toMin(a.start) - toMin(b.start));
  const current = today.find((x) => toMin(x.start) <= m && m < toMin(x.end));
  if (current) return { kind: "in", ...current, left: toMin(current.end) - m };
  const next = today.find((x) => toMin(x.start) > m);
  if (next) return { kind: today.some((x) => toMin(x.end) <= m) ? "break" : "before", ...next, until: toMin(next.start) - m };
  return { kind: today.length ? "done" : "none" };
}

function duration(min) {
  return T().duration(Math.floor(min / 60), min % 60);
}

const UMBRELLA_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 8.5a6 6 0 0 1 12 0z"/><path d="M8 8.5v4.2a1.4 1.4 0 0 0 2.8 0"/></svg>';

// 天気の行。予報がまだない（取れていない）ときは何も出さない
function weatherLine(p, date) {
  const w = weatherToday(p, date);
  if (!w) return "";
  const parts = [tr(p, "city"), weatherName(w.code, lang), w.pop !== null ? T().pop(w.pop) : null].filter(Boolean);
  let html = `<span class="wx">${parts.map(esc).join(" · ")}</span>`;
  if (w.umbrella) {
    // 降りそうなのがこれからの時間帯なら何時からかを添える（いまの時間帯なら上の行の降水確率で足りる）
    const when = w.umbrella.from !== null ? `<span class="when">${esc(T().rainFrom(w.umbrella.from, w.umbrella.pop))}</span>` : "";
    html += `<span class="umbrella">${UMBRELLA_ICON}${esc(T().umbrella)}${when}</span>`;
  }
  return html;
}

function renderNow(activeId) {
  const date = now();
  const hm = `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  const rows = PEOPLE.map((p) => {
    const s = statusAt(p, date);
    const color = s.c ? colorMap(p).get(s.c.name) : "var(--line)";
    let main, sub = "";
    if (s.kind === "in") {
      main = esc(shortName(tr(s.c, "name")));
      sub = esc(T().until(tr(s.c, "room"), s.end, duration(s.left)));
    } else if (s.kind === "break" || s.kind === "before") {
      main = s.kind === "before" ? T().before : s.until <= 20 ? T().rest : T().free;
      sub = esc(T().next(s.start, shortName(tr(s.c, "name")), tr(s.c, "room")));
    } else {
      main = s.kind === "done" ? T().done : T().none;
    }
    const badge = s.kind === "in" ? `<span class="badge">${T().inClass}</span>` : "";
    return `<button class="now-row${s.kind === "in" ? " in" : ""}${p.id === activeId ? " active" : ""}" data-id="${p.id}" style="--c:${color}">`
      + `<span class="who">${esc(tr(p, "label"))}</span>`
      + `<span class="what"><span class="main">${main}${badge}</span>${sub ? `<span class="sub">${sub}</span>` : ""}${weatherLine(p, date)}</span>`
      + `</button>`;
  }).join("");
  document.getElementById("now").innerHTML = `<div class="now-head">${T().now} <time>${hm}</time></div>${rows}`;
}

function slotText(c) {
  const range = c.from === c.to ? `${c.from}` : `${c.from}-${c.to}`;
  return T().slot(T().days[c.day], range);
}

function renderStatic() {
  document.documentElement.lang = lang;
  document.title = T().title;
  document.getElementById("title").textContent = T().title;
  const trainLink = document.getElementById("train-link");
  trainLink.textContent = T().train;
  // 電車のページは最後に開いたほう（大阪 / 東京）へ
  let city = null;
  try { city = localStorage.getItem("timetable.city"); } catch (e) {}
  trainLink.href = city === "tokyo" ? "tokyo.html" : "train.html";
  document.getElementById("list-title").textContent = T().list;
  document.getElementById("grid").setAttribute("aria-label", T().title);
  document.getElementById("source").textContent = T().source;
  document.getElementById("lang").textContent = T().other;
}

function renderTabs(activeId) {
  const tabs = document.getElementById("tabs");
  tabs.innerHTML = PEOPLE.map((p) =>
    `<button role="tab" data-id="${p.id}" aria-selected="${p.id === activeId}">${esc(tr(p, "label"))}</button>`
  ).join("");
}

function renderGrid(person, colors) {
  const grid = document.getElementById("grid");
  const days = T().days;
  const today = now().getDay() - 1; // 月=0
  const current = statusAt(person, now());
  const n = person.periods.length;
  let html = '<div></div>';
  days.forEach((d, i) => {
    html += `<div class="day${i === today ? " today" : ""}" style="grid-column:${i + 2};grid-row:1">${d}</div>`;
  });

  person.periods.forEach((p) => {
    html += `<div class="period" style="grid-column:1;grid-row:${p.no + 1}"><b>${T().period(p.no)}</b>${p.start}<br>|<br>${p.end}</div>`;
  });

  const filled = days.map(() => new Array(n + 1).fill(false));
  for (const c of person.classes) {
    for (let k = c.from; k <= c.to; k++) filled[c.day][k] = true;
    const status = c.status ? ` ${c.status}` : "";
    const long = c.to > c.from ? " long" : "";
    const isNow = current.kind === "in" && current.c === c ? " now" : "";
    html += `<div class="card${status}${long}${isNow}" style="grid-column:${c.day + 2};grid-row:${c.from + 1} / ${c.to + 2};--c:${colors.get(c.name)}">`
      + (c.status ? `<span class="flag">${T().status[c.status]}</span>` : "")
      + (c.code ? `<span class="code">${esc(c.code.split(".").pop())}</span>` : "")
      + `<span class="name">${breakable(shortName(tr(c, "name")))}</span>`
      + `<span class="room">${breakable(shortRoom(tr(c, "room")))}</span>`
      + `</div>`;
  }

  days.forEach((_, d) => {
    for (let k = 1; k <= n; k++) {
      if (!filled[d][k]) html += `<div class="empty" style="grid-column:${d + 2};grid-row:${k + 1}"></div>`;
    }
  });

  grid.innerHTML = html;
}

function renderList(person, colors) {
  // 同じ科目の複数コマを1行にまとめる
  const groups = new Map();
  for (const c of person.classes) {
    const key = c.code + c.name;
    if (!groups.has(key)) groups.set(key, { c, slots: [] });
    groups.get(key).slots.push(slotText(c));
  }
  document.getElementById("list").innerHTML = [...groups.values()].map(({ c, slots }) => {
    // 建物名は韓国語の訳がないので、韓国語では教室だけ出す
    const room = tr(c, "room");
    const where = lang === "ja" && c.building && !c.room.startsWith(c.building) ? `${room}（${c.building}）` : room;
    const detail = [c.code, T().slots(slots), tr(c, "teacher"), where].filter(Boolean).map(esc).join(" · ");
    const flag = c.status ? `<span class="flag">${T().status[c.status]}</span>` : "";
    return `<li style="--c:${colors.get(c.name)}"><span class="dot"></span><div><div class="title">${esc(tr(c, "name"))}${flag}</div><div class="detail">${detail}</div></div></li>`;
  }).join("");
}

function render(id) {
  const person = PEOPLE.find((p) => p.id === id);
  const colors = colorMap(person);
  renderStatic();
  renderTabs(id);
  renderNow(id);
  document.getElementById("meta").textContent = `${tr(person, "school")} · ${tr(person, "term")}`;
  renderGrid(person, colors);
  renderList(person, colors);
}

let activeId = loadTab();

function select(e) {
  const btn = e.target.closest("button[data-id]");
  if (!btn) return;
  activeId = btn.dataset.id;
  saveTab(activeId);
  history.replaceState(null, "", location.search + "#" + activeId);
  render(activeId);
}
document.getElementById("tabs").addEventListener("click", select);
document.getElementById("now").addEventListener("click", select);

document.getElementById("lang").addEventListener("click", () => {
  lang = lang === "ja" ? "ko" : "ja";
  try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
  // URL の ?lang= は外しておく（残っていると次に開いたとき選んだ言語より優先されるため）
  const params = new URLSearchParams(location.search);
  params.delete("lang");
  const q = params.toString();
  history.replaceState(null, "", (q ? "?" + q : location.pathname) + "#" + activeId);
  render(activeId);
});

render(activeId);
refreshWeather(PEOPLE, () => renderNow(activeId));

// 時刻が進んだら「いま」と授業中の表示を更新する。天気は古くなっていたら取り直す
setInterval(() => {
  render(activeId);
  refreshWeather(PEOPLE, () => renderNow(activeId));
}, 30 * 1000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  render(activeId);
  refreshWeather(PEOPLE, () => renderNow(activeId));
});

// iOS Safari は viewport の指定を無視して拡大するので、ジェスチャー自体を止める
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
