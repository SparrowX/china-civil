"""Build the offline county, prefecture and hex census snapshot.

Requires Python 3, numpy, openpyxl and shapely 2.1. Run with --cache DIR to
reuse the three checksummed source files. Only the build requires these packages.
"""
import argparse
import csv
import hashlib
import json
import math
import tempfile
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import openpyxl
import shapely
from shapely.geometry import Polygon

from build_geo import C, DEG, N, R, RHO0, ROOT, unproject

COMMIT = '0ba0f1efae092f4aa6569ef38e53b3bb4d2f0087'
REPO = 'https://github.com/leiii/census'
FILES = {
    'census_county_2010-2020_v1.csv': 'fad846ca900fc6c15c0c81d2217efef3e41ac2d1cec25c693c28d6959fba56a8',
    'census_city_2010-2020_v1.csv': 'cef8ba063a7cda6f6eed99cd71cfa18aeed2ef09bc517a514810df874e99913a',
    'census_county_2020_v1.xlsx': '04d37df90d4e358c13aac85a76051caab12afa84eca8a3b4f58cf2227ce69f43',
}
SOURCE = {'id':'census-panel', 'title':'2020 年人口普查分县资料与 2010–2020 可比行政区面板',
          'name':'国务院第七次全国人口普查领导小组办公室；董磊等整理',
          'url':f'{REPO}/tree/{COMMIT}/data/census',
          'note':'2020 年分县资料取自七普年鉴；就业人数为长表抽样统计，分母取本地同表样本就业人数。历史增长和空间边界取自董磊等的可比面板。'}
METHOD = ('县、地级统计取自 2020 年人口普查分县资料（含有六位代码的统计开发区）。城乡、年龄、专科及以上、'
          '省外户籍比例均以常住人口为分母。城乡分类按普查口径；省外户籍是现住地与户口登记地跨省。'
          '全国基准为大陆 31 省区市的地区合计 1,409,778,724 人；七普公报另列现役军人 200 万人。'
          '职业与行业为普查长表抽样人数，不可解读为辖区实际就业总量。十年增长以可比面板两年人口计算；年鉴最终核定值与早期普查公报面板可能不同。'
          '网格人口按 2020 县级区域与等积六边形的交叠面积分摊，假设同一县内人口密度均匀；边海上不在网格的部分不重新分配。'
          '比例按贡献人口加权，资料缺报保留为空。跨县网格的地名取最大交叠地区。合并县界不代表某一成员的边界。')
# The upstream table includes these qualifiers and occasional blanks.
def number(v):
    if v is None or v in ('', 'NA', '—', '-'): return None
    x = float(v)
    if not math.isfinite(x): return None
    return int(x) if x.is_integer() else x


def percent(a, b):
    return round(100*a/b, 3) if a is not None and b else None


def source_files(cache):
    cache.mkdir(parents=True,exist_ok=True)
    for name, sha in FILES.items():
        p = cache/name
        if not p.exists():
            url=f'https://raw.githubusercontent.com/leiii/census/{COMMIT}/data/census/{name}'
            data=urllib.request.urlopen(url,timeout=120).read()
            if hashlib.sha256(data).hexdigest()!=sha: raise ValueError(f'Source digest mismatch: {name}')
            p.write_bytes(data)
        if hashlib.sha256(p.read_bytes()).hexdigest()!=sha: raise ValueError(f'Source digest mismatch: {name}')


def locations(wkt):
    geometry = shapely.from_wkt(wkt)
    def albers(x,y):
        rho = R*np.sqrt(C-2*N*np.sin(y*DEG))/N
        angle = N*(x-105)*DEG
        return rho*np.sin(angle),rho*np.cos(angle)-RHO0
    projected = shapely.transform(geometry,albers,interleaved=False)
    if not projected.is_valid: projected=shapely.make_valid(projected)
    anchor=projected.representative_point()
    lon,lat=unproject(anchor.x,anchor.y)
    return projected,{'lon': round(lon,4),'lat':round(lat,4)}


def raw_fields(header):
    units=['人']*len(header)
    for index in [8,58,59,60,61,89,90,91]: units[index]='%'
    units[7]='男/百女'; units[14]='人/户'
    for index in [12,*range(15,20),*range(62,66),138,*range(141,153)]: units[index]='户'
    for index in (83,84,85): units[index]='年'
    for index in (136,137): units[index]='个/妇女'
    units[139]='间/户'; units[140]='平方米/人'
    for index in [*range(92,136)]: units[index]='样本人数'
    return [{'name':label,'unit':units[i]} for i,label in enumerate(header) if i>=4]


