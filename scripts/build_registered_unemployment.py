"""Rebuild urban registered unemployment counts from archived City Statistical Yearbooks.

The default offline build only needs Python 3 and Node.js. Optional --extract
reads the four archived workbooks with openpyxl, xlrd, and bsdtar (see sources).
"""
import argparse
from collections import Counter
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import quote
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TABLE = ROOT/'scripts/inputs/registered-unemployment.tsv'
OUTPUT = ROOT/'dist/data/registered-unemployment.js'
REPO = 'https://github.com/guozc6541/City-Statistical-Yearbook'
def book_url(name):
    return REPO+'/blob/main/'+quote(name)
SOURCES = [
    dict(id='registered-unemployment-2019', title='《中国城市统计年鉴2019》表 2-22 劳动力就业状况', url='https://www.chinautc.com/upload/fckeditor/20192-22.pdf', note='2018 年地级以上城市，原表同时列全市和市辖区城镇登记失业人员数，单位为人。'),
    dict(id='registered-unemployment-2017', title='《中国城市统计年鉴2017》劳动力就业状况', url=book_url('中国城市统计年鉴2017(EXCEL).zip'), note='2016 年地级以上城市的年鉴分表，单位为人。'),
    dict(id='registered-unemployment-2016', title='《中国城市统计年鉴2016》劳动力就业状况', url=book_url('中国城市统计年鉴2016(EXCEL).rar'), note='2015 年地级以上城市的年鉴分表，单位为人。'),
    dict(id='registered-unemployment-panel', title='《中国城市统计年鉴》历年面板转录',url=book_url('中国城市统计年鉴（2010-2019）面板数据.zip'),note='使用工作表中的实际数据年份。其他年份从年鉴面板转录，三期有独立分表的年份改用分表。'),
]
MUNICIPALITIES = {'110000','120000','310000','500000'}
DIGESTS = {'book15':'4b97ae2c16abe84cedaeaeb8a0f4fb8acbf8be8b2807aad1e96a62d2a60237e6',
           'book16':'436776f4d33b5e3c4c38a49d30d8a1cb74b9dcc3f98e6f7626560989c5452aa6',
           'book18':'15a16f89b1e91895633239290667043231b27af4e40d21ec05c00c5f28cb1d62',
           'panel':'fca424f1afe5197852891ef54346886ace53a06c99aec93b6f0a22872fc1e598',
           'codes':'8c4e8afc5dfc16b77d34cf39b2547d07ab6a46e46b414679d494e50353970edc'}
# The combined 2018 workbook contains these OCR artifacts. Check English names as well.
CORRECTIONS = {'麥庄市':('枣庄市','Zaozhuang'),'荷泽市':('菏泽市','Heze'),'深河市':('漯河市','Luohe'),
               '常徳市':('常德市','Changde'),'脩州市':('儋州市','Danzhou'),'那曲冇':('那曲市','Naqu')}

def count(value):
    if value is None or not str(value).strip():
        return None
    value=str(value).strip().replace(',','')
    return int(float(value)) if re.fullmatch(r'[0-9]+(?:\.0+)?',value) else None

