"""Build 2015 estimated functional urban areas from original GHS-FUA polygons."""
import argparse
import base64
import csv
import gzip
import hashlib
import json
import math
import sqlite3
import struct
import tempfile
import zipfile
from collections import Counter
from pathlib import Path

from build_geo import project

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "scripts" / "inputs"
SNAPSHOT = INPUT / "metros-ghsl-2015.json.gz"
LABELS = INPUT / "metros-labels.tsv"
DATASET = "GHS_FUA_UCDB2015_GLOBE_R2019A_54009_1K_V1_0"
ARCHIVE_SHA = "d54de59b82b8c4d64a710f90ccd554975a3be92233f14115ac154094c3549979"
DATABASE_SHA = "9934364827132232df67e8984768fb30865a846f5a786db999d49fc37fb7698d"
COUNTRIES = {"CHN":1539, "HKG":3, "MAC":2, "TWN":11}
SPECIAL_PROVINCES = {"HKG":"810000", "MAC":"820000", "TWN":"710000"}
SOURCE = {
    "id":"ghsl-fua-2015", "name":"欧盟联合研究中心、OECD · GHS-FUA R2019A",
    "url":"https://human-settlement.emergency.copernicus.eu/ghs_fua.php",
    "note":"2015 年模型功能都市区，2019 年发布。根据到城市核心的通达时间、核心面积、当地人口及人均 GDP 估计外围范围。人口由 GHS-POP 推算。腹地人口为居住人口；本来源未提供逐人通勤调查或通勤客流。原始分辨率 1 千米。"
}
METRICS = {
    "population":{"label":"都市区人口","unit":"人"},
    "corePopulation":{"label":"城市核心人口","unit":"人"},
    "zonePopulation":{"label":"腹地居住人口","unit":"人"},
    "area":{"label":"都市区面积","unit":"km²"},
    "coreArea":{"label":"核心面积","unit":"km²"},
    "zoneArea":{"label":"腹地面积","unit":"km²"},
    "centres":{"label":"城市核心数","unit":"个"},
}
FIELDS = ["eFUA_ID", "eFUA_name", "Cntry_ISO", "Commuting", "UC_num", "UC_IDs",
          "FUA_area", "UC_area", "FUA_p_2015", "UC_p_2015", "Com_p_2015", "geom"]


def refresh(path):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != ARCHIVE_SHA:
        raise ValueError("Unexpected R2019A source ZIP checksum")
    with zipfile.ZipFile(path) as archive:
        database = archive.read(DATASET + ".gpkg")
    if hashlib.sha256(database).hexdigest() != DATABASE_SHA:
        raise ValueError("Unexpected source GeoPackage checksum")
    with tempfile.TemporaryDirectory() as directory:
        gpkg = Path(directory) / "fua.gpkg"
        gpkg.write_bytes(database)
        with sqlite3.connect(gpkg) as db:
            sql = ("SELECT " + ",".join(FIELDS) + " FROM " + DATASET +
                   " WHERE Cntry_ISO IN ('CHN','HKG','MAC','TWN') ORDER BY eFUA_ID")
            rows = [[*r[:-1], base64.b64encode(r[-1]).decode("ascii")] for r in db.execute(sql)]
    encoded = json.dumps(rows, ensure_ascii=False, separators=(",",":")).encode()
    SNAPSHOT.write_bytes(gzip.compress(encoded, compresslevel=9, mtime=0))


def read_polygons(encoded):
    data = base64.b64decode(encoded)
    assert data[:2] == b"GP" and data[3] == 3
    pos = 40  # 8-byte GeoPackage header and XY envelope (four doubles)
    def take(fmt):
        nonlocal pos
        size = struct.calcsize("<" + fmt)
        values = struct.unpack_from("<" + fmt, data, pos)
        pos += size
        return values
    order, kind, count = take("BII")
    assert order == 1 and kind == 6
    polygons = []
    for _ in range(count):
        order, kind, ring_count = take("BII")
        assert order == 1 and kind == 3
        polygon = []
        for _ in range(ring_count):
            vertices, = take("I")
            flat = take(f"{2*vertices}d")
            ring = list(zip(flat[::2], flat[1::2]))
            assert ring[0] == ring[-1] and len(ring) >= 4
            polygon.append(ring)
        polygons.append(polygon)
    assert pos == len(data)
    return polygons


def area(ring):
    return abs(sum(x1*y2 - x2*y1 for (x1,y1),(x2,y2) in zip(ring,ring[1:]))) / 2


def polygon_area(polygon):
    return area(polygon[0]) - sum(area(ring) for ring in polygon[1:])


def interior_point(polygon):
    vertices = polygon[0]
    ys = sorted(set(y for _,y in vertices))
    middle = (ys[-1] + ys[0]) / 2
    levels = sorted(((a+b)/2 for a,b in zip(ys,ys[1:])), key=lambda y:abs(y-middle))
    for y in levels:
        xs = sorted(x1+(x2-x1)*(y-y1)/(y2-y1) for ring in polygon
                    for (x1,y1),(x2,y2) in zip(ring,ring[1:]) if (y1>y) != (y2>y))
        if len(xs) >= 2:
            span = max(zip(xs[::2],xs[1::2]), key=lambda s:s[1]-s[0])
            if span[1] > span[0]:
                return (span[0]+span[1])/2, y
    raise ValueError("Could not locate point on polygon surface")


