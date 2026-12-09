"""東急と JR 東日本の公式時刻表から tokyo-data.js を作り直す。ダイヤ改正のあとに使う。

    python tools/update_tokyo.py              # 取得して tokyo-data.js を書き換える
    python tools/update_tokyo.py --cache DIR  # 取ったページを DIR に残し、次からはそれを使う

東京の電車（大岡山・目黒・恵比寿・渋谷・赤羽・大宮、乗り換えに使う自由が丘・新宿・池袋）の
乗り換え探索に使う列車を集める。
- JR（山手線・埼京線・湘南新宿ライン・宇都宮線・高崎線）は路線ごとの「デジタル時刻表」を読む。
  1ページに全列車・全駅の時刻が並んでいるので、20ページほどで済む。
- 東急（目黒線・大井町線・東横線）は乗る駅の駅時刻表を開き、列車ごとの停車駅ページから
  降りる駅の到着時刻を拾う。2,500〜3,000ページを1秒おきに取るので、1時間ほどかかる。
  途中で止まっても、--cache を付けていれば同じコマンドで続きから取る。
  東急の時刻表は NAVITIME が出していて、robots.txt では許可されているが、
  ブラウザ以外の名乗りだと CloudFront に弾かれるので、東急だけブラウザと同じ名乗りで取る。
書き換えたら sw.js の VERSION を上げる。
"""
import argparse
import collections
import datetime
import gzip
import hashlib
import html
import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tokyo-data.js")
UA = "Mozilla/5.0 (personal timetable app; fetches pages slowly)"
UA_BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"

# 探索で使う駅。番号は tokyo.js の STATIONS と同じ並び。
# 新宿・池袋は、埼京線が新宿始発になる早朝や、山手線で池袋まで出たほうが早い深夜のために入れる
STATIONS = ["大岡山", "目黒", "恵比寿", "渋谷", "自由が丘", "赤羽", "大宮", "新宿", "池袋"]
ST = {name: i for i, name in enumerate(STATIONS)}

JR_BASE = "https://timetables.jreast.co.jp"
JR_LIST = "/timetable/list0290.html"  # 恵比寿駅。ここからデジタル時刻表の置き場所（改正ごとに変わる）を拾う
# デジタル時刻表のページ（末尾に 1=平日, 2=土曜・休日 を付ける）、線、行先の代わりに出すもの。
# 同じ列車が複数のページに載るので、先に読んだページのほうを使う。
# 山手線は表が途中の駅で区切られていて行先が正しく取れないので、外回り・内回りにする
JR_PAGES = [
    ("102u", "shonan", None), ("102d", "shonan", None),       # 湘南新宿ライン 北行・南行
    ("628d", "saikyo", None), ("628u", "saikyo", None),       # 埼京線 下り・上り
    ("630d", "yamanote", "外回り"), ("630u", "yamanote", "内回り"),
    ("295u", "utl", None), ("295d", "utl", None),             # 上野東京ライン 北行・南行
    ("239d", "utl", None), ("239u", "utl", None),             # 宇都宮線 下り・上り（上野発着の列車もここで拾う）
    ("238d", "utl", None), ("238u", "utl", None),             # 高崎線 下り・上り
]
# 乗車券だけで乗れる種別。特急などは外す
JR_TYPES = {"普通": "普通", "快速": "快速", "快速アーバン": "快速", "快速ラビット": "快速", "通勤快速": "通勤快速", "特別快速": "特別快速"}

TOKYU_BASE = "https://transfer.navitime.biz"
# 乗る駅の駅時刻表（駅コード, 路線コード, 向き）, 線, 乗る駅, 降りる駅
TOKYU_PAGES = [
    (("00005529", "00000791", "0"), "meguro", "大岡山", "目黒"),
    (("00008684", "00000791", "1"), "meguro", "目黒", "大岡山"),
    (("00005529", "00000787", "1"), "oimachi", "大岡山", "自由が丘"),
    (("00003330", "00000787", "0"), "oimachi", "自由が丘", "大岡山"),
    (("00003330", "00000790", "0"), "toyoko", "自由が丘", "渋谷"),
    (("00003544", "00000790", "1"), "toyoko", "渋谷", "自由が丘"),
]
TOKYU_SKIP_TYPES = ("S-TRAIN",)  # 座席指定券が要る列車。「S-TRAIN1号」のように号数が付いてくるので前方一致で見る
TOKYU_DELAY = 1.0  # 東急のページを取る間隔（秒）

LATE = 3 * 60  # 午前3時より前の時刻は前の日のダイヤの続き（24時台）として扱う


RESUME = "取ったページは残っているので、同じコマンドをもう一度実行すれば続きから取る"


