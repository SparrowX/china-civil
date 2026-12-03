"""Rebuild the CEADs province-to-province product estimates (Python 3 + openpyxl).

    python scripts/build_trade_value.py --cache /path/to/workbooks

The cache can contain original MRIO2018.xlsx and MRIO2020.xlsx files. Missing
workbooks are downloaded from the Figshare deposit and checked by SHA-256.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import shutil
import tempfile
import urllib.request

SOURCE_FILES = {
    2018: ("57245021", "8b5fa244568daeb57630565e8ee3a28a71e0f5ca7c9c54e818ae302d2dca70eb"),
    2020: ("57245024", "c9cc41c6af2c30394b0e6950431b7ddf31dd9c6cadf0e20f4159d90586e3a726"),
}
PROVINCES = dict(zip(
    "北京 天津 河北 山西 内蒙 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆".split(),
    "11 12 13 14 15 21 22 23 31 32 33 34 35 36 37 41 42 43 44 45 46 50 51 52 53 54 61 62 63 64 65".split(),
))
N = len(PROVINCES)
INDUSTRIES = 42
PRODUCTS = 23
FINAL_CODES = ("FU101", "FU102", "FU103", "FU201", "FU202")
FINAL_START = 3 + N * INDUSTRIES + 1
EXPORT = FINAL_START + N * len(FINAL_CODES)
SOURCES = [
    {"id": "ceads-mrio-2018-2020", "title": "Li 等 · CEADs 中国省级区域间投入产出数据库（2018、2020）",
     "url": "https://doi.org/10.6084/m9.figshare.29927291", "license": "CC BY 4.0",
     "licenseUrl": "https://creativecommons.org/licenses/by/4.0/"},
    {"id": "ceads-mrio-method", "title": "Li 等 · 中国省级区域间投入产出表的编制方法",
     "url": "https://doi.org/10.1038/s41597-025-06543-y"},
]
METHODOLOGY = (
    "CEADs 区域间投入产出表估算中国大陆 31 个省级地区之间的商品供给与使用，单位为当年人民币亿元。"
    "供给端选取原表 01–23 部门，涵盖农林牧渔产品和配套服务、采矿、制造及废品废料。剔除维修、公用事业、建筑和其他服务供给。"
    "中间使用汇总目的地全部 42 个部门的投入。最终使用含城乡居民消费、政府消费、固定资本形成和存货增加，保留负值。"
    "排除省内交易和进出口。双向走廊为两个方向的金额之和，货物实运吨数须另查运输统计。"
)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as data:
        for chunk in iter(lambda: data.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def workbook(year, cache):
    file_id, expected = SOURCE_FILES[year]
    path = cache / f"MRIO{year}.xlsx"
    if path.is_file():
        require(sha256(path) == expected, f"Unexpected SHA-256: {path}")
        return path
    cache.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=cache) as tmp:
        downloaded = Path(tmp) / path.name
        url = f"https://ndownloader.figshare.com/files/{file_id}"
        with urllib.request.urlopen(url, timeout=300) as response, downloaded.open("wb") as dest:
            shutil.copyfileobj(response, dest)
        require(sha256(downloaded) == expected, f"Unexpected SHA-256 from {url}")
        downloaded.replace(path)
    return path


def amount(hundreds):
    # One unit in the integer accumulator is 100 yuan = one millionth of 亿元.
    return hundreds / 1_000_000


def group(index):
    if index == 0:
        return "农林牧渔"
    if index < 5:
        return "采矿"
    if index < 22:
        return "制造"
    return "废品废料"


def read_matrix(path, year):
    from openpyxl import load_workbook

    book = load_workbook(path, read_only=True, data_only=True)
    try:
        rows = book[f"Table_{year}"].iter_rows(max_row=4 + N * INDUSTRIES,
                                                max_col=EXPORT + 2, values_only=True)
        title, provinces, labels, codes = (next(rows) for _ in range(4))
        require(str(year) in title[0] and labels[1] == "单位：万元", "Unexpected workbook year or unit")
        require(labels[FINAL_START - 1] == "中间使用合计" and codes[EXPORT:EXPORT + 2] == ("EX", "TFU"),
                "Unexpected intermediate or export columns")
        names = labels[3:3 + INDUSTRIES]
        sector_codes = tuple(f"{i:02d}" for i in range(1, INDUSTRIES + 1))
        ids = []
        for d in range(N):
            first = 3 + d * INDUSTRIES
            final = FINAL_START + d * len(FINAL_CODES)
            name = provinces[first]
            require(name in PROVINCES and provinces[final].replace("内蒙古", "内蒙") == name, "Destination province order changed")
            require(codes[first:first + INDUSTRIES] == sector_codes and labels[first:first + INDUSTRIES] == names,
                    f"Unexpected industry order in {name}")
            require(codes[final:final + len(FINAL_CODES)] == FINAL_CODES, f"Unexpected final use types in {name}")
            ids.append(PROVINCES[name] + "0000")
        require(len(set(ids)) == N, "Duplicate destination province")

        # Hold sector contributions in original order, rounded once per OD, sector and use.
        matrix = [[[] for _ in ids] for _ in ids]
        for origin in range(N):
            for sector in range(INDUSTRIES):
                row = next(rows)
                if sector == 0:
                    require(PROVINCES[row[0]] + "0000" == ids[origin], "Supply/use provinces differ")
                require((row[1], row[2]) == (names[sector], sector_codes[sector]), "Unexpected supplying sector")
                if sector >= PRODUCTS:
                    continue
                intermediate_sums = []
                final_sums = []
                for dest in range(N):
                    a = 3 + dest * INDUSTRIES
                    b = FINAL_START + dest * len(FINAL_CODES)
                    mid = math.fsum(row[a:a + INDUSTRIES])
                    final = math.fsum(row[b:b + len(FINAL_CODES)])
                    intermediate_sums.append(mid)
                    final_sums.append(final)
                    if dest != origin:
                        matrix[origin][dest].append((round(mid * 100), round(final * 100)))
                # Reconcile all 31 destinations, including domestic use, to published row totals.
                require(math.isclose(math.fsum(intermediate_sums), row[FINAL_START - 1], abs_tol=0.01, rel_tol=1e-10),
                        f"{year} {ids[origin]} sector {sector + 1}: intermediate total mismatch")
                require(math.isclose(math.fsum(final_sums) + row[EXPORT], row[EXPORT + 1], abs_tol=0.01, rel_tol=1e-10),
                        f"{year} {ids[origin]} sector {sector + 1}: final total mismatch")
        sectors = [{"id": sector_codes[i], "name": names[i], "group": group(i)} for i in range(PRODUCTS)]
        return ids, sectors, matrix
    finally:
        book.close()


def build_year(year, cache):
    ids, sectors, matrix = read_matrix(workbook(year, cache), year)
    flows, corridors = [], []
    for i, origin in enumerate(ids):
        for j, dest in enumerate(ids):
            if i == j:
                continue
            cells = matrix[i][j]
            require(len(cells) == PRODUCTS, "Missing product sector")
            mid = sum(c[0] for c in cells)
            final = sum(c[1] for c in cells)
            flows.append({"origin": origin, "destination": dest, "intermediate": amount(mid),
                          "final": amount(final), "total": amount(mid + final),
                          "sectors": [[amount(m), amount(f)] for m, f in cells]})
            if i < j:
                reverse = matrix[j][i]
                products = [sum(outgoing) + sum(incoming) for outgoing, incoming in zip(cells, reverse)]
                top = sorted(range(PRODUCTS), key=products.__getitem__, reverse=True)[:3]
                mid_both = mid + sum(c[0] for c in reverse)
                final_both = final + sum(c[1] for c in reverse)
                require(sum(products) == mid_both + final_both, "Corridor sector total mismatch")
                corridors.append({"a": origin, "b": dest, "total": amount(sum(products)),
                                  "intermediate": amount(mid_both), "final": amount(final_both),
                                  "top": [{"id": sectors[s]["id"], "value": amount(products[s])} for s in top]})
    require(len(flows) == N * (N - 1) and len(corridors) == N * (N - 1) // 2, "Incomplete OD matrix")
    corridors.sort(key=lambda c: (-c["total"], c["a"], c["b"]))
    return sectors, {"flows": flows, "corridors": corridors, "sources": [s["id"] for s in SOURCES]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path.home() / ".cache" / "chinaciv" / "mrio")
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "dist/data/trade-value.js")
    args = parser.parse_args()
    years = {}
    sectors = None
    for year in SOURCE_FILES:
        actual, years[year] = build_year(year, args.cache)
        require(sectors is None or sectors == actual, "Sector definitions differ between years")
        sectors = actual
    output = {"year": max(years), "unit": "亿元", "sectors": sectors, "years": years,
              "methodology": METHODOLOGY, "sources": SOURCES}
    text = json.dumps(output, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    args.output.write_text("window.CIV_TRADE_VALUE=" + text + ";\n", encoding="utf-8")
    for year, data in years.items():
        print(year, len(data["flows"]), "OD,", len(data["corridors"]), "pairs; first:", data["corridors"][0])


if __name__ == "__main__":
    main()
