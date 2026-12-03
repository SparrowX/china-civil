"""Reconstruct Wang MRIO regional footprints using the census city and county panels.

load_units(census_dir, mrio_dir) returns four-digit source codes and complete
polygonal masks (geographic lon/lat). It expects the two unmodified census
CSV files and the extracted Figshare source directory. The original faces
for two former Chongqing districts are cached as an independently audited
excerpt. To refresh that excerpt, run this module with --township-dir.
"""
import argparse
import csv
import gzip
import hashlib
import json
from collections import defaultdict
from pathlib import Path

import openpyxl
import shapely

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT/'scripts/inputs/metro-industry-chongqing-legacy.json.gz'
SNAPSHOT_SHA256 = '5734aec8f7f8328b77920bf37a4b4f7320277962e43a3fd1d7a29d0d020744e2'
CITY_FILE = 'census_city_2010-2020_v1.csv'
COUNTY_FILE = 'census_county_2010-2020_v1.csv'
CONCORDANCE = 'county-city-provincemap_20230529.xlsx'
DIGESTS = {
    CITY_FILE: 'cef8ba063a7cda6f6eed99cd71cfa18aeed2ef09bc517a514810df874e99913a',
    COUNTY_FILE: 'fad846ca900fc6c15c0c81d2217efef3e41ac2d1cec25c693c28d6959fba56a8',
    CONCORDANCE: '378aa9fc6045084f0917ac744db8a3f9f4c8438d4f1919c5d72e3ef103ab1ac4',
}
TOWNS = {
    '500110': {'500110001': '万盛', '500110002': '东林', '500110100': '万东', '500110101': '南桐',
               '500110102': '青年', '500110103': '关坝', '500110104': '丛林', '500110105': '石林',
               '500110106': '金桥', '500110107': '黑山'},
    '500111': {'500111001': '龙滩子', '500111004': '双路', '500111005': '通桥'},
}
NOTES = {
    'crosswalk': 'Wang 等的研究区划对照“新表20230529”来自历次经济普查，固定编码可早于表格年份。'
                 '使用2010–2020可比普查面板的地级完整轮廓，按来源县级归属修正跨地级变动。'
                 '底图概化、调整年份和研究统计范围会影响空间权重。',
    'chongqing': '重庆分市辖区和郊县。綦江、大足分别含原县和市辖区，使用 Chen、Gu、Zou 乡镇面重建'
                 '原万盛区（2街8镇）及原双桥区（龙滩子、双路、通桥）；邮亭镇属于原大足县。',
    'unresolved': '研究县表没有面板中后设的六个新疆兵团市。暂缺新疆其他及距六市轮廓不足0.02°的'
                  '克拉玛依、博州、巴州、和田、伊犁、塔城、阿勒泰，防止旧地盘缺失导致分母偏低。'
                  '三沙不在研究县名录中。其余地区的地级边界采用同一面板，历史区划调整仅校正已核实的部分。',
    'townshipSource': 'https://doi.org/10.17632/9ng8663r8c.1',
    'wanshengSource': 'https://ws.cq.gov.cn/bm/tjj/zwgk_70287/fdzdgknr_70290/tjxx_197374/tjnj/202504/P020250429512471192930.pdf',
    'shuangqiaoSource': 'https://www.dazu.gov.cn/jkq/qsthjj/zwgk_53321/fdzdgknr_53323/zdxmhjyxpj/jsxmhpspqk/202507/W020250717317602718883.pdf',
    'censusSource': 'https://github.com/leiii/census/tree/0ba0f1efae092f4aa6569ef38e53b3bb4d2f0087/data/census',
    'mrioSource': 'https://doi.org/10.6084/m9.figshare.27601341',
}


def checked(path):
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != DIGESTS[path.name]:
        raise ValueError(f'Unexpected checksum for {path.name}')
    return path