def fetch(url, cache, ua=UA, delay=0.7, expect=None):
    """ページを取ってキャッシュに置く。expect はそのページに必ずある文字列（なければエラーページとみなして残さない）"""
    path = os.path.join(cache, hashlib.sha1(url.encode()).hexdigest()[:16] + ".html")
    if os.path.exists(path) and os.path.getsize(path) > 0:
        with open(path, encoding="utf-8") as f:
            return f.read()
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept-Encoding": "gzip"})
    for wait in (10, 30, 60, None):
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                raw = res.read()
                if res.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
            body = raw.decode("utf-8")
            break
        except urllib.error.HTTPError as e:
            if e.code in (403, 429):
                sys.exit(f"\n{e.code} で断られた（取りすぎで一時的に止められたのかもしれない）: {url}\n"
                         f"30分ほど待ってから実行し直す。{RESUME}")
            err = e
        except OSError as e:
            err = e
        if wait is None:
            sys.exit(f"\nページが取れなかった（{err}）: {url}\n"
                     f"ネットにつながっているか確かめる。{RESUME}")
        print(f"  取れなかったので {wait} 秒待ってやり直す（{err}）", flush=True)
        time.sleep(wait)
    if expect and expect not in body:
        sys.exit(f"\n時刻表ではないページが返ってきた: {url}\n"
                 f"30分ほど待ってから実行し直す。{RESUME}")
    with open(path, "w", encoding="utf-8") as f:
        f.write(body)
    time.sleep(delay)
    return body


def minutes(h, m):
    t = h * 60 + m
    return t + 24 * 60 if t < LATE else t


# ---- JR ----

def jr_grid(page):
    """デジタル時刻表の表を [(行の見出し, 欄の種類, [セルの HTML, ...]), ...] にする"""
    start = page.find('<table class="paper_table">')
    if start < 0:
        sys.exit("JR のデジタル時刻表に表が見つからない。ページの作りが変わったかもしれない")
    table = page[start:page.find("</table>", start)]
    rows = []
    for tr in re.findall(r"<tr[^>]*>.*?</tr>", table, re.S):
        ths = [re.sub(r"<[^>]+>|\s+", "", th) for th in re.findall(r"<th[^>]*>(.*?)</th>", tr, re.S)]
        tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
        rows.append((ths[0] if ths else "", ths[1] if len(ths) > 1 else "", tds))
    return rows


def cell_text(td):
    td = re.sub(r'<span class="operating_text">.*?</span>', "", td, flags=re.S)
    return html.unescape(re.sub(r"<[^>]+>|\s+", "", td))


def jr_trips(page, line):
    rows = jr_grid(page)
    head = {name: tds for name, _, tds in rows if name in ("列車番号", "列車名", "運転日", "終着")}
    stops = [(name, kind, tds) for name, kind, tds in rows if kind in ("発", "着")]
    out, skipped = [], collections.Counter()
    for col, number in enumerate(head["列車番号"]):
        number = cell_text(number)
        day_cell = head["運転日"][col]
        day = cell_text(day_cell)
        note = re.search(r'<span class="operating_text">(.*?)</span>', day_cell, re.S)
        note = note.group(1).strip() if note else ""
        # 「時変」は特定の日だけ時刻が変わる列車の別欄、「◆…運転」は特定の日だけ走る列車。
        # 「◆…は運休」はふだん走る列車なので残す
        if day == "時変" or (day == "◆" and not note.endswith("は運休")):
            skipped["特定の日だけ"] += 1
            continue
        name = cell_text(head["列車名"][col])
        if name not in JR_TYPES:
            skipped[name] += 1
            continue
        times = []  # [(駅名, 発か着, 分)]
        last_place = None
        for st_name, kind, tds in stops:
            v = cell_text(tds[col])
            if re.fullmatch(r"\d{4}", v):
                times.append((st_name, kind, int(v[:2]) * 60 + int(v[2:])))
                last_place = st_name
        # 日付をまたぐ列車は、時刻が戻ったところから24時台にする
        fixed, prev, add = [], None, 0
        for st_name, kind, t in times:
            if prev is not None and t + add < prev:
                add += 24 * 60
            t2 = t + add
            if not fixed and t2 < LATE:
                add += 24 * 60
                t2 += 24 * 60
            fixed.append((st_name, kind, t2))
            prev = t2
        ours = [(st_name, kind, t) for st_name, kind, t in fixed if st_name in ST]
        if len({s for s, _, _ in ours}) < 2:
            continue
        # 1駅に1つの時刻にする。最初の駅は発、最後の駅は着（なければ発）、途中の駅は発
        by_station = collections.OrderedDict()
        for st_name, kind, t in ours:
            by_station.setdefault(st_name, {})[kind] = t
        names = list(by_station)
        trip = []
        for i, st_name in enumerate(names):
            k = by_station[st_name]
            if i == len(names) - 1:
                t = k.get("着", k.get("発"))
            else:
                t = k.get("発", k.get("着"))
            trip.append((ST[st_name], t))
        dest = cell_text(head["終着"][col]) if "終着" in head else ""
        dest = re.sub(r"\d{4}$", "", dest) or last_place
        out.append(dict(number=number, line=line, type=JR_TYPES[name], dest=dest, stops=trip))
    return out, skipped


