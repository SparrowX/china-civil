"""Reconstruct display outlines from the Chen, Gu & Zou replication geometries.

Usage: python scripts/build_commuting_boundaries.py /path/to/township_shp
Input: China_Township_Boundary.{cpg,dbf,prj,shp,shx} and supportive/NBS_TownPop.dta
from Mendeley Data 9ng8663r8c v1, in one directory.
Dependencies: Node.js, Python 3.11+, pyogrio, pyproj, numpy, pandas, rasterio, shapely >=2.
"""
import argparse
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import subprocess
import unicodedata

import numpy as np
import pandas as pd
from pyogrio import raw
from pyproj import Geod
from rasterio import features
from rasterio.transform import from_origin
import shapely
from shapely.geometry import shape


ROOT = Path(__file__).resolve().parents[1]
STEM = 'China_Township_Boundary'
HASHES = {
    'cpg': '3ad3031f5503a4404af825262ee8232cc04d4ea6683d42c5dd0a2f2a27ac9824',
    'dbf': 'df71beedfb73610d51f27a9f6822b41ff5642af66231ca611ca396c7ebba5656',
    'prj': 'a02a27b1d1982c8516d83398e85a3c8b1aef1713c13ef4d84d7bde17430c07c4',
    'shp': '85cd665e9f1becfc16deee50d2359751b0d803beaaec9fe8ff7d659b7ed67b5f',
    'shx': 'b2fed783ed702c334dcdb936face4b864e1434b4fb837d49cd3e9d8864854ac5',
}
STEP = 0.005
TOLERANCE = 0.004
GEOD = Geod(ellps='WGS84')
SOURCE_ID = 'commuting-zone-boundaries'
TOWN_POP_SHA = '166105a4f56fa124c7a581eb1a3239477823e6ff66dfd2ac5a3fc5887e2f33ea'
METHOD = ('都市区成员取自2017年通勤研究，乡镇轮廓取自作者2024年发布的复现包。'
          '先按原乡镇代码前六位匹配县，遇区划调整再核对更名、同圈合并范围或作者名录中的团场。'
          '采用0.005°格心覆盖与0.004°轮廓简化，提取多部件和内环，窄条地物和小岛可能消失。'
          '“完整”指全部成员县的图形来源可查；作者未给乡镇界线统一测绘年，图上显示的是概化轮廓。'
          '另存WGS84椭球轮廓面积和它相对研究报告面积的百分比差，可逐圈核对。')
CHANGE_2019 = 'https://www.thepaper.cn/newsDetail_forward_6696796'
# New member → original shapefile prefix, names and documentation. Only
# whole-jurisdiction conversions are eligible for this kind of one-to-one match.
RENUMBERED = {
    '340281': ('340225', '无为县→无为市', 'https://www.ww.gov.cn/zwzx/tzgg/11851177.html'),
    '340882': ('340824', '潜山县→潜山市', 'https://news.sina.com.cn/c/2018-08-10/doc-ihhnunsq6581617.shtml'),
    '370116': ('371202', '莱城区→莱芜区', 'https://jntzcjj.jinan.gov.cn/col/col88564/'),
    '371503': ('371523', '茌平县→茌平区', CHANGE_2019),
    '410783': ('410728', '长垣县→长垣市', 'https://www.xinhuanet.com/politics/2019-08/30/c_1124940949.htm'),
    '430212': ('430221', '株洲县→渌口区', 'https://hunan.gov.cn/hnszf/szf/zfld/szc/hd_97845/201812/t20181220_5242059.html'),
    '510981': ('510922', '射洪县→射洪市', 'https://www.scjg.gov.cn/news/2671.html'),
    '630106': ('630122', '湟中县→湟中区', CHANGE_2019),
}
# The entire set before and after each change belongs to the same metro.
# Compare their union only; a predecessor is not a substitute for one district.
GROUPS = {
    '360113': (['360102', '360112', '360113'], ['360102', '360105', '360112'],
               '原湾里区并入新建区；从东湖区、新建区划出红谷滩区。三个调整后成员均在南昌同圈。', CHANGE_2019),
    '511504': (['511502', '511504'], ['511502', '511521'],
               '原宜宾县、翠屏区重新分配乡镇后组成叙州区、翠屏区。两区均在宜宾同圈。',
               'https://xzqh.org/show/china/51/2018.html'),
}
# Original NBS_TownPop.town_code → polygon towncode for the five study units
# in Kekedala. Name and completeness are verified against the released roster.
REGIMENTS = {'659008500': '654022503', '659008501': '654023509',
             '659008502': '654022502', '659008503': '654023507', '659008504': '654023508'}