def extract(args):
    import openpyxl
    import xlrd
    paths={k:Path(getattr(args,k)) for k in DIGESTS}
    for k,path in paths.items():
        if hashlib.sha256(path.read_bytes()).hexdigest()!=DIGESTS[k]:
            raise ValueError(f'Unexpected {k} workbook or code archive')
    codes={}
    for province in json.loads(paths['codes'].read_text())['items']:
        candidates=[province] if str(province['code']) in MUNICIPALITIES else []
        for area in candidates+province.get('children',[]):
            id=str(area['code'])
            if id.endswith('00') and area['name'].endswith('市'):
                codes.setdefault((id,area['name']),[]).append((area['start'],area.get('end',9999)))
    def valid(id,name,year,printed=False):
        # A published name in a year of cancellation can follow the original survey frame.
        return any(a<=year and (year<b or printed and year==b) for a,b in codes.get((id,name),[]))
    data={}
    def store(id,name,year,a,b,src):
        a,b=count(a),count(b)
        if a is not None and b is not None and b>a:return
        if src=='registered-unemployment-panel':
            # Early compiled tables contain ambiguous zero placeholders.
            a=a or None
            b=b or None
        if a is None and b is None:return
        key=(id,name,year)
        if key in data:raise ValueError(f'Duplicate yearbook observation {key}')
        data[key]=(a,b,src)
    sheet=openpyxl.load_workbook(paths['panel'],read_only=True).active
    it=sheet.values
    header=next(it)
    assert header[:3]==('行政区划代码','城市','年份') and header[13:15]==('城镇登记失业人员数_全市_人','城镇登记失业人员数_市辖区_人')
    for r in it:
        id,name,yr=str(r[0]),r[1],int(r[2])
        if yr not in (2015,2016,2018) and valid(id,name,yr):
            store(id,name,yr,r[13],r[14],'registered-unemployment-panel')
    def printed(yr,rows):
        for name,a,b in rows:
            name=''.join(str(name or '').split())
            # Independent panel codes, both counts and the adjacent cities verify these names.
            if yr==2015 and name=='衝州市' and (count(a),count(b))==(12537,5884):name='衢州市'
            if yr==2016 and name=='清南市' and (count(a),count(b))==(16552,2687):name='渭南市'
            if not name.endswith('市') or name=='城市':continue
            ids=[id for id,n in codes if n==name and valid(id,name,yr,printed=True)]
            if len(ids)==1:
                store(ids[0],name,yr,a,b,'registered-unemployment-'+str(yr+1))
    def older(book):
        s=xlrd.open_workbook(file_contents=book).sheet_by_index(0)
        if s.ncols!=7 or s.cell_value(2,5).strip()!='城镇登记失业人员数':return []
        assert [s.cell_value(3,j).strip() for j in (5,6)]==['全市','市辖区']
        return [(s.cell_value(i,0),s.cell_value(i,5),s.cell_value(i,6)) for i in range(4,s.nrows)]
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(['bsdtar','-xf',str(paths['book15']),'-C',tmp,'--include','*地级以上城市劳动力就业状况*'],check=True)
        files=sorted(Path(tmp).rglob('*.xls'))
        assert len(files)==7
        for p in files:printed(2015,older(p.read_bytes()))
    with zipfile.ZipFile(paths['book16']) as book:
        used=0
        for f in book.infolist():
            name=f.filename.encode('cp437').decode('gb18030') if not f.flag_bits&0x800 else f.filename
            if '版本1' in name and '劳动力就业状况' in name and name.endswith('.xls'):
                rows=older(book.read(f))
                if rows:
                    used+=1
                    printed(2016,rows)
        assert used==7
    s=openpyxl.load_workbook(paths['book18'],read_only=True).active
    r=list(s.values)
    assert r[2][107]=='城镇登记失业人员数' and r[5][107:109]==('全市','市辖区')
    table18=[]
    for row in r[6:]:
        name=row[0]
        if name in CORRECTIONS:
            replacement,english=CORRECTIONS[name]
            if re.sub('[^a-z]','',str(row[1]).lower())==english.lower():name=replacement
        table18.append((name,row[107],row[108]))
    printed(2018,table18)
    out=io.StringIO()
    writer=csv.writer(out,delimiter='\t',lineterminator='\n')
    writer.writerow(['id','name','year','cityTotal','cityDistricts','sourceId'])
    for (id,name,yr),values in sorted(data.items()):writer.writerow((id,name,yr,*values))
    TABLE.write_text(out.getvalue(),encoding='utf-8')

def build(check):
    lookup="""global.window=global;require(process.argv[1]);console.log(JSON.stringify(CIV_CENSUS.prefectures.map(p=>[p.id,p.name])));"""
    current=dict(json.loads(subprocess.check_output(['node','-e',lookup,str(ROOT/'dist/data/census.js')])))
    cities={}
    years=set()
    src={s['id'] for s in SOURCES}
    with TABLE.open(encoding='utf-8') as f:
        for row in csv.DictReader(f,delimiter='\t'):
            id,name,year=row['id'],row['name'],int(row['year'])
            assert len(id)==6 and id.isdigit() and name.endswith('市') and (not id.endswith('0000') or id in MUNICIPALITIES)
            assert 1999<=year<=2018 and row['sourceId'] in src
            scope={}
            for key in ('cityTotal','cityDistricts'):
                val=row[key]
                scope[key]=int(val) if val else None
                assert scope[key] is None or (val.isdecimal() and scope[key]>=0)
            a,b=scope.values()
            assert (a is not None or b is not None) and (a is None or b is None or b<=a)
            cid=id[:2]+'0100' if id in MUNICIPALITIES else id
            city=cities.setdefault((id,name),dict(id=id,name=name,provinceId=id[:2]+'0000', censusId=cid if current.get(cid)==name else None,observations=[]))
            assert not any(x['year']==year for x in city['observations'])
            city['observations'].append(dict(year=year,**scope,sourceId=row['sourceId']))
            years.add(year)
    for c in cities.values():c['observations'].sort(key=lambda r:r['year'])
    metrics={k:dict(name=name,unit='人',description='该年城镇登记失业人员数。全市与市辖区分别取年鉴原列。') for k,name in [('cityTotal','全市城镇登记失业人员数'),('cityDistricts','市辖区城镇登记失业人员数')]}
    data=dict(years=sorted(years),metrics=metrics,sources=SOURCES,cities=list(cities.values()))
    payload=('window.CIV_REGISTERED_UNEMPLOYMENT='+json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False)+';\n').encode()
    if check:
        if not OUTPUT.exists() or OUTPUT.read_bytes()!=payload:raise SystemExit('Registered unemployment data differs from the archived figures.')
    else:OUTPUT.write_bytes(payload)
    for scope in metrics:
        counts=Counter(r['year'] for c in data['cities'] for r in c['observations'] if r[scope] is not None)
        print(scope, len(counts),'years,',sum(counts.values()),'city-years;',counts[2018],'in 2018')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--check',action='store_true')
    p.add_argument('--extract',action='store_true')
    for k in DIGESTS:p.add_argument('--'+k)
    args=p.parse_args()
    if args.extract:
        if not all(getattr(args,k) for k in DIGESTS):p.error('--extract requires --book15, --book16, --book18, --panel and --codes')
        extract(args)
    build(args.check)
