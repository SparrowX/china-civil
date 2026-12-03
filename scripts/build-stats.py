"""Build the offline 2024 snapshot from individually cited public observations.

Run from any directory with Python 3. Population is the administrative area's
year-end resident population in 10,000 people; GDP is current-price CNY 100m.
The provincial inputs reproduce 江苏统计年鉴 2025 附录 1-1, including the
national row. City coordinates mark a locality, not an administrative centroid.
"""
import json
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
observations = json.loads((ROOT / "scripts" / "statistical-observations.json").read_text())
sources = observations["sources"].copy()
year = 2024
prov_source = "prov-2024"
city_source = "cities-2024"

def sector_shares(values, total):
    return [round(100 * value / total, 1) for value in values]

provinces = []
for item in observations["provinces"]:
    row = dict(item, year=year, gdpYear=year, popYear=year,
               shares=sector_shares(item["sectorValues"], item["gdp"]),
               sources=[prov_source])
    if row["id"] == "000000":
        national = row
    else:
        provinces.append(row)

cities = []
for item in observations["cities"]:
    row = item.copy()
    url = row.pop("gazette")
    code = row["id"]
    gazette_id = "gazette-" + code
    hostname = urlsplit(url).hostname
    bulletin_title = row["name"] + "市 2024 年国民经济和社会发展统计公报"
    if code == "hangzhou":
        bulletin_title = "杭州市统计局 · 2024 年常住人口主要数据"
    elif not hostname.endswith(".gov.cn"):
        bulletin_title += "（转载）"
    sources.append({"id": gazette_id, "title": bulletin_title, "url": url})
    row["sources"] = [gazette_id]
    if row.pop("yearbookAggregate"):
        row["sources"].append(city_source)
    row["sources"].extend(row.pop("extra", []))
    geonames_id = row.pop("geoNamesId")
    if geonames_id:
        coordinate_source = "geonames-" + str(geonames_id)
        sources.append({"id": coordinate_source, "title": "GeoNames · " + row["name"] + "坐标（CC BY 4.0）",
                        "url": "https://www.geonames.org/" + str(geonames_id)})
    else:
        coordinate_source = "naturalearth-cities"
    row.update(year=year, gdpYear=year, popYear=year, coordinateSource=coordinate_source)
    cities.append(row)

keyset = {s["id"] for s in sources}
assert len(keyset) == len(sources) and all(s["url"].startswith("https://") for s in sources)
assert len(provinces) == 31 and len({p["id"] for p in provinces}) == 31
assert len({c["id"] for c in cities}) == len(cities)
assert len({c["provinceId"] for c in cities}) == 31
for row in provinces + cities:
    assert row["gdp"] > 0 and row["pop"] > 0 and set(row["sources"]) <= keyset, row["name"]
    assert len(row["shares"]) == 3 and abs(sum(row["shares"]) - 100) <= 0.25, row["name"]
for c in cities:
    assert 73 < c["lon"] < 135 and 18 < c["lat"] < 53 and c["coordinateSource"] in keyset, c["name"]
    assert c["district"] and c["description"] and c["specialty"]

data = {
    "year": year, "provinces": provinces, "cities": cities, "national": national, "sources": sources,
    "units": {"gdp":"亿元","pop":"万人","shares":"%","sectorValues":"亿元","gdpPerCapita":"元","urbanization":"%","disposableIncome":"元/人"},
    "methodology": "2024 年现价地区生产总值、年末常住人口。省级数据取自同一张年鉴表；城市数据覆盖地级或直辖市全域（含所辖县）。港澳台缺少同口径记录。地块继承所属省的指标，城市点定位城区。三次产业按增加值计，行业标签依据所引公报或专题材料手工编定。"
}
destination = ROOT / "dist" / "data" / "stats.js"
destination.parent.mkdir(parents=True, exist_ok=True)
destination.write_text("window.CIV_STATS=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
print(f"{len(provinces)} provinces, {len(cities)} cities, {len(sources)} cited sources")