def load_zones():
    program = """
    global.window=global; require(process.argv[1]);
    const rows=CIV_COMMUTING.zones.filter(z=>z.isMetro).map(z=>[z.id,z.countyIds,z.areaKm2]);
    process.stdout.write(JSON.stringify(rows));
    """
    return json.loads(subprocess.check_output(['node', '-e', program, str(ROOT/'dist/data/commuting.js')]))


def polygon_rings(polygon):
    for boundary in (polygon.exterior, *polygon.interiors):
        coords = [[round(x, 4), round(y, 4)] for x, y in boundary.coords]
        if coords[0] != coords[-1] or len(coords) < 4:
            raise ValueError('Display ring must close')
        yield coords


def zone_rings(file, fids):
    if not fids:
        return [], 0.
    _, _, wkb, _ = raw.read(file, columns=[], fids=np.asarray(sorted(fids), dtype=np.int64))
    polygons = shapely.from_wkb(wkb)
    if len(polygons) != len(fids) or any(shapely.is_empty(polygons)):
        raise ValueError('Missing geometry for a matched shapefile row')
    xmin, ymin, xmax, ymax = shapely.total_bounds(polygons)
    left, bottom = math.floor(xmin/STEP)-1, math.floor(ymin/STEP)-1
    right, top = math.ceil(xmax/STEP)+1, math.ceil(ymax/STEP)+1
    affine = from_origin(left*STEP, top*STEP, STEP, STEP)
    # Each input has value 1: overlaps take the same value and internal county
    # and township edges disappear. The transform uses a common grid origin.
    pixels = features.rasterize(polygons, out_shape=(top-bottom, right-left),
                                transform=affine, dtype='uint8')
    rings = []
    area_m2 = 0.
    for geom, _ in features.shapes(pixels, mask=pixels.astype(bool), transform=affine):
        simple = shape(geom).simplify(TOLERANCE, preserve_topology=True)
        for part in shapely.get_parts(simple):
            if part.geom_type == 'Polygon':
                outer, *holes = polygon_rings(part)
                rings.extend([outer, *holes])
                area_m2 += abs(GEOD.polygon_area_perimeter(*zip(*outer))[0])
                area_m2 -= sum(abs(GEOD.polygon_area_perimeter(*zip(*hole))[0]) for hole in holes)
    if not rings:
        raise ValueError('Area smaller than all grid cells')
    return rings, area_m2/1e6


def check_file(file, expected):
    with file.open('rb') as source:
        if hashlib.file_digest(source, 'sha256').hexdigest() != expected:
            raise ValueError(f'Checksum mismatch for {file.name}')