def records(cache):
    wb=openpyxl.load_workbook(cache/'census_county_2020_v1.xlsx',read_only=True,data_only=True)
    rows=iter(wb.active.values)
    header=next(rows)
    assert header[92]=='各种职业人口总计' and header[100]=='各种行业人口总计'
    industries=list(header[101:121])
    occupations=list(header[93:100])
    output={}
    no_code=0
    for row in rows:
        code,province,prefecture,name=map(str,row[:4])
        if name=='全国': code='000000'
        if not (code.isdigit() and len(code)==6):
            no_code+=1
            continue
        v=[number(x) for x in row[4:]]
        def col(i): return v[i-4]
        def total(start, stop):
            cells=[col(i) for i in range(start,stop)]
            return sum(cells) if None not in cells else None
        pop=col(4)
        if not pop: continue
        rec={'id':code,'name':name,'provinceId':code[:2]+'0000','prefName':prefecture,
             'pop':pop/10000,'children':percent(total(20,28),pop),
             'workingAge':percent(total(28,46),pop),'senior':percent(total(46,58),pop),
             'senior65':percent(total(48,58),pop),'urbanization':percent(col(9),pop),
             'college':percent(total(79,83),pop),'migration':percent(col(68),pop),
             'sexRatio':col(7),'householdSize':col(14),'educationYears':col(83),'housingArea':col(140),
             'industryTotal':col(100),'industryJobs':[col(i) for i in range(101,121)],
             'occupationTotal':col(92),'occupationJobs':[col(i) for i in range(93,100)],
             'year':2020,'sources':['census-panel'],'raw':v}
        output[code]=rec
    wb.close()
    return output,industries,occupations,no_code,raw_fields(header)


def add_history(record, panel):
    old=number(panel['popu_2010'])
    new=number(panel['popu_2020'])
    if old and new:
        record['pop2010']=round(old/10000,5)
        record['panelPop2020']=round(new/10000,5)
        record['growth']=percent(new-old,old)


def read_panel(p):
    with p.open(encoding='utf-8-sig') as f: return list(csv.DictReader(f))


def get_areas(cache, all_rows):
    city_panel=read_panel(cache/'census_city_2010-2020_v1.csv')
    county_panel=read_panel(cache/'census_county_2010-2020_v1.csv')
    pref,by_name={},{}
    municipalities={'11','12','31','50'}
    for city in city_panel:
        code=city['city_code']
        if code[:2] in municipalities: raw=all_rows.get(city['province_code'])
        else: raw=all_rows.get(code)
        if raw is None: continue
        rec=dict(raw,id=code,name=city['city'],prefName=city['city'],level='prefecture')
        geometry,loc=locations(city['coord'])
        rec.update(loc)
        add_history(rec,city)
        pref[code]=rec
        by_name[city['province_code'],city['city']]=code

    areas={}
    county_like_pref_ids={p['county_code'] for p in county_panel}
    for code, row in all_rows.items():
        if code.endswith('0000'): continue
        if code.endswith('00') and code not in county_like_pref_ids: continue
        if row['name'] in ('市辖区','县','区直辖县级行政区划'): continue
        # The source spells the Wutaishan management area's code 170971 but
        # explicitly places it in Xinzhou, Shanxi in both workbook and polygon.
        province='140000' if code=='170971' else row['provinceId']
        parent=by_name.get((province,row['prefName']))
        if parent is None and code in pref: parent=code
        if parent is None and province[:2] in municipalities: parent=province[:2]+'0100'
        areas[code]=dict(row,provinceId=province,prefectureId=parent,level='county')
    keycount=Counter(code for p in county_panel for code in set(p['county_code'].split(';')))
    units=[]
    for p in county_panel:
        code=p['county_code']
        prov=p['province_code']
        if prov not in all_rows: continue
        # Both a composite containing Yuanyang and an ambiguous single county carry the same code.
        # Use its composite and avoid counting a second population.
        if code=='410725': continue
        codes=list(dict.fromkeys(code.split(';')))
        geom,loc=locations(p['coord'])
        single=len(codes)==1 and '+' not in p['county'] and keycount[codes[0]]==1
        group_rows=[all_rows.get(c) for c in codes]
        complete=all(group_rows) and all(keycount[c]==1 for c in codes) and len(codes)==len(code.split(';'))
        if single and codes[0] in areas:
            areas[codes[0]].update(loc,locationPrecision='county')
            add_history(areas[codes[0]],p)
        else:
            for c in codes:
                if c in areas and 'lon' not in areas[c]:
                    areas[c].update(loc,locationPrecision='group')
        pop=number(p['popu_2020'])
        if complete:
            yearbook_pop=sum(round(r['pop']*10000) for r in group_rows)
            # Individual boundaries use the yearbook. Multi-area groups must also reconcile:
            # some include non-coded management zones or several pieces of one development zone.
            complete=single or (pop and abs(yearbook_pop/pop-1)<0.01)
        if complete: pop=yearbook_pop
        if not pop: continue
        measures={}
        for k,panel_key in [('children','age_0_14_2020'),('workingAge','age_15_59_2020'),
                            ('senior','age_60_2020'),('senior65','age_65_2020'),
                            ('college',None),('urbanization',None),('migration',None)]:
            if complete and all(r[k] is not None for r in group_rows):
                measures[k]=sum(r[k]*r['pop']*10000 for r in group_rows)/pop
            else:
                measures[k]=number(p[panel_key]) if panel_key else None
        new,old=number(p['popu_2020']),number(p['popu_2010'])
        ratio=old/new if old and new else None
        parent=prov[:2]+'0100' if prov[:2] in municipalities else p['city_code']
        units.append((geom,pop,measures,ratio,codes[0] if single and codes[0] in areas else None,p['county'],parent))
    for c in areas.values():
        if 'lon' not in c and c['prefectureId'] in pref:
            parent=pref[c['prefectureId']]
            c.update(lon=parent['lon'],lat=parent['lat'],locationPrecision='prefecture')
    return areas,pref,units


