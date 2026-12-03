"""Build sectoral value added from Wang et al. city and CEADs provincial IO accounts."""
import argparse
import csv
import gzip
import io
import json
import math
from pathlib import Path
import re
import xml.etree.ElementTree as ET
import zipfile

from build_trade_value import INDUSTRIES, PROVINCES, SOURCES, SOURCE_FILES, require, workbook
from build_wang_city_va import add_cities

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / 'scripts/inputs/region-industry-va.tsv.gz'
OUTPUT = ROOT / 'dist/data/city-industries.js'
NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
RID = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
ACCOUNT = {'TII': '中间产品投入合计', 'VA001': '劳动者报酬', 'VA002': '生产税净额',
           'VA003': '固定资产折旧', 'VA004': '营业盈余', 'TVA': '增加值合计', 'TI': '总投入'}
COMPONENTS = ['VA001', 'VA002', 'VA003', 'VA004']
MUNICIPALITIES = {'北京', '天津', '上海', '重庆'}
NAMES = {'内蒙': '内蒙古自治区', '广西': '广西壮族自治区', '西藏': '西藏自治区',
         '宁夏': '宁夏回族自治区', '新疆': '新疆维吾尔自治区'}
PERIOD = ('部门增加值来自 CEADs 省级地区间投入产出表的增加值合计行（TVA），原表单位为万元，'
          '展示单位为当年人民币亿元。劳动者报酬、生产税净额、固定资产折旧和营业盈余构成增加值，保留负值。'
          '31个地区按省级行政区统计，四个直辖市均为全市域。')


def column_index(ref):
    col = 0
    for ch in re.match(r'[A-Z]+', ref)[0]:
        col = col * 26 + ord(ch) - 64
    return col


def selected_rows(path, year):
    with zipfile.ZipFile(path) as z:
        strings = [''.join(s.itertext()) for s in ET.fromstring(z.read('xl/sharedStrings.xml'))]
        sheets = ET.fromstring(z.read('xl/workbook.xml')).find(NS+'sheets')
        sheet_id = next(s.get(RID) for s in sheets if s.get('name') == f'Table_{year}')
        rel = next(s.get('Target') for s in ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
                   if s.get('Id') == sheet_id)
        with z.open(rel.lstrip('/') if rel.startswith('/') else 'xl/'+rel) as sheet:
            result = {}
            # Read only the three header rows and seven accounting rows below the square matrix.
            end = 4 + len(PROVINCES) * INDUSTRIES
            for _, row in ET.iterparse(sheet, events=('end',)):
                if row.tag != NS+'row':
                    continue
                i = int(row.get('r'))
                if i in {2, 3, 4} or end+2 <= i <= end+8:
                    cells = {}
                    for cell in row:
                        value = cell.findtext(NS+'v')
                        if value is not None:
                            cells[column_index(cell.get('r'))] = strings[int(value)] if cell.get('t')=='s' else value
                    key = i if i <= 4 else cells[3]
                    if key in ACCOUNT:
                        require(cells[2] == ACCOUNT[key], f'Unexpected accounting row {key}')
                    result[key] = cells
                row.clear()
                if i >= end+8:
                    break
    require(set(result) == {2, 3, 4, *ACCOUNT}, 'Missing accounting row')
    require(result[3][2] == '单位：万元', 'Unexpected source unit')
    return result


def extract(cache):
    data = io.StringIO()
    wr = csv.writer(data, delimiter='\t', lineterminator='\n')
    wr.writerow(['year', 'province', 'sector', 'name', *ACCOUNT])
    for year in SOURCE_FILES:
        rows = selected_rows(workbook(year, cache), year)
        sectors = [rows[3][j] for j in range(4, 4+INDUSTRIES)]
        seen = set()
        for first in range(4, 4 + len(PROVINCES)*INDUSTRIES, INDUSTRIES):
            province = rows[2][first]
            require(province in PROVINCES and province not in seen, 'Unexpected regional column')
            seen.add(province)
            for k, name in enumerate(sectors):
                c = first + k
                code = rows[4][c]
                require(rows[3][c] == name and int(code) == k+1, 'Inconsistent sector headers')
                wr.writerow([year, province, code, name, *(rows[key][c] for key in ACCOUNT)])
    INPUT.write_bytes(gzip.compress(data.getvalue().encode(), mtime=0))


