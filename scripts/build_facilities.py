"""Build the map catalogue from the checked-in, dated extracts in facility-data/."""
import csv
import json
import argparse
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "scripts" / "facility-data"
FUEL = {"Coal":"煤炭", "Gas":"天然气", "Oil":"石油", "Hydro":"水电", "Wind":"风电",
        "Solar":"太阳能", "Nuclear":"核能", "Geothermal":"地热"}
CHINESE_NAMES = {
    "Three Gorges Dam":"三峡水电站", "Baihetan Dam":"白鹤滩水电站",
    "Xiluodu":"溪洛渡水电站", "Xiangjiaba":"向家坝水电站", "Longtan":"龙滩水电站",
    "Nuozhadu":"糯扎渡水电站", "Jinping II":"锦屏二级水电站", "Ahai":"阿海水电站",
    "Waigaoqiao power station":"外高桥电厂", "Datang Tuoketuo power station":"托克托电厂",
}
SOURCES = [
    {"id":"wri-gppd", "name":"WRI · 全球电厂数据库 v1.3.0",
     "url":"https://datasets.wri.org/datasets/global-power-plant-database",
     "note":"Global Energy Observatory、Google、KTH、WRI 等，2021 年版，CC BY 4.0。选取 country=CHN 的全部记录。数据库列示装机与主燃料，未给这批容量的统一观测年。目录可能遗漏电厂或沿用早期容量；合计只代表目录样本。"},
    {"id":"caac-2024", "name":"中国民航局 · 2024 年全国民用运输机场吞吐量排名",
     "url":"https://www.caac.gov.cn/XXGK/XXGK/TJSJ/202503/t20250314_226932.html",
     "note":"2024 日历年，内地 263 条运输机场生产记录；旅客为人次、货邮为吨、起降为架次。空白按缺项保留，点位单独匹配。"},
    {"id":"ourairports", "name":"OurAirports · 机场地点", "url":"https://ourairports.com/data/",
     "note":"公有领域。用民用机场的 IATA 代码关联 WGS84 代表坐标，机场名称使用民航局统计期名称。"},
    {"id":"airportsdata", "name":"Airportsdata · 机场地点补充",
     "url":"https://github.com/mborsetti/airportsdata", "note":"按 IATA 代码关联机场代表点。"},
    {"id":"tmc-airports", "name":"TMC Dataset · 机场中文名称和航站楼位置",
     "url":"https://github.com/Timeon1/TMC_Dataset", "note":"匹配机场名称与 IATA。两处机场以航站楼代表点显示（MIT）。"},
    {"id":"mot-ports-2024", "name":"交通运输部 · 2024 年港口货物、集装箱吞吐量",
     "url":"https://xxgk.mot.gov.cn/jigou/zhghs/202503/t20250326_4165984.html",
     "note":"纳入原表具名主要港口及直辖市单列分项，保留沿海、内河统计范围；多港区以一处港区或城市为代表。表内省合计和全国合计未重复计入；空格或低于报告精度的单元格以缺项显示。"},
    {"id":"unlocode", "name":"UNECE · UN/LOCODE 贸易运输地点",
     "url":"https://unece.org/trade/cefact/unlocode-code-list-country-and-territory",
     "note":"港区或城市代表点，原始坐标精度为分。UN/LOCODE 源表由 DataHub 整理。"},
    {"id":"port-gazetteers", "name":"GeoNames 与 UNGEGN · 港口城市代表点",
     "url":"https://ungegn.un.org/dashboard/", "note":"缺少适用港区代表坐标时采用已注明的城市参考点。"},
    {"id":"air-routes-2014", "name":"OpenFlights / Airline Route Mapper · 历史直达航线",
     "url":"https://openflights.org/data", "note":"2014 年 6 月停更；筛选两个端点均出现在本次民用机场目录、零经停、非代码共享的记录。合并往返、统计不同运营航司。此表记录有无航线，不提供班次、运量或当前时刻表；同码迁建机场用现目录点显示。航线摘录依据 ODbL 1.0 发布。"},
]

def read(filename):
    with (INPUT / filename).open(encoding="utf-8", newline="") as src:
        return list(csv.DictReader(src))


def write_rows(filename, fields, rows):
    with (INPUT / filename).open("w", encoding="utf-8", newline="") as target:
        writer = csv.writer(target, lineterminator="\n")
        writer.writerow(fields)
        writer.writerows(rows)


def extract_plants(path):
    original_fields = ("gppd_idnr", "name", "capacity_mw", "latitude", "longitude",
                       "primary_fuel", "commissioning_year", "source")
    with path.open(encoding="utf-8-sig", newline="") as src:
        rows = [[r[key] for key in original_fields] for r in csv.DictReader(src)
                if r["country"] == "CHN"]
    if len(rows) != 4235:
        raise ValueError("Expected 4235 CHN records from the documented WRI snapshot.")
    write_rows("power-plants.csv", ("wriId", "name", "capacityMW", "lat", "lon",
               "fuel", "commissioned", "provider"), sorted(rows))