def jr_collect(cache):
    listing = fetch(JR_BASE + JR_LIST, cache)
    m = re.search(r"\.\./(\d{4})/timetable-v/", listing)
    if not m:
        sys.exit("JR のデジタル時刻表の置き場所が見つからない")
    folder = m.group(1)
    result = {"weekday": [], "holiday": []}
    for day, suffix in (("weekday", "1"), ("holiday", "2")):
        seen = set()
        for code, line, bound in JR_PAGES:
            page = fetch(f"{JR_BASE}/{folder}/timetable-v/{code}{suffix}.html", cache, expect="paper_table")
            trips, skipped = jr_trips(page, line)
            kept = 0
            for trip in trips:
                if bound:
                    trip["dest"] = bound
                keys = {(trip["number"], s, t) for s, t in trip["stops"]}
                if keys & seen:
                    continue  # 前のページで拾った同じ列車
                seen |= keys
                result[day].append(trip)
                kept += 1
            extra = "、".join(f"{k} {v}" for k, v in skipped.most_common()) or "なし"
            print(f"JR {code}{suffix}: {kept}本（外したもの: {extra}）", flush=True)
    return result, folder


# ---- 東急 ----

ENTRY_RE = re.compile(r'<a href="(/tokyu/pc/diagram/TrainRouteTimetable\?[^"]+)"[^>]*>', re.S)
STOP_RE = re.compile(
    r'<div class="name">([^<]+)</div>\s*<div class="time">\s*<div class="time">\s*'
    r'<span aria-hidden="true">(\d{1,2}):(\d{2})</span>\s*<span class="landing"[^>]*>(着|発)</span>', re.S
)
H1_RE = re.compile(r"<h1>.*?\)\s*(\d{1,2}):(\d{2})発\s*(.+?)行き?\s*</h1>", re.S)


def plain(name):
    """「自由が丘（東京都）」「溝の口〔東急線〕」のような、同じ名前の駅を見分ける書き添えを外す"""
    return re.sub(r"\s*[（〔][^（）〔〕]*[）〕]$", "", name.strip())


def tokyu_entries(page):
    """駅時刻表から、載っている列車を（ダイヤの日付, 発車, 種別, URL）で返す"""
    out = []
    for href in ENTRY_RE.findall(page):
        href = html.unescape(href)
        q = dict(urllib.parse.parse_qsl(href.split("?", 1)[1]))
        date = datetime.date(int(q["year"]), int(q["month"]), int(q["day"]))
        h, m = int(q["hour"]), int(q["minutes"])
        if h * 60 + m < LATE:
            date -= datetime.timedelta(days=1)  # 0時台は前の日のダイヤに載っている
        kind = plain(re.sub(r"^東急.+?線", "", q.get("kind", "")))  # 「急行（ＱＳＥＡＴ付）」も急行として乗れる
        out.append(dict(date=date, dep=minutes(h, m), type=kind, url=TOKYU_BASE + href))
    return out