def build(directory):
    for extension, expected in HASHES.items():
        check_file(directory/f'{STEM}.{extension}', expected)
    town_file = directory/'NBS_TownPop.dta'
    check_file(town_file, TOWN_POP_SHA)
    town_roster = pd.read_stata(town_file, columns=['town_code', 'town_name', 'county_code'])
    study_towns = {str(r.town_code): r.town_name for r in town_roster.itertuples() if r.county_code == 659008}
    if study_towns.keys() != REGIMENTS.keys():
        raise ValueError('Incomplete regiment crosswalk')
    regiment_owner = {old: new for new, old in REGIMENTS.items()}
    path = directory/f'{STEM}.shp'
    _, fids, _, (names, towns) = raw.read(path, columns=['town_nm', 'towncode'], read_geometry=False, return_fids=True)
    assert len(towns) == 42907
    county_features = defaultdict(list)
    seen_regiments = set()
    for fid, name, town_code in zip(fids, names, towns, strict=True):
        if isinstance(town_code, str) and len(town_code) == 9 and town_code.isascii() and town_code.isdigit():
            code = town_code[:6]
            if town_code in regiment_owner:
                new = regiment_owner[town_code]
                if (unicodedata.normalize('NFKC', name) != unicodedata.normalize('NFKC', study_towns[new])
                        or new in seen_regiments):
                    raise ValueError(f'Ambiguous regiment {new}')
                seen_regiments.add(new)
                code = new[:6]
            county_features[code].append(fid)
    assert seen_regiments == REGIMENTS.keys()
    rows = {}
    all_selected = set()
    for zone, members, research_area in load_zones():
        group_members, group_original, notes = set(), [], []
        if zone in GROUPS:
            after, group_original, note, url = GROUPS[zone]
            assert set(after) <= set(members)
            group_members.update(after)
            notes.append({'members': after, 'originalCountyIds': group_original, 'note': note, 'url': url})
        originals = list(group_original)
        matched = set(group_members)
        for code in members:
            if code in group_members:
                continue
            old = code
            if code in RENUMBERED:
                old, note, url = RENUMBERED[code]
                notes.append({'members': [code], 'originalCountyIds': [old], 'note': note, 'url': url})
            if code == '659008':
                notes.append({'members': [code], 'townCodeCrosswalk': REGIMENTS,
                              'note': '按作者 NBS_TownPop.dta 核对可克达拉全部5个兵团团场名称和对应原乡镇面。'})
            if old in county_features:
                originals.append(old)
                matched.add(code)
        if len(originals) != len(set(originals)) or not all(county_features[c] for c in originals):
            raise ValueError(f'Ambiguous county correspondence for {zone}')
        selected = [fid for code in originals for fid in county_features[code]]
        if all_selected.intersection(selected):
            raise ValueError(f'Township assigned to multiple metro zones including {zone}')
        all_selected.update(selected)
        rings, area = zone_rings(path, selected)
        rows[zone] = {
            'rings': rings, 'displayAreaKm2': round(area, 2),
            'areaDifferencePct': round(100*(area/research_area-1), 2) if area and research_area else None,
            'matchedCountyCount': len(matched), 'countyCount': len(members),
            'complete': len(matched) == len(members),
            'missingCountyIds': [code for code in members if code not in matched],
            'townshipFeatures': len(selected),
        }
        if notes:
            rows[zone]['crosswalk'] = notes
    return rows


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source_dir', type=Path)
    args = parser.parse_args()
    rows = build(args.source_dir)
    source = {'id': SOURCE_ID, 'title': 'Chen、Gu、Zou · 通勤都市区研究原始乡镇界线及成员表',
              'url': 'https://data.mendeley.com/datasets/9ng8663r8c/1',
              'license': 'CC BY 4.0', 'year': 2024, 'note': METHOD}
    payload = {'byId': rows, 'sourceId': SOURCE_ID, 'methodology': METHOD, 'sources': [source]}
    assert len(rows) == 537 and sum(r['countyCount'] for r in rows.values()) == 1121
    output = ROOT/'dist/data/commuting-boundaries.js'
    data = 'window.CIV_COMMUTE_BOUNDARIES='+json.dumps(payload, ensure_ascii=False, separators=(',', ':'))+';\n'
    output.write_text(data)
    print('zones', len(rows), 'complete', sum(r['complete'] for r in rows.values()),
          'matched', sum(r['matchedCountyCount'] for r in rows.values()), 'bytes', output.stat().st_size)