def polygon(g):
    parts = []
    def collect(shape):
        if shape.geom_type == 'Polygon' and not shape.is_empty:
            parts.append(shape)
        elif shape.geom_type in ('MultiPolygon', 'GeometryCollection'):
            for child in shape.geoms:
                collect(child)
    collect(g if g.is_valid else shapely.make_valid(g))
    if not parts:
        raise ValueError('Empty polygonal footprint')
    return shapely.union_all(parts)


def refresh_townships(directory):
    from pyogrio import raw
    from build_commuting_boundaries import HASHES
    for ext, expected in HASHES.items():
        with (directory/f'China_Township_Boundary.{ext}').open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != expected:
                raise ValueError('Unexpected township source')
    filename = directory/'China_Township_Boundary.shp'
    _, fids, _, (names, codes) = raw.read(filename, columns=['town_nm','towncode'], read_geometry=False, return_fids=True)
    masks = {}
    for district, expected in TOWNS.items():
        wanted = [(fid,code,name) for fid,code,name in zip(fids,codes,names,strict=True) if code in expected]
        if len(wanted) != len(expected) or any(not name.startswith(expected[code]) for _,code,name in wanted):
            raise ValueError(f'Incomplete township match for {district}')
        _,_,wkbs,_ = raw.read(filename, columns=[], fids=[int(x[0]) for x in wanted])
        merged = shapely.union_all([polygon(g) for g in shapely.from_wkb(wkbs)])
        masks[district] = shapely.to_wkb(merged,hex=True)
    raw_data = json.dumps(masks,separators=(',',':')).encode()
    SNAPSHOT.write_bytes(gzip.compress(raw_data,mtime=0))