def grid_data(units):
    bundle=(ROOT/'dist/data/geo.js').read_text()
    geo=json.JSONDecoder().raw_decode(bundle.split('window.CIV_GEO=',1)[1])[0]
    radius=geo['radius']; width=geo['hexKm']; full_area=width*1.5*radius
    offsets=[(0,-radius),(width/2,-radius/2),(width/2,radius/2),(0,radius),(-width/2,radius/2),(-width/2,-radius/2)]
    grid_polys=np.array([Polygon([(x+dx,y+dy) for dx,dy in offsets]) for x,y,*_ in geo['cells']],dtype=object)
    tree=shapely.STRtree(grid_polys)
    cell_parts=defaultdict(list)
    for geom,pop,measure,old_ratio,county,name,parent in units:
        idx=tree.query(geom,predicate='intersects')
        if not len(idx): continue
        intersections=shapely.area(shapely.intersection(grid_polys[idx],geom))
        for ix,area in zip(idx,intersections):
            # No population is invented for slivers close to numeric precision.
            if area<=1e-7: continue
            weight=area/geom.area
            cell_parts[int(ix)].append((area,pop*weight,measure,old_ratio,county,name,parent))
    cells=[]
    for ix in range(len(grid_polys)):
        parts=cell_parts[ix]
        if not parts:
            cells.append(None)
            continue
        area=sum(p[0] for p in parts)
        pop=sum(p[1] for p in parts)
        largest=max(parts,key=lambda p:p[0])
        # Rounded polygon borders may overlap a fraction of a cell. Overlap larger
        # than 5% means attribution is ambiguous, so do not publish a cell estimate.
        if area/full_area>1.05:
            cells.append(None)
            continue
        row={'countyId':largest[4], 'unitName':largest[5], 'prefectureId':largest[6],
             'population':round(pop),'coverage':round(min(area/full_area,1),3)}
        for k in largest[2]:
            available=[p for p in parts if p[2][k] is not None]
            known=sum(p[1] for p in available)
            row[k]=round(sum(p[1]*p[2][k] for p in available)/known,2) if known>=0.98*pop else None
        comparable=[p for p in parts if p[3] is not None]
        known=sum(p[1] for p in comparable); old=sum(p[1]*p[3] for p in comparable)
        row['growth']=percent(known-old,old) if known>=0.98*pop else None
        cells.append(row)
    return cells


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=Path(tempfile.gettempdir())/'chinaciv-census')
    args=parser.parse_args()
    source_files(args.cache)
    all_rows,industries,occupations,uncoded,fields=records(args.cache)
    areas,pref,units=get_areas(args.cache,all_rows)
    grid=grid_data(units)
    national=all_rows['000000']
    provinces=[r for k,r in all_rows.items() if k.endswith('0000') and k!='000000']
    # All explorer records represent one level. Published prefectural totals are
    # preserved even where development zones lack an individual code or polygon.
    for r in [national,*provinces,*areas.values(),*pref.values()]:
        r.pop('prefName',None)
    output=dict(year=2020,sources=[SOURCE],methodology=METHOD,rawFields=fields,
                industryNames=industries,occupationNames=occupations,national=national,provinces=provinces,
                coverage=dict(uncodedRows=uncoded,spatialUnits=len(units),populatedHexes=sum(x is not None for x in grid)))
    # Column-oriented labels are written once, while the browser receives normal records.
    def compact(rows):
        keys=list(dict.fromkeys(k for r in rows if r for k in r))
        return {'keys':keys,'rows':[[r.get(k) for k in keys] if r else None for r in rows]}
    def dump(v): return json.dumps(v,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    js=['/* China Census — Lei Dong et al.\n'+(ROOT/'scripts/census.LICENSE').read_text()+'\n*/',
        'window.CIV_CENSUS=(()=>{','const records=t=>t.rows.map(r=>r&&Object.fromEntries(t.keys.map((k,i)=>[k,r[i]])));',
        'const data='+dump(output)+';']
    for key,rows in [('counties',list(areas.values())),('prefectures',list(pref.values())),('cells',grid)]:
        js.append('data.'+key+'=records('+dump(compact(rows))+');')
    js.append('return data;})();\n')
    out=ROOT/'dist/data/census.js'
    out.write_text('\n'.join(js),encoding='utf-8')
    print(f'{len(areas)} county/zone records, {len(pref)} prefecture/directly administered records, '
          f'{len(units)} spatial units and {output["coverage"]["populatedHexes"]}/{len(grid)} hex estimates. '
          f'{uncoded} yearbook rows without an area code omitted.')

if __name__=='__main__':
    main()
