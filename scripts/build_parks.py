"""First five national parks, planned areas and reference markers from published extents."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = [
    dict(id='park-plans',title='国家林草局 · 五个国家公园总体规划（2023—2030 年）',url='https://www.forestry.gov.cn/c/www/zrgjgy/518491.jhtml'),
    dict(id='park-class',title='国家林草局 · 2021 年首批正式设立的国家公园',url='https://www.forestry.gov.cn/c/www/gkzcjd/67181.jhtml'),
    dict(id='park-extents',title='《水土保持通报》· 五个国家公园地理范围，研究区 1.1',url='https://cjournal.hep.com.cn/1000-288X/CN/10.13961/j.cnki.stbctb.2025.04.003')
]
# Published bounds in degrees, minutes and seconds (south, north, west, east).
PARKS = [
    ('sanjiangyuan','三江源','青海、西藏',190700,'32:26:04 36:16:49 89:24:06 99:06:46'),
    ('panda','大熊猫','四川、陕西、甘肃',22000,'28:51:03 34:10:07 102:11:10 108:30:52'),
    ('tiger-leopard','东北虎豹','吉林、黑龙江',14100,'42:38:45 44:18:36 129:05:01 131:18:52'),
    ('hainan','海南热带雨林','海南',4269,'18:33:16 19:14:16 108:44:32 110:04:43'),
    ('wuyishan','武夷山','福建、江西',1280,'27:31:20 27:55:49 117:24:13 117:59:19'),
]

def degrees(text):
    d,m,s = map(int,text.split(':'))
    return d+m/60+s/3600

def build():
    items = []
    for key,name,location,area,bounds in PARKS:
        south,north,west,east=map(degrees,bounds.split())
        items.append(dict(id='park-'+key,name=name+'国家公园',category='国家公园',type='park',year=2023,
                          areaKm2=area,location=location,lat=round((south+north)/2,4),lon=round((west+east)/2,4),
                          sourceId='park-plans',sources=['park-class','park-extents'],
                          coordinateNote='图钉采用研究区经纬度外框中点，仅供区域定位。',
                          note='2021 年首批设立；面积采用 2023—2030 年总体规划公布数。覆盖省区：'+location+'。'))
    return dict(items=items,sources=SOURCES)

if __name__=='__main__':
    (ROOT/'dist/data/parks.js').write_text('window.CIV_PARKS='+json.dumps(build(),ensure_ascii=False,separators=(',',':'))+';\n')