def load_units(census_dir, mrio_dir):
    """Return independently assignable mainland study units; each key is a four-digit string."""
    census_dir, mrio_dir = Path(census_dir), Path(mrio_dir)
    def read(name):
        with checked(census_dir/name).open(encoding='utf-8-sig', newline='') as f:
            return list(csv.DictReader(f))
    city_rows, county_rows = read(CITY_FILE), read(COUNTY_FILE)
    with gzip.open(ROOT/'scripts/inputs/city-industry-wang.json.gz') as f:
        all_codes = {r['code'] for r in json.load(f)['rows']}
    assert len(all_codes) == 340
    files = list(mrio_dir.rglob(CONCORDANCE))
    if len(files) != 1:
        raise ValueError('Expected the unique original Wang county-to-city concordance workbook')
    wb = openpyxl.load_workbook(checked(files[0]), read_only=True, data_only=True)
    lookup = defaultdict(set)
    for row in wb['新表20230529'].values:
        if str(row[3]) in all_codes and str(row[6]).isdigit():
            lookup[str(row[6]), str(row[8])].add(str(row[3]))
    wb.close()
    footprints = defaultdict(list)
    cities = {r['city_code']: polygon(shapely.from_wkt(r['coord'])) for r in city_rows}
    assert len(cities) == len(city_rows)
    counties = {}
    for r in county_rows:
        for code in r['county_code'].split(';'):
            counties.setdefault(code, []).append(r)

    def county(code):
        rows = counties[code]
        if len(rows) != 1:
            raise ValueError(f'Ambiguous census county polygon {code}')
        return polygon(shapely.from_wkt(rows[0]['coord']))

    def owner(old, name):
        target = lookup[old,name]
        if len(target) != 1:
            raise ValueError(f'Unverified study county assignment: {old} {name}')
        return next(iter(target))

    # The two fields (old code and name) are checked against the authors' own
    # economic-census concordance. A later code alone can identify a different unit.
    move = {
        '220100': [('220184','220381','公主岭市')],
        '370100': [('370116','371202','莱城区'), ('370117','371203','钢城区')],
        '340400': [('340422','341521','寿县')],
        '340700': [('340722','340823','枞阳县')],
        '510100': [('510185','512081','简阳市')],
    }
    special = {'422800','460400','500100'}
    unknown_xj = [code for code in cities if code in {f'6590{i:02}' for i in range(5,11)}]
    assert len(unknown_xj) == 6
    # These six Bingtuan areas are absent from the historical study concordance.
    # A later neighboring jurisdiction can omit their former territory; withhold
    # a whole affected regional denominator instead of raising the assigned shares.
    uncertain = {'6590'}
    unmapped = shapely.union_all([cities[c] for c in unknown_xj])
    for code, geom in cities.items():
        if code.startswith('65') and code[:4] in all_codes and geom.distance(unmapped) <= .02:
            uncertain.add(code[:4])
    for code, geom in cities.items():
        if code in special or code in unknown_xj or code[:2] in ('71','81','82'):
            continue
        group = code[:4]
        if code in move:
            for current, previous, old_name in move[code]:
                cut = polygon(geom.intersection(county(current)))
                if cut.area < .97*county(current).area:
                    raise ValueError(f'County {current} outside expected parent')
                footprints[owner(previous, old_name)].append(cut)
                geom = polygon(geom.difference(cut))
        if not code.endswith('00'):
            name = next(r['city'] for r in city_rows if r['city_code'] == code)
            # The original sources have four direct Xinjiang cities, all now withheld.
            group = owner(code,name)
        if group in all_codes:
            footprints[group].append(geom)
        elif code != '460300':  # Sansha is outside the authors' named county list.
            raise ValueError(f'Unrecognised city {code}')
    # All eight Enshi counties are explicitly members of Hubei Other. The
    # study list includes the whole former county-level Danzhou in Hainan Other.
    enshi = {c for (c,_), ids in lookup.items() if c.startswith('4228') and '4290' in ids}
    assert enshi == {'422801','422802','422822','422823','422825','422826','422827','422828'}
    footprints['4290'].append(cities['422800'])
    footprints[owner('469003','儋州市')].append(cities['460400'])

    # 19 current Chongqing districts share codes with former urban districts,
    # but 500110 and 500111 reused the old codes across the 2011 mergers.
    # The other seven converted districts were named suburban counties in the
    # source table. Split within the complete municipality so its union is exact.
    prior_suburbs = {
        '500120':('500227','璧山县'), '500151':('500224','铜梁县'),
        '500152':('500223','潼南县'), '500153':('500226','荣昌县'),
        '500154':('500234','开县'), '500155':('500228','梁平县'),
        '500156':('500232','武隆县'),
    }
    excerpt = SNAPSHOT.read_bytes()
    if hashlib.sha256(excerpt).hexdigest() != SNAPSHOT_SHA256:
        raise ValueError('Unexpected historical Chongqing geometry excerpt')
    legacy = json.loads(gzip.decompress(excerpt))
    urban_parts = []
    for r in county_rows:
        if r['province_code'] != '500000':
            continue
        code, name = r['county_code'], r['county']
        if code in TOWNS:
            urban_parts.append(polygon(county(code).intersection(shapely.from_wkb(bytes.fromhex(legacy[code])))))
        else:
            old, old_name = prior_suburbs.get(code, (code,name))
            if code == '500242' and not lookup[old,old_name]:
                old_name = '酉阳上家族苗族自治县'  # spelling in the source workbook
            target = owner(old,old_name)
            if target == '5001':
                urban_parts.append(county(code))
            elif target != '5090':
                raise ValueError(f'Unexpected Chongqing county assignment {code}')
    assert len(urban_parts) == 19
    city = cities['500100']
    core = polygon(city.intersection(shapely.union_all(urban_parts)))
    footprints['5001'].append(core)
    footprints['5090'].append(polygon(city.difference(core)))
    assert set(footprints) == all_codes
    return {code: polygon(shapely.union_all(parts)) for code,parts in footprints.items() if code not in uncertain}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--township-dir', type=Path)
    parser.add_argument('--census-dir', type=Path)
    parser.add_argument('--mrio-dir', type=Path)
    args = parser.parse_args()
    if args.township_dir:
        refresh_townships(args.township_dir)
    if args.census_dir and args.mrio_dir:
        data = load_units(args.census_dir,args.mrio_dir)
        print('Mainland regional footprints:', len(data))
