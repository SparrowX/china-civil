"""Rebuild 2010 county housing indicators. Python 3 + Node, no third-party modules."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / 'scripts/inputs/housing-stock-2010.tsv.gz'
OUTPUT = ROOT / 'dist/data/housing-stock.js'
CHECKSUM = 'fccd3f094d1c8b7e404c8453add123826c53bc44cb85c65f6406d8e61f3f5d0b'
REV = '0ba0f1efae092f4aa6569ef38e53b3bb4d2f0087'
URL = f'https://github.com/leiii/census/blob/{REV}/data/census/census_county_2010_v1.xlsx'
COLUMNS = ['A','B','EX','EY','EZ','FA','FB','FC','FD','FE','FF','FG','FH','FI','FJ','FK','FL','FM']
SOURCE = {'id':'census-housing-2010', 'year':2010, 'name':'国务院人口普查办公室、国家统计局人口和就业统计司；董磊等整理',
          'title':'中国2010年人口普查分县资料 · 家庭户住房','url':URL,
          'note':'保留2010年分县资料原名原码。人均住房建筑面积、户均住房间数为普查全部家庭户数据。设施与住房来源为长表抽样家庭户。'}
METHOD = ('各级沿用分县资料2010年行政区名称和代码，省、市、县各自是一个层级，按地区汇总时不可混加。'
          '七普同级同码同名记录仅供检索，同码同名不保证十年间辖区范围恒定。家庭户住房不含集体户。'
          '人均建筑面积和户均间数来自全部家庭户资料；设施与住房来源占比使用同一地区长表家庭户作分母。'
          '分组已报户数合计等于长表总户数时，组内空项计零。有3个县的住房来源分组未通过户数校验，该组保留为空。')
METRICS = {}
def metric(key, name, unit, note):
    METRICS[key] = {'name':name, 'unit':unit, 'year':2010, 'note':note}

metric('housingArea','人均住房建筑面积','平方米/人','六普全部家庭户人口，原表两位小数。')
metric('roomsPerHousehold','户均住房间数','间/户','六普全部家庭户，原表两位小数。')
metric('households','全部家庭户户数','户','六普全部家庭户。')
metric('sampleHouseholds','住房长表家庭户户数','户','普查住房长表抽样资料家庭户。')
FACILITIES = [('waterShare','管道自来水','FB','FC'),('kitchenShare','厨房','FD','FE'),
              ('toiletShare','厕所','FF','FG'),('bathShare','洗澡设施','FH','FI')]
TENURE = [('rentShare','租赁','FJ'),('selfBuildShare','自建','FK'),('buyShare','购买','FL'),('otherShare','其他','FM')]
for key, label, _, _ in FACILITIES:
    metric(key, f'住房内有{label}的家庭户占比','%','分子为报告有该设施的长表家庭户，分母为当地住房长表家庭户。')
for key, label, _ in TENURE:
    metric(key, f'住房来源为{label}的家庭户占比','%','分母为当地住房长表家庭户。')
NS = {'s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}

def extract(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != CHECKSUM:
        raise ValueError('Unexpected census workbook SHA-256')
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=COLUMNS, delimiter='\t', lineterminator='\n')
    writer.writeheader()
    with zipfile.ZipFile(path) as archive:
        strings = [''.join(x.itertext()) for x in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
        sheet = ET.fromstring(archive.read('xl/worksheets/sheet1.xml'))
        for row in sheet.findall('.//s:row', NS):
            data = {}
            for cell in row:
                col = re.sub(r'\d','',cell.attrib['r'])
                v = cell.find('s:v',NS)
                if col in COLUMNS and v is not None:
                    data[col] = strings[int(v.text)] if cell.attrib.get('t') == 's' else v.text
            if re.fullmatch(r'\d{6}', data.get('B','')):
                data['A'] = data['A'].strip()
                writer.writerow(data)
    with INPUT.open('wb') as stream:
        with gzip.GzipFile(fileobj=stream,filename='',mode='wb',mtime=0) as out:
            out.write(buffer.getvalue().encode())

def current_districts():
    script = """
