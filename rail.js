// 電車のページ（大阪 train.js・東京 tokyo.js）で共通に使うもの: 言語、時計、祝日とダイヤの種類
const LANG_KEY = "timetable.lang";
const CITY_KEY = "timetable.city"; // 最後に開いた電車のページ（osaka / tokyo）。時間割の「電車」の行き先になる
const DAY_START = 4 * 60;          // 午前4時より前は前の日のダイヤとして扱う

// URL の ?lang=ko → 時間割で選んだ言語 → 端末の言語 の順で決める
function loadLang(texts) {
  const q = new URLSearchParams(location.search).get("lang");
  if (q in texts) return q;
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved in texts) return saved;
  } catch (e) {}
  return (navigator.language || "").toLowerCase().startsWith("ko") ? "ko" : "ja";
}

// 言語を切り替えて覚える。URL の ?lang= は外しておく（残っていると次に開いたとき選んだ言語より優先されるため）
function saveLang(lang) {
  try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
  const params = new URLSearchParams(location.search);
  params.delete("lang");
  const q = params.toString();
  history.replaceState(null, "", (q ? "?" + q : location.pathname) + location.hash);
}

function saveCity(city) {
  try { localStorage.setItem(CITY_KEY, city); } catch (e) {}
}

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

const pad = (n) => String(n).padStart(2, "0");
function dateText(d) {
  return `${d.getHours()}:${pad(d.getMinutes())}`;
}

// 残り時間を 4:05 や 1:02:03 の形にする
function countText(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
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

// 土日・祝日と年末年始（12/30〜1/3）は土休日ダイヤ（阪急・東急・JR とも）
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

// iOS Safari は viewport の指定を無視して拡大するので、ジェスチャー自体を止める
for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