def build():
    rows = {}
    names = {}
    with gzip.open(INPUT, 'rt', encoding='utf-8') as source:
        for d in csv.DictReader(source, delimiter='\t'):
            year, province, code, name = int(d['year']), d['province'], int(d['sector']), d['name']
            require(year in SOURCE_FILES and names.setdefault(code, name) == name, 'Unexpected year/sector')
            region = PROVINCES[province]+'0000'
            level = 'municipality' if province in MUNICIPALITIES else 'province'
            title = NAMES.get(province, province + ('市' if level=='municipality' else '省'))
            r = rows.setdefault(region, dict(id=region, name=title, sourceName=province, level=level,
                                             provinceId=region, linkedId=region, values={}, totals={}, components={}))
            accounts = {key: float(d[key]) for key in ACCOUNT}
            require(all(math.isfinite(v) for v in accounts.values()), 'Non-finite account')
            require(math.isclose(sum(accounts[i] for i in COMPONENTS), accounts['TVA'], rel_tol=1e-9, abs_tol=.03),
                    f'{year} {region} {code} value-added components do not match')
            require(math.isclose(accounts['TVA']+accounts['TII'], accounts['TI'], rel_tol=1e-9, abs_tol=.03),
                    f'{year} {region} {code} total input does not reconcile')
            values = r['values'].setdefault(year, [])
            require(code == len(values)+1 and 1 <= code <= 42, 'Missing, duplicate or unordered sector')
            values.append(round(accounts['TVA']/10000, 8))
            parts = r['components'].setdefault(year, [[] for _ in COMPONENTS])
            for part, key in zip(parts, COMPONENTS):
                part.append(round(accounts[key]/10000, 8))
            r['totals'][year] = round(math.fsum(values), 6)
    require(len(rows) == 31 and len(names) == 42, 'Unexpected regional or industry coverage')
    for row in rows.values():
        require(set(row['values']) == set(SOURCE_FILES) and all(len(v)==42 for v in row['values'].values()),
                'Incomplete regional time series')
    payload = dict(years=sorted(SOURCE_FILES), sectorNames=[names[i] for i in range(1,43)], unit='亿元',
                   sourceUnit='万元', componentNames=[ACCOUNT[k] for k in COMPONENTS], sources=list(SOURCES),
                   methodology=PERIOD, rows=list(rows.values()))
    add_cities(payload)
    data = json.dumps(payload, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    js = ('/* Wang et al. — DOI 10.6084/m9.figshare.27601341; Li et al. — DOI '
          '10.6084/m9.figshare.29927291. Both data deposits: CC BY 4.0. */\nwindow.CIV_CITY_INDUSTRIES=(()=>{\n')
    js += 'const d='+data+';\nd.byId=Object.fromEntries(d.rows.map(r=>[r.id,r]));\n'
    js += 'd.linked=Object.fromEntries(d.rows.filter(r=>r.linkedId).map(r=>[r.linkedId,r]));\n'
    js += 'for(const p of ["11","12","31"]) d.linked[p+"0100"]=d.byId[p+"0000"];\nreturn d;\n})();\n'
    OUTPUT.write_text(js)
    total = sum(len(values) for r in payload['rows'] for values in r['values'].values())
    require(total == 60228, 'Unexpected observation count across source tables')
    print(f'Built {total:,} sector totals. Reconciled 2,604 CEADs total inputs and their 10,416 VA components.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, help='Re-extract the two SHA-256 checked original workbooks')
    args = parser.parse_args()
    if args.cache:
        extract(args.cache)
    build()