global.window = global;
require(process.argv[1]);
const c = CIV_CENSUS;
const rows = [['province',c.provinces],['prefecture',c.prefectures],['county',c.counties]]
    .flatMap(([level, rows])=>rows.map(r=>[r.id,r.name,level]));
process.stdout.write(JSON.stringify(rows));
"""
    rows = json.loads(subprocess.check_output(['node','-e',script,str(ROOT/'dist/data/census.js')]))
    return {(code, name.strip(), level) for code,name,level in rows}

def verified_counts(source, columns, denominator):
    values = [float(source[k]) if source[k] else 0 for k in columns]
    if any(n < 0 or int(n) != n for n in values) or sum(values) != denominator:
        return None
    return [int(n) for n in values]

def build():
    existing = current_districts()
    rows, invalid = [], []
    with gzip.open(INPUT,'rt',encoding='utf-8', newline='') as f:
        for d in csv.DictReader(f,delimiter='\t'):
            code = d['B']
            level = 'province' if code.endswith('0000') else 'prefecture' if code.endswith('00') else 'county'
            area,rooms,households,sample = float(d['EZ']),float(d['EY']),int(d['EX']),int(d['FA'])
            assert area>0 and rooms>0 and 0<sample<=households
            record = {'id':code,'name':d['A'],'level':level,'provinceId':code[:2]+'0000',
                      'linked2020Id':code if (code,d['A'],level) in existing else None,
                      'housingArea':area,'roomsPerHousehold':rooms,'households':households,'sampleHouseholds':sample}
            for key, _, yes, no in FACILITIES:
                values = verified_counts(d,[yes,no],sample)
                assert values is not None, (code,key)
                record[key] = round(100*values[0]/sample,3)
            tenure = verified_counts(d,[col for _,_,col in TENURE],sample)
            if tenure is None:
                invalid.append(code)
            for i,(key,_,_) in enumerate(TENURE):
                record[key] = round(100*tenure[i]/sample,3) if tenure is not None else None
            rows.append(record)
    assert set(invalid)=={'331123','441203','632525'}
    counts = dict(Counter(r['level'] for r in rows))
    assert counts=={'province':31,'prefecture':333,'county':2857} and len({r['id'] for r in rows})==len(rows)
    coverage = {'levels':counts,'sourceRows':len(rows),'linkedByLevel':dict(Counter(r['level'] for r in rows if r['linked2020Id'])),
                'tenureMismatchIds':invalid}
    def compact(obj):
        return json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    keys = list(rows[0])
    packed = [[r[k] for k in keys] for r in rows]
    meta = {'year':2010,'metrics':METRICS,'sources':[SOURCE],'methodology':METHOD,'coverage':coverage}
    license_text = (ROOT/'scripts/census.LICENSE').read_text().strip()
    OUTPUT.write_text('/* 2010 housing by census district. Source compilation license:\n'+license_text+'\n*/\n'
                      +'window.CIV_HOUSING_STOCK=(()=>{\nconst meta='+compact(meta)+';\nconst keys='+compact(keys)+';\n'
                      +'const rows='+compact(packed)+'.map(values=>Object.fromEntries(keys.map((key,i)=>[key,values[i]])));\n'
                      +'const byId=Object.fromEntries(rows.map(row=>[row.id,row]));\n'
                      +'const linked2020=Object.fromEntries(rows.filter(row=>row.linked2020Id).map(row=>[row.linked2020Id,row]));\n'
                      +'return {...meta,rows,byId,linked2020};\n})();\n',encoding='utf-8')
    print(json.dumps(coverage,ensure_ascii=False))

if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-xlsx',type=Path,help='Re-extract the pinned original workbook')
    args = parser.parse_args()
    if args.source_xlsx:
        extract(args.source_xlsx)
    build()
