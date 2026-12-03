"""Build the archived USGS MRDS China layer. See inputs/minerals-sources.md."""
import argparse
import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "scripts" / "inputs" / "minerals-mrds.csv"
FIELDS = ["dep_id", "site_name", "longitude", "latitude", "commodity", "dev_stat", "source_state"]
STATUS = {
    "Producer": ("历史矿山", "原报告记载时在产"),
    "Past Producer": ("历史矿山", "原报告记载时曾产"),
    "Prospect": ("勘探地", "原报告记载为勘探地"),
    "Occurrence": ("矿点", "原报告记载为矿产发现点"),
    "Unknown": ("矿产记录", ""),
}
COMMODITIES = {
    "Iron":"铁", "Copper":"铜", "Manganese":"锰", "Gold":"金", "Phosphorus-Phosphates":"磷矿",
    "Zinc":"锌", "Lead":"铅", "Aluminum":"铝", "Tungsten":"钨", "Molybdenum":"钼",
    "Boron-Borates":"硼／硼酸盐", "Titanium":"钛", "Chromium":"铬", "Tin":"锡", "Antimony":"锑",
    "Silver":"银", "Graphite":"石墨", "Zirconium":"锆", "Nickel":"镍", "Vanadium":"钒",
    "Bismuth":"铋", "Ferrochrome":"铬铁", "REE":"稀土元素", "Cobalt":"钴", "Palladium":"钯",
    "Lithium":"锂", "Platinum":"铂", "Potassium":"钾", "Halite":"石盐", "Fluorine-Fluorite":"萤石",
    "Sulfur":"硫", "Tantalum":"钽", "Gypsum-Anhydrite":"石膏／硬石膏", "Magnesite":"菱镁矿",
    "Sodium":"钠", "Beryllium":"铍", "Kaolin":"高岭土", "Bromine":"溴", "Mercury":"汞",
    "Indium":"铟", "Iridium":"铱", "Tellurium":"碲", "Sodium Sulfate":"硫酸钠",
    "Niobium (Columbium)":"铌", "Bentonite":"膨润土", "Rubidium":"铷", "Gemstone":"宝石",
    "Cadmium":"镉", "Cesium":"铯", "Rhenium":"铼", "Barium-Barite":"重晶石", "Asbestos":"石棉",
    "PGE":"铂族元素", "Osmium":"锇", "Rhodium":"铑", "Iodine":"碘", "Kyanite":"蓝晶石",
    "Wollastonite":"硅灰石", "Garnet":"石榴子石", "Mica":"云母", "Quartz":"石英",
    "Arsenic":"砷", "Strontium":"锶",
}
NAMES = {
    "10021654":"柿竹园", "10085044":"白云鄂博矿", "10158795":"个旧锡矿区",
    "10158854":"灵宝金矿", "10158949":"弓长岭铁矿", "10182935":"大冶铁矿区",
    "10183407":"德兴铜矿", "10255716":"铜绿山铜矿", "10280963":"铜官山铜矿",
    "10288276":"柿竹园多金属矿", "10304802":"金堆城钼矿", "10305008":"攀枝花钛磁铁矿区",
}
EXCLUDED = re.compile(r"uranium|thorium|coal|petroleum|natural gas|铀|钍", re.I)
SOURCE = {
    "id": "usgs-mrds",
    "name": "美国地质调查局 · Mineral Resources Data System",
    "url": "https://www.usgs.gov/publications/mineral-resources-data-system-mrds",
    "note": "历史地质记录，2011 年停止系统更新。图层选取 country=China、有矿种的非能源矿山、勘探地和矿点。坐标与勘采状态来自各期原始报告，位置精度不一。不同记录可能描述同一矿区，数量按报告编号统计。未提供全国完整矿山清单、现有产量或在产判断。",
}


def refresh_snapshot(path):
    """Extract from the original worldwide mrds.csv when supplied."""
    rows = []
    with path.open(encoding="utf-8-sig", newline="") as src:
        for r in csv.DictReader(src):
            if r["country"] != "China" or r["dev_stat"] == "Plant":
                continue
            commodities = [", ".join(filter(None, (s.strip() for s in r[k].split(","))))
                           for k in ("commod1", "commod2")]
            commodity = "; ".join(filter(None, commodities))
            if not commodity or EXCLUDED.search(r["site_name"] + " " + commodity):
                continue
            try:
                lat, lon = float(r["latitude"]), float(r["longitude"])
            except ValueError:
                continue
            if not (16 <= lat < 54 and 72 <= lon < 136):
                continue
            status = r["dev_stat"] if r["dev_stat"] in STATUS else "Unknown"
            rows.append([r["dep_id"], r["site_name"], round(lon,4), round(lat,4),
                         commodity, status, r["state"]])
    rows.sort(key=lambda r: int(r[0]))
    if not rows:
        raise ValueError("No MRDS records matched. Check the input country and column names.")
    with SNAPSHOT.open("w", encoding="utf-8", newline="") as target:
        writer = csv.writer(target, lineterminator="\n")
        writer.writerow(FIELDS)
        writer.writerows(rows)


def make_record(r):
    code = r["dep_id"]
    labels = [COMMODITIES[s] for s in re.split(r"[,;] *", r["commodity"]) if s in COMMODITIES]
    if not labels:
        raise ValueError(f"No recognized commodity in MRDS {code}: {r['commodity']}")
    kind, status = STATUS[r["dev_stat"]]
    original = r["site_name"].strip()
    name = NAMES.get(code, original)
    if not original or original.lower() in ("unknown", "unnamed", "no name"):
        name = f"未具名{labels[0]}矿记录 {code}"
    return {
        "id": "mine-mrds-" + code, "type": "mine", "name": name, "en": original,
        "category": kind, "commodity": "、".join(dict.fromkeys(labels)), "status": status,
        "lat": float(r["latitude"]), "lon": float(r["longitude"]), "sourceId": SOURCE["id"],
        "recordUrl": "https://mrdata.usgs.gov/mrds/show-mrds.php?dep_id=" + code,
        "note": "历史报告点位；同一矿区可有多份报告。"
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mrds-csv", type=Path, help="refresh the input from the original worldwide USGS CSV")
    args = parser.parse_args()
    if args.mrds_csv:
        refresh_snapshot(args.mrds_csv)
    with SNAPSHOT.open(encoding="utf-8", newline="") as src:
        items = [make_record(r) for r in csv.DictReader(src)]
    if len({r["id"] for r in items}) != len(items):
        raise ValueError("Duplicate USGS deposit ID")
    payload = {"items": items, "sources": [SOURCE]}
    output = ROOT / "dist" / "data" / "minerals.js"
    output.write_text("window.CIV_MINERALS=" + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"{len(items)} archived MRDS reports")


if __name__ == "__main__":
    main()