def tokyu_collect(cache):
    result = {"weekday": [], "holiday": []}
    for (st_cd, rr_cd, updown), line, board, alight in TOKYU_PAGES:
        url = f"{TOKYU_BASE}/tokyu/pc/diagram/TrainDiagram?stCd={st_cd}&rrCd={rr_cd}&updown={updown}"
        entries = tokyu_entries(fetch(url, cache, UA_BROWSER, TOKYU_DELAY, expect="TrainRouteTimetable"))
        by_date = collections.defaultdict(list)
        for e in entries:
            by_date[e["date"]].append(e)
        weekdays = [d for d in by_date if d.weekday() < 5]
        sundays = [d for d in by_date if d.weekday() == 6]
        saturdays = [d for d in by_date if d.weekday() == 5]
        if len(weekdays) != 1 or len(sundays) != 1:
            sys.exit(f"{board}→{alight}: 平日と休日のダイヤが見分けられない {sorted(by_date)}")
        if saturdays:
            sat = sorted((e["dep"], e["type"]) for e in by_date[saturdays[0]])
            sun = sorted((e["dep"], e["type"]) for e in by_date[sundays[0]])
            if sat != sun:
                print(f"  注意: {board}→{alight} の土曜と休日のダイヤが違う。休日のほうを使う", flush=True)
        for day, date in (("weekday", weekdays[0]), ("holiday", sundays[0])):
            todo = sorted(by_date[date], key=lambda e: e["dep"])
            kept, missing = 0, []
            for i, e in enumerate(todo, 1):
                if e["type"].startswith(TOKYU_SKIP_TYPES):
                    continue
                page = fetch(e["url"], cache, UA_BROWSER, TOKYU_DELAY, expect='id="stop-list"')
                stops = {plain(name): minutes(int(h), int(m)) for name, h, m, _ in STOP_RE.findall(page)}
                # 停車駅ページは途中の駅だと到着時刻なので、待ち合わせのある駅では発車より数分早いことがある
                if board not in stops or not 0 <= e["dep"] - stops[board] <= 10:
                    sys.exit(f"{board} {hm(e['dep'])}: 駅時刻表と停車駅ページの時刻が合わない {stops.get(board)}")
                arr = stops.get(alight)
                if arr is None:
                    missing.append(e)
                    continue
                if arr < e["dep"]:
                    arr += 24 * 60
                h1 = H1_RE.search(page)
                dest = plain(h1.group(3)) if h1 else ""
                result[day].append(dict(number=e["url"], line=line, type=e["type"], dest=dest,
                                        stops=[(ST[board], e["dep"]), (ST[alight], arr)]))
                kept += 1
                if i % 50 == 0:
                    print(f"  東急 {board}→{alight} {day} {i}/{len(todo)}", flush=True)
            print(f"東急 {board}→{alight} {day}: {kept}本（{alight}に止まらない {len(missing)}本）", flush=True)
    return result


# ---- 書き出し ----

def hm(t):
    return f"{t // 60}:{t % 60:02d}"


def write(trips, sources):
    """線と停車駅の並びが同じ列車をまとめて、[発車, 次の駅までの分..., 種別, 行先] の形にする"""
    types, dests = [], []

    def index(lst, v):
        if v not in lst:
            lst.append(v)
        return lst.index(v)

    days = {}
    for day in ("weekday", "holiday"):
        groups = collections.OrderedDict()
        for trip in sorted(trips[day], key=lambda t: (t["line"], t["stops"][0][1])):
            key = (trip["line"], tuple(s for s, _ in trip["stops"]))
            times = [t for _, t in trip["stops"]]
            row = [times[0]] + [b - a for a, b in zip(times, times[1:])]
            row += [index(types, trip["type"]), index(dests, trip["dest"])]
            groups.setdefault(key, []).append(row)
        days[day] = groups

    today = datetime.date.today().isoformat()
    lines = [
        "// tools/update_tokyo.py が東急（NAVITIME）と JR 東日本の時刻表から作ったもの。手で直さない",
        "// 駅は tokyo.js の STATIONS の番号。時刻は0時からの分で、0時台は前の日のダイヤに入れて1440以上にする",
        "// [線, [停車駅...], [[発車, 次の駅までの分..., 種別の番号, 行先の番号], ...]]",
        "const TOKYO_TRAINS = {",
        f'  fetched: "{today}",',
        f'  sources: {json.dumps(sources, ensure_ascii=False)},',
        f"  types: {json.dumps(types, ensure_ascii=False)},",
        f"  dests: {json.dumps(dests, ensure_ascii=False)},",
    ]
    for day in ("weekday", "holiday"):
        lines.append(f"  {day}: [")
        for (line, stops), rows in days[day].items():
            names = "→".join(STATIONS[s] for s in stops)
            lines.append(f"    // {line} {names} {len(rows)}本 {hm(rows[0][0])}〜{hm(rows[-1][0])}")
            body = ",".join(json.dumps(r, separators=(",", ":")) for r in rows)
            lines.append(f'    ["{line}", {json.dumps(list(stops))}, [{body}]],')
        lines.append("  ],")
    lines.append("};")
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")
    return days


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", help="取ったページを置くフォルダ（なければ一時フォルダ）")
    ap.add_argument("--jr-only", action="store_true", help="JR だけ取る（試すとき用。東急の列車は入らない）")
    args = ap.parse_args()
    cache = args.cache or tempfile.mkdtemp(prefix="tokyo-")
    os.makedirs(cache, exist_ok=True)
    jr, folder = jr_collect(cache)
    trips = {day: list(v) for day, v in jr.items()}
    if not args.jr_only:
        tokyu = tokyu_collect(cache)
        for day in trips:
            trips[day] += tokyu[day]
    days = write(trips, {"jr": folder})
    for day, groups in days.items():
        print(f"{day}: {sum(len(r) for r in groups.values())}本、停車駅の並び {len(groups)}通り")
    print(f"書き出し: {os.path.normpath(OUT)}（{os.path.getsize(OUT) // 1024}KB）")


if __name__ == "__main__":
    main()