def lonlat(x, y):
    radius = 6378137
    angle = math.asin(y / (math.sqrt(2) * radius))
    lat = math.asin((2*angle+math.sin(2*angle))/math.pi)
    lon = math.pi*x / (2*math.sqrt(2)*radius*math.cos(angle))
    return [round(math.degrees(lon),5), round(math.degrees(lat),5)]


def bbox(ring):
    return (min(p[0] for p in ring), min(p[1] for p in ring),
            max(p[0] for p in ring), max(p[1] for p in ring))


def inside(x, y, ring):
    return sum(x < x1+(x2-x1)*(y-y1)/(y2-y1) for (x1,y1),(x2,y2) in zip(ring,ring[1:])
               if (y1>y) != (y2>y)) % 2


def province_locator():
    src = (ROOT / "dist" / "data" / "geo.js").read_text(encoding="utf-8")
    geo, _ = json.JSONDecoder().raw_decode(src.split("window.CIV_GEO=",1)[1])
    boundaries = [(p["code"], bbox(r), r) for p in geo["provinces"] for r in p["rings"]]
    def locate(lon, lat, country):
        if country in SPECIAL_PROVINCES:
            return SPECIAL_PROVINCES[country]
        x,y = project(lon,lat)
        for code,(left,low,right,high),ring in boundaries:
            if left <= x <= right and low <= y <= high and inside(x,y,ring):
                return code
        cell = min(geo["cells"], key=lambda r:(x-r[0])**2+(y-r[1])**2)
        return cell[2]
    return locate


def make_row(data, locate, labels):
    r = dict(zip(FIELDS, data, strict=True))
    polys = read_polygons(r["geom"])
    lon,lat = lonlat(*interior_point(max(polys, key=polygon_area)))
    raw_area = sum(polygon_area(p) for p in polys)/1e6
    assert abs(raw_area-r["FUA_area"]) < 1e-5, (r["eFUA_ID"],raw_area,r["FUA_area"])
    assert abs(r["FUA_p_2015"]-r["UC_p_2015"]-r["Com_p_2015"]) < 1e-5
    assert r["UC_area"] <= r["FUA_area"]
    ident = int(r["eFUA_ID"])
    label = labels.get(ident, {})
    return {
        "id":"fua-"+str(ident), "code":ident, "name":label.get("name", r["eFUA_name"]),
        "nearbyName":label.get("nearbyName") or None, "nearbyId":label.get("nearbyId") or None,
        "en":r["eFUA_name"], "provinceId":locate(lon,lat,r["Cntry_ISO"]), "lon":lon, "lat":lat,
        "countryCode":r["Cntry_ISO"], "year":2015, "sourceId":SOURCE["id"],
        "population":round(r["FUA_p_2015"]), "corePopulation":round(r["UC_p_2015"]),
        "zonePopulation":round(r["Com_p_2015"]), "area":int(r["FUA_area"]), "coreArea":int(r["UC_area"]),
        "zoneArea":int(r["FUA_area"]-r["UC_area"]), "centres":int(r["UC_num"]),
        "coreIds":[int(k) for k in r["UC_IDs"].split(";") if k],
        "hasZone":bool(r["Commuting"]),
        "rings":[[lonlat(x,y) for x,y in ring] for p in polys for ring in p],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-zip", type=Path, help="re-extract the exact official release ZIP")
    args = parser.parse_args()
    if args.source_zip:
        refresh(args.source_zip)
    labels = {}
    if LABELS.exists():
        with LABELS.open(encoding="utf-8",newline="") as src:
            labels = {int(r["eFUA_ID"]):r for r in csv.DictReader(src,delimiter="\t")}
    with gzip.open(SNAPSHOT, "rt", encoding="utf-8") as src:
        raw = json.load(src)
    locate = province_locator()
    rows = [make_row(r,locate,labels) for r in raw]
    assert Counter(r["countryCode"] for r in rows) == COUNTRIES and len({r["id"] for r in rows}) == len(rows)
    assert sum(r["area"] for r in rows) == 392596 and sum(r["hasZone"] for r in rows) == 1534
    assert all(73 < r["lon"] < 136 and 17 < r["lat"] < 54 for r in rows)
    payload = {"year":2015,"rows":rows,"metrics":METRICS,"sources":[SOURCE]}
    out = ROOT / "dist" / "data" / "metros.js"
    out.write_text("window.CIV_METROS="+json.dumps(payload,ensure_ascii=False,separators=(",",":"))+";\n",encoding="utf-8")
    print(f"{len(rows)} eFUAs, {sum(len(r['rings']) for r in rows)} geographic rings")


if __name__ == "__main__":
    main()