def extract_routes(path):
    codes = {r["iata"] for r in read("airport-traffic.csv") if r["iata"]}
    pairs = defaultdict(set)
    with path.open(encoding="utf-8", newline="") as src:
        for carrier, _, origin, _, dest, _, share, stops, _ in csv.reader(src):
            if (origin != dest and origin in codes and dest in codes and stops == "0"
                    and not share and carrier and carrier != r"\N"):
                pairs[tuple(sorted((origin, dest)))].add(carrier)
    if len(pairs) != 1357:
        raise ValueError("Expected 1357 direct airport pairs from the documented 2014 snapshot.")
    write_rows("air-routes-2014.csv", ("iataA", "iataB", "operatingAirlines"),
               [(a, b, " ".join(sorted(carriers))) for (a,b),carriers in sorted(pairs.items())])

def number(value):
    if value == "":
        return None
    n = float(value)
    return int(n) if n.is_integer() else n

def make_plant(r):
    english = r["name"]
    row = dict(id="power-"+r["wriId"], name=CHINESE_NAMES.get(english, english), type="power",
               capacityMW=number(r["capacityMW"]), fuel=FUEL[r["fuel"]], lat=float(r["lat"]),
               lon=float(r["lon"]), sourceId="wri-gppd", year=2021, provider=r["provider"])
    if row["name"] != english:
        row["en"] = english
    if r["commissioned"]:
        row["commissioned"] = number(r["commissioned"])
    return row

def make_airport(r):
    code = r["iata"]
    row = dict(id="airport-"+(code or "sansha-yongxing"), name=r["name"].replace("/", "")+"机场",
               type="airport", year=2024, sourceId="caac-2024", sources=["tmc-airports"])
    for key in ("passengers","cargoTonnes","movements"):
        if r[key] != "":
            row[key] = number(r[key])
    if code:
        row["iata"] = code
    if r["lat"]:
        row["lat"],row["lon"] = float(r["lat"]),float(r["lon"])
        dataset,location_id = r["coordinateId"].split(":")
        if dataset == "oa":
            row["sources"].append("ourairports")
            row["coordinateUrl"] = "https://ourairports.com/airports/"+location_id+"/"
        elif dataset == "airportsdata":
            row["sources"].append("airportsdata")
        else:
            row["coordinateNote"] = "航站楼代表位置"
    else:
        row["coordinateNote"] = "民航统计有记录，未匹配可核对的地点坐标。"
    return row

def make_port(r):
    key = r["coordinateId"]
    group = "沿海" if r["area"] == "coast" else "内河"
    suffix = "" if "（" in r["name"] else "港"
    cargo = number(r["cargoWanTonnes"])
    row = dict(id="port-"+r["area"]+"-"+key.split(":")[1], name=r["name"]+suffix, type="port",
               area=group, year=2024, sourceId="mot-ports-2024", cargoWanTonnes=cargo,
               cargoTonnes=cargo*10000, lat=float(r["lat"]),lon=float(r["lon"]),
               coordinateNote=group+"统计分项，图示为港区或城市代表点。")
    row["sources"] = ["unlocode" if key.startswith("un:") else "port-gazetteers"]
    row["coordinateId"] = key
    if key.startswith("gn:"):
        row["coordinateUrl"] = "https://www.geonames.org/"+key.split(":")[1]
    if key.startswith("ungegn:"):
        row["coordinateUrl"] = "https://ungegn.un.org/dashboard/cities/details?id="+key.split(":")[1]
    for name in ("foreignWanTonnes","containersWanTEU"):
        if r[name] != "":
            row[name] = number(r[name])
    return row

def build():
    power = [make_plant(r) for r in read("power-plants.csv")]
    airports = [make_airport(r) for r in read("airport-traffic.csv")]
    ports = [make_port(r) for r in read("port-traffic.csv")]
    routes = [{"from":"airport-"+r["iataA"], "to":"airport-"+r["iataB"],
               "carriers":len(r["operatingAirlines"].split())} for r in read("air-routes-2014.csv")]
    items = power+[r for r in airports if "lat" in r]+ports
    ids = {r["id"] for r in items}
    assert len(items) == len(ids) and len(airports)==263 and len(ports)==65 and len(power)==4235
    assert len(airports) - sum("lat" in r for r in airports) == 1
    assert sum(r["area"] == "沿海" for r in ports) == 24
    assert len({(r["from"], r["to"]) for r in routes}) == len(routes) == 1357
    assert all(route["from"] in ids and route["to"] in ids for route in routes)
    assert all(73 < r["lon"] < 136 and 16 < r["lat"] < 54 for r in items)
    assert sum(r.get("passengers",0) for r in airports)==1459517710
    assert sum(r["movements"] for r in airports)==12400484
    assert abs(sum(r.get("cargoTonnes",0) for r in airports)-20061909.5) < 1
    assert abs(sum(r["capacityMW"] for r in power)-1415067.38) < .001
    payload = {"items":items,"unmappedAirports":[r for r in airports if "lat" not in r],
               "routes":routes,"routeYear":2014, "sources":SOURCES}
    target = ROOT / "dist" / "data" / "facilities.js"
    target.write_text("window.CIV_FACILITIES="+json.dumps(payload,ensure_ascii=False,separators=(",",":"))+";\n",encoding="utf-8")
    print(f"{len(power)} plants, {len(airports)} airports, {len(ports)} port areas, {len(routes)} historical route pairs")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wri-csv", type=Path, help="refresh power-plants.csv from the original worldwide WRI file")
    parser.add_argument("--routes-dat", type=Path, help="refresh historical air routes from the worldwide OpenFlights file")
    args = parser.parse_args()
    if args.wri_csv:
        extract_plants(args.wri_csv)
    if args.routes_dat:
        extract_routes(args.routes_dat)
    build()
