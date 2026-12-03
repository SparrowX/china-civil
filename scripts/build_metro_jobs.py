"""Rebuild 2020 census long-form estimates for the published 2015 eFUA footprints."""
import argparse
import base64
import csv
import gzip
import hashlib
import json
import math
import subprocess
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from build_geo import C, DEG, N, R, RHO0, ROOT
from build_metros import FIELDS, SNAPSHOT

WEIGHTS = ROOT / "scripts" / "inputs" / "metros-job-weights.json.gz"
PANEL = "census_county_2010-2020_v1.csv"
PANEL_SHA = "fad846ca900fc6c15c0c81d2217efef3e41ac2d1cec25c693c28d6959fba56a8"
REGIONS = {"HKG","MAC","TWN"}
METHOD = ("按2015年GHS-FUA范围估算2020年七普长表样本分布。将所有经核验的2020年1公里"
          "GHS-POP原像元按中心合计到5公里等积网格，不按都市区或国家底图先裁切。以5公里格中心确认"
          "县级普查面板区域和都市区归属，用全县（或可核对的合并县界）的有效居民格网人口作分母，"
          "按落入各圈的比例分配同地区七普行业、职业长表样本。不代表实有就业数、岗位地点或实际通勤。"
          "区位商分母取同口径全国长表份额。只对本地支持范围计算，覆盖率以同一圈2020栅格居住人口为分母。"
          "空间归属重叠、县样本或合并关系无法核对时不分配；港澳台缺少同口径七普长表。")
SOURCE = {"id":"metro-jobs-model","name":"七普县级长表 × GHS-POP 2020 × GHS-FUA 2015",
          "url":"https://github.com/leiii/census","note":METHOD}


def census_data():
    code = """
global.window=global;
require(process.argv[1]);
const c=CIV_CENSUS, take=r=>Object.fromEntries(['id','name','pop','industryTotal','occupationTotal','industryJobs','occupationJobs'].map(k=>[k,r[k]]));
process.stdout.write(JSON.stringify({counties:c.counties.map(take),national:take(c.national),industryNames:c.industryNames,occupationNames:c.occupationNames}));
"""
    output = subprocess.check_output(["node","-e",code,str(ROOT/"dist/data/census.js")],text=True)
    return json.loads(output)


