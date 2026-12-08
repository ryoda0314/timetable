"""阪急公式サイトの時刻表から train-data.js を作り直す。ダイヤ改正のあとに使う。

    python tools/update_trains.py              # 取得して train-data.js を書き換える
    python tools/update_trains.py --cache DIR  # 取ったページを DIR に残し、次からはそれを使う

石橋阪大前の「大阪梅田方面」と大阪梅田の「宝塚線」の駅時刻表を開き、載っている列車ごとに
一列車時刻表を開いて、乗る駅の発車時刻と降りる駅の到着時刻を拾う。
900ページほどを0.5秒おきに取るので10分くらいかかる。書き換えたら sw.js の VERSION を上げる。
"""
import argparse
import datetime
import html
import json
import os
import re
import sys
import tempfile
import time
import urllib.parse
import urllib.request

BASE = "https://www.hankyu.co.jp"
UA = "Mozilla/5.0 (personal timetable app; fetches pages slowly)"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "train-data.js")

# 向き, ダイヤ: 駅時刻表ページ, 乗る駅, 降りる駅（一列車時刻表での駅名）
PAGES = {
    ("up", "weekday"): ("HK-48_ta_1_w", "石橋阪大前", "大阪梅田(阪急)"),
    ("up", "holiday"): ("HK-48_ta_1_h", "石橋阪大前", "大阪梅田(阪急)"),
    ("down", "weekday"): ("HK-01_ta_2_w", "大阪梅田(阪急)", "石橋阪大前"),
    ("down", "holiday"): ("HK-01_ta_2_h", "大阪梅田(阪急)", "石橋阪大前"),
}
COMMENT = {"up": "石橋阪大前 → 大阪梅田", "down": "大阪梅田 → 石橋阪大前"}

LINK_RE = re.compile(
    r'<a href="(/station/timetable\.php\?[^"]+)"[^>]*class="lang_ja_link modal_link[^"]*">(.*?)</a>', re.S
)
TYPE_RE = re.compile(r'timetable_train_type">［([^］]+)］')
DEST_RE = re.compile(r'timetable_station_name">([^<]+)<')
ROW_RE = re.compile(r'<tr class="t_bd[^"]*">\s*<td>([^<]+)</td>\s*<td>(.*?)</td>', re.S)


def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        with open(path, encoding="utf-8") as f:
            return f.read()
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as res:
                body = res.read().decode("utf-8")
            break
        except OSError:
            if attempt == 2:
                raise
            time.sleep(3)
    with open(path, "w", encoding="utf-8") as f:
        f.write(body)
    time.sleep(0.5)
    return body


def service_time(hm):
    """'00:12' -> '24:12'。午前4時より前は前の日のダイヤに入れる"""
    h, m = map(int, hm.split(":"))
    if h < 4:
        h += 24
    return f"{h}:{m:02d}"


def stops(page):
    out = {}
    for name, cell in ROW_RE.findall(page):
        times = re.findall(r"(\d{2}:\d{2})", cell)
        labels = re.findall(r"(到着|出発)", cell)
        out[name.strip()] = dict(zip(labels, times))
    return out


def collect(cache):
    result, skipped = {}, []
    for (direction, day), (page_name, board, alight) in PAGES.items():
        board_page = fetch(f"{BASE}/station/html/{page_name}.html", os.path.join(cache, page_name + ".html"))
        links = LINK_RE.findall(board_page)
        if not links:
            sys.exit(f"{page_name}: 列車が1本も見つからない。ページの作りが変わったかもしれない")
        trains = []
        for i, (href, inner) in enumerate(links, 1):
            href = html.unescape(href)
            q = urllib.parse.parse_qs(urllib.parse.urlparse(href).query)
            tx, dw, tm = q["TX"][0], q["DW"][0], q["TM"][0]
            ttype = TYPE_RE.search(inner).group(1)
            dest = DEST_RE.search(inner).group(1).strip()
            page = fetch(BASE + urllib.parse.quote(href, safe="/?&="), os.path.join(cache, f"{page_name}_{tx}_{dw}_{tm}.html"))
            st = stops(page)
            dep = f"{tm[:2]}:{tm[2:]}"
            if st.get(board, {}).get("出発") != dep:
                sys.exit(f"{page_name} {dep} {ttype}: 駅時刻表と一列車時刻表の発車時刻が合わない {st.get(board)}")
            arr = st.get(alight, {}).get("到着")
            if arr is None:
                skipped.append(f"{COMMENT[direction]} {day} {dep} {ttype} {dest}行き")
                continue
            trains.append([service_time(dep), service_time(arr), ttype, dest])
            if i % 50 == 0 or i == len(links):
                print(f"{page_name} {i}/{len(links)}", flush=True)
        trains.sort(key=lambda t: tuple(map(int, t[0].split(":"))))
        result.setdefault(direction, {})[day] = trains
    return result, skipped


def write(result):
    today = datetime.date.today().isoformat()
    lines = [
        "// tools/update_trains.py が阪急電鉄の駅時刻表と一列車時刻表から作ったもの。手で直さない",
        "// [発車, 到着, 種別, 行先]。0時台は前の日のダイヤに入れて 24:xx と書く",
        "const TRAINS = {",
        f'  fetched: "{today}",',
    ]
    for direction in ("up", "down"):
        lines.append(f"  // {COMMENT[direction]}")
        lines.append(f"  {direction}: {{")
        for day in ("weekday", "holiday"):
            lines.append(f"    {day}: [")
            for t in result[direction][day]:
                lines.append("      " + json.dumps(t, ensure_ascii=False).replace('","', '", "') + ",")
            lines.append("    ],")
        lines.append("  },")
    lines.append("};")
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", help="取ったページを置くフォルダ（なければ一時フォルダ）")
    args = ap.parse_args()
    cache = args.cache or tempfile.mkdtemp(prefix="hankyu-")
    os.makedirs(cache, exist_ok=True)
    result, skipped = collect(cache)
    write(result)
    for direction, days in result.items():
        for day, trains in days.items():
            print(f"{COMMENT[direction]} {day}: {len(trains)}本 {trains[0][0]}〜{trains[-1][0]}")
    if skipped:
        print("目的の駅まで行かないので外した列車:")
        print("\n".join("  " + s for s in skipped))
    print(f"書き出し: {os.path.normpath(OUT)}")


if __name__ == "__main__":
    main()