def positives(cache):
    import numpy as np
    from pyproj import Transformer
    from rasterio.io import MemoryFile
    from rasterio.transform import xy
    # Albers kilometre coordinates align exactly with the map's 5 km lattice.
    # Padding covers county margins outside the map's 25 km hexagon mask.
    border = json.JSONDecoder().raw_decode((ROOT/"dist/data/geo.js").read_text().split("window.CIV_GEO=",1)[1])[0]
    x0,y0,x1,y1 = border["fullBounds"]
    x0,y0 = 5*math.floor(x0/5)-100, 5*math.floor(y0/5)-100
    width,height = math.ceil((x1+100-x0)/5), math.ceil((y1+100-y0)/5)
    grid = np.zeros(width*height,dtype=np.float64)
    to_geo = Transformer.from_crs("ESRI:54009","EPSG:4326",always_xy=True)
    pins = json.loads((ROOT/"scripts/ghsl-population-tiles.json").read_text())
    for name,digest in sorted(pins.items()):
        path = cache/name
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError("Unexpected GHS-POP tile hash: "+name)
        with zipfile.ZipFile(path) as z:
            with MemoryFile(z.read(name[:-4]+".tif")) as mem, mem.open() as image:
                data = image.read(1)
                rr,cc = np.nonzero(np.isfinite(data) & (data>0))
                if not len(rr):
                    continue
                east,north = xy(image.transform,rr,cc)
                lon,lat = to_geo.transform(east,north)
                rho = R*np.sqrt(C-2*N*np.sin(lat*DEG))/N
                angle = N*(lon-105)*DEG
                col = np.floor((rho*np.sin(angle)-x0)/5).astype(int)
                row = np.floor((rho*np.cos(angle)-RHO0-y0)/5).astype(int)
                has = (col>=0)&(col<width)&(row>=0)&(row<height)
                grid += np.bincount(row[has]*width+col[has],weights=data[rr[has],cc[has]],minlength=len(grid))
    counts = np.rint(grid).astype(np.int64)
    indices = np.flatnonzero(counts>0)
    x = x0 + (indices%width+.5)*5
    y = y0 + (indices//width+.5)*5
    rho = np.hypot(x,y+RHO0)
    lon = 105+np.arctan2(x,y+RHO0)/N/DEG
    lat = np.arcsin((C-(rho*N/R)**2)/(2*N))/DEG
    return counts[indices],lon,lat


def county_units(cache, census):
    import shapely
    path = cache/PANEL
    if hashlib.sha256(path.read_bytes()).hexdigest() != PANEL_SHA:
        raise ValueError("Unexpected county panel checksum")
    with path.open(encoding="utf-8-sig",newline="") as src:
        all_rows = [r for r in csv.DictReader(src) if r["county_code"]!="410725"]
    records = {r["id"]:r for r in census["counties"]}
    uses = Counter(code for r in all_rows for code in set(r["county_code"].split(";")))
    geometries, groups = [],[]
    for r in all_rows:
        codes = r["county_code"].split(";")
        unique = len(codes)==len(set(codes)) and all(uses[c]==1 and c in records for c in codes)
        single = len(codes)==1 and "+" not in r["county"]
        if unique and not single:
            reported = float(r["popu_2020"] or 0)
            matched = sum(records[c]["pop"]*10000 for c in codes)
            unique = reported>0 and abs(matched/reported-1)<.01
        g = shapely.from_wkt(r["coord"])
        geometries.append(g if g.is_valid else shapely.make_valid(g))
        groups.append(codes if unique else [])
    return geometries,groups


def classify(points, geometries):
    import numpy as np
    import shapely
    pi,gi = shapely.STRtree(geometries).query(points,predicate="within")
    hits = np.bincount(pi,minlength=len(points))
    output = np.full(len(points),-1,dtype=int)
    unique = hits[pi]==1
    output[pi[unique]] = gi[unique]
    return output


def refresh(cache,census):
    import numpy as np
    import shapely
    from pyproj import Transformer
    count,lon,lat = positives(cache)
    geometries,groups = county_units(cache,census)
    counties = classify(shapely.points(lon,lat),geometries)
    # Exact raw Mollweide polygons are used here, before display reprojection.
    with gzip.open(SNAPSHOT,"rt",encoding="utf-8") as src:
        raw = [dict(zip(FIELDS,r,strict=True)) for r in json.load(src)]
    boundaries = [shapely.from_wkb(base64.b64decode(r["geom"])[40:]) for r in raw]
    to_moll = Transformer.from_crs("EPSG:4326","ESRI:54009",always_xy=True)
    mx,my = to_moll.transform(lon,lat)
    fuas = classify(shapely.points(mx,my),boundaries)
    # These denominators include full county populations both inside and outside all eFUAs.
    in_county = counties>=0
    denominators = np.bincount(counties[in_county],weights=count[in_county],minlength=len(groups))
    in_fua = fuas>=0
    population = np.bincount(fuas[in_fua],weights=count[in_fua],minlength=len(raw))
    pixels = np.bincount(fuas[in_fua],minlength=len(raw))
    known_group = np.array([bool(g) for g in groups],dtype=bool)
    mainland = np.array([r["Cntry_ISO"] not in REGIONS for r in raw])
    accepted = in_county & in_fua & known_group[counties] & mainland[fuas]
    joint = defaultdict(Counter)
    for g,f,n in zip(counties[accepted],fuas[accepted],count[accepted]):
        joint[int(g)][int(raw[f]["eFUA_ID"])] += int(n)
    units = [[groups[g],int(denominators[g]),sorted(alloc.items())] for g,alloc in sorted(joint.items())]
    for _,total,pairs in units:
        assert total>0 and sum(value for _,value in pairs)<=total
    coverage = [[int(r["eFUA_ID"]),r["Cntry_ISO"],int(population[i]),int(pixels[i])] for i,r in enumerate(raw)]
    snapshot = {"units":units,"coverage":coverage}
    WEIGHTS.write_bytes(gzip.compress(json.dumps(snapshot,separators=(",",":")).encode(),mtime=0))


def sum_category(records,kind):
    values = [r[kind+"Jobs"] for r in records]
    # Categories partition total employment. A blank can be assigned zero only when all
    # reported nonnegative classes already sum exactly to the published total for that county.
    for r,arr in zip(records,values,strict=True):
        assert r[kind+"Total"] is not None and sum(v for v in arr if v is not None)==r[kind+"Total"]
    return [sum(v or 0 for v in column) for column in zip(*values,strict=True)]


def build(census):
    with gzip.open(WEIGHTS,"rt",encoding="utf-8") as src:
        matrix = json.load(src)
    counties = {r["id"]:r for r in census["counties"]}
    totals = {}
    for codes,denominator,pairs in matrix["units"]:
        assert sum(n for _,n in pairs)<=denominator
        records = [counties[c] for c in codes]
        industries,occupations = [sum_category(records,k) for k in ("industry","occupation")]
        for code,n in pairs:
            row = totals.setdefault(code, {"coveredPopulation":0,"countyUnits":0,"mergedUnits":0,
                                          "industryJobs":[0.]*20,"occupationJobs":[0.]*7})
            row["coveredPopulation"] += n
            row["countyUnits"] += 1
            row["mergedUnits"] += int(len(codes)>1)
            weight = n/denominator
            for key,values in (("industryJobs",industries),("occupationJobs",occupations)):
                for i,value in enumerate(values):
                    row[key][i] += weight*value
    by_id = {}
    for code,country,pop,pixels in matrix["coverage"]:
        row = totals.get(code, {"coveredPopulation":0, "countyUnits":0, "mergedUnits":0})
        covered = row["coveredPopulation"]
        assert 0<=covered<=pop
        row.update(gridPopulation=pop,gridCells=pixels,coveragePct=round(covered/pop*100,2) if pop else None)
        for kind in ("industry","occupation"):
            jobs = row.get(kind+"Jobs")
            if not jobs or not sum(jobs):
                row.update({kind+"Jobs":None,kind+"Total":None,kind+"LQ":None})
                continue
            total = sum(jobs)
            national = census["national"]
            row[kind+"LQ"] = [round((v/total)/(q/national[kind+"Total"]),4) if q else None
                              for v,q in zip(jobs,national[kind+"Jobs"],strict=True)]
            row[kind+"Total"] = round(total,3)
            row[kind+"Jobs"] = [round(v,3) for v in jobs]
        if country in REGIONS:
            assert row["industryJobs"] is None
        assert row["industryTotal"] == row["occupationTotal"]
        by_id["fua-"+str(code)] = row
    payload = {"year":2020,"boundaryYear":2015,"byId":by_id,"industryNames":census["industryNames"],
               "occupationNames":census["occupationNames"],"source":SOURCE,"sources":[SOURCE],
               "national":{k:census["national"][k] for k in ("industryTotal","industryJobs","occupationTotal","occupationJobs")}}
    out = ROOT/"dist/data/metro-jobs.js"
    out.write_text("window.CIV_METRO_JOBS="+json.dumps(payload,ensure_ascii=False,separators=(",",":"))+";\n",encoding="utf-8")
    print(len(by_id),"FUA records,",len(totals),"with county long-form estimates")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh-cache",type=Path,help="folder containing pinned GHS-POP tiles and county panel CSV")
    options = parser.parse_args()
    census = census_data()
    if options.refresh_cache:
        refresh(options.refresh_cache,census)
    build(census)
