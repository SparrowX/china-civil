"""Build the 2018 urban economic atlas. Requires Python 3, openpyxl and bsdtar.

python3 scripts/build_economy.py [--cache /path/to/inputs]
All figures are published facts from the statistical tables, not projections.
"""
import argparse
import hashlib
import io
import json
import math
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string
from build_geo import WIDTH, PITCH, project, polys, assign_cells

ROOT = Path(__file__).resolve().parents[1]
BOOK = 'https://raw.githubusercontent.com/guozc6541/City-Statistical-Yearbook/main/' + quote('中国城市统计年鉴2019(XLS版).rar')
BOUNDARY = 'https://geo.datav.aliyun.com/areas_v3/bound/'
NATIONAL = 'https://www.stats.gov.cn/sj/ndsj/2019/html/C0404.jpg'
CODES = 'https://raw.githubusercontent.com/yescallop/areacodes/master/data/2018.txt'
INPUTS = {
    'book.rar': (BOOK, '50eaca50fb1798d751d80be5f13cfe52ff149d7674a35aa76774b12b0a32301f'),
    '2018.txt': (CODES, '2de427070f700726d4847f0ac7eb33e8e723e05f4591a1d41eb918d2f74ec785'),
    'allcities': (BOUNDARY+'100000_full_city.json', 'a268d74d3fba89bcc35f9febd8843a9cb77792a3690044dc8b26f21e8acf1bcd'),
    'provGeo': (BOUNDARY+'100000_full.json', '99adfeded5223848bbe37a0a12f8023e11ee12161c7800521c27db42fdeac275'),
    'jiningOld': (BOUNDARY+'370100_full.json', '4c6c88c50fae09eca5c376a4c1aea313694a908f844e4817d7cf69b83c67fbc5'),
    'nbs-table': (NATIONAL, 'c68b26829bc4c5eecce3d5ab1e336d1a110a8f707519127c9f2aa62183e30799'),
}
# Branch references may advance. Refuse a changed source until reviewed.
def inputs(cache):
    cache.mkdir(exist_ok=True, parents=True)
    for key, (url, digest) in INPUTS.items():
        path=cache/key
        data=path.read_bytes() if path.exists() else urlopen(url,timeout=90).read()
        if hashlib.sha256(data).hexdigest()!=digest:
            raise ValueError(f'Unexpected SHA-256 for {key}')
        if not path.exists():
            path.write_bytes(data)


# Chinese names are reconciled against both the English name in the workbook
# and the 2018 administrative-code list. Numeric OCR artifacts stay missing.
NAMES = dict(zip('麥庄市 荷泽市 深河市 常徳市 脩州市 那曲冇 怀仁冇 河津而 洗南市 玮春市 漢阳市 邛峡市 什郝市 阊中市 华签市 瑞函市 塔城而'.split(),
                 '枣庄市 菏泽市 漯河市 常德市 儋州市 那曲市 怀仁市 河津市 洮南市 珲春市 溧阳市 邛崃市 什邡市 阆中市 华蓥市 瑞丽市 塔城市'.split()))
MUNICIPALITIES={'110000','120000','310000','500000'}
# National total and first numeric column of NBS 2019 table 4-4, in 10,000
# persons. The city table uses the same GB industry order.
SECTORS = [
 ('agriculture','农林牧渔',192.6),('mining','采矿',414.4),('manufacturing','制造',4178.3),
 ('utilities','电热气水供应',369.2),('construction','建筑',2710.9),('trade','批发零售',823.3),
 ('transport','交通仓储邮政',819.0),('hospitality','住宿餐饮',269.8),('information','信息软件',424.3),
 ('finance','金融',699.3),('realEstate','房地产',466.0),('business','租赁商务',529.5),
 ('research','科学研究与技术服务',411.5),('environment','水利环境与公共设施',260.6),
 ('services','居民服务修理',77.4),('education','教育',1735.6),('health','卫生和社会工作',912.4),
 ('arts','文化体育娱乐',146.6),('administration','公共管理社保社会组织',1817.5),
]
SECTOR_COLS='DR DT DV DX DZ EB ED EF EH EJ EL EN EP ER ET EV EX EZ FB'.split()
YIELDS={'food':[0], 'production':[1,2,4], 'science':[8,12], 'culture':[17]}
# Columns identified as 全市 or explicitly citywide in the table title.
# key, header, unit, spreadsheet column, multiplier
FIELDS = [
 ('gdp','地区生产总值','亿元','AG',.0001), ('gdpPerCapita','人均地区生产总值','元','AI',1),
 ('registeredPopulation','年末户籍人口','万人','C',1),('area','行政区面积','平方公里','O',1),
 ('primaryShare','第一产业增加值占比','%','AM',1),('secondaryShare','第二产业增加值占比','%','AO',1),
 ('tertiaryShare','第三产业增加值占比','%','AQ',1),('totalJobs','年末城镇单位就业','人','CZ',1),
 ('privateJobs','城镇私营和个体从业人员','人','DB',1),('wage','在岗职工平均工资','元','FH',1),
 ('gdpGrowth','地区生产总值增长率','%','AK',1),('fiscalRevenue','一般公共预算收入','亿元','AS',.0001),
 ('retail','社会消费品零售总额','亿元','CO',.0001),('imports','货物进口额','亿元','BQ',.0001),
 ('exports','货物出口额','亿元','BR',.0001),('industrialFirms','规模以上工业企业','个','BW',1),
 ('researchers','研发人员','人','CU',1),('rdBudget','研发内部经费','亿元','CV',.0001),
 ('patents','专利授权','件','CX',1),('inventions','发明专利授权','件','CY',1),
 ('universities','普通高等学校','所','FJ',1),('collegeStudents','普通本专科在校学生','人','FX',1),
 ('museums','博物馆','个','GG',1),('libraryBooks','公共图书馆藏书','万册','GE',1),
 ('hospitals','医院','个','GK',1),('hospitalBeds','医院床位','张','GM',1),('doctors','执业及助理医师','人','GO',1),
 ('pm25','年均 PM2.5','微克/立方米','AD',1),('so2','工业二氧化硫排放','吨','Z',1),
 ('roadFreight','公路货运量','吨','HF',10000),('waterFreight','水运货运量','吨','HG',10000),
 ('airFreight','民航货邮运量','吨','HH',1),('roadPassengers','公路客运量','万人次','HC',1),
 ('waterPassengers','水运客运量','万人次','HD',1),('airPassengers','民航客运量','万人次','HE',1),
 ('electricity','全社会用电量','万千瓦时','HO',1),('industrialPower','工业用电量','万千瓦时','HP',1),
 ('broadband','互联网宽带接入用户','万户','HL',1),
]
COUNTY_FIELDS = [
 ('gdp','地区生产总值','亿元','G',.0001),('primaryValue','第一产业增加值','亿元','H',.0001),
 ('secondaryValue','第二产业增加值','亿元','I',.0001),('secondaryJobs','第二产业从业人员','人','D',1),
 ('tertiaryJobs','第三产业从业人员','人','E',1),('registeredPopulation','年末户籍人口','人','C',1),
 ('area','行政区面积','平方公里','F',1),('fiscalRevenue','一般公共预算收入','亿元','J',.0001),
 ('fiscalExpenditure','一般公共预算支出','亿元','K',.0001),('householdSavings','居民人民币储蓄存款余额','亿元','L',.0001),
 ('financialLoans','金融机构年末各项贷款余额','亿元','M',.0001),('industrialFirms','规模以上工业企业','个','N',1),
 ('secondarySchoolStudents','普通中学在校学生','人','O',1),('primarySchoolStudents','普通小学在校学生','人','P',1),
]
SOURCES=[
 {'id':'urban-yearbook-2019','title':'《中国城市统计年鉴2019》· 2018 年地级以上城市及县级市统计','url':'https://www.chinautc.com/templates/H_nianjian/index.aspx?nodeid=4849','note':'《中国城市统计年鉴》原表。地区指标按全市；就业仅含城镇单位。同一行不同列可有不同缺失。'},
 {'id':'urban-tables-2019','title':'2019 城市统计年鉴数值转录 · 表格镜像','url':'https://github.com/guozc6541/City-Statistical-Yearbook','note':'数值和公开年份摘录。镜像未列开放授权；此项目不打包原始年鉴。'},
 {'id':'national-jobs-2018','title':'国家统计局《中国统计年鉴2019》表 4-4','url':NATIONAL,'note':'2018 年底全国分行业城镇非私营单位就业人数，单位万人，显示时折合人。'},
 {'id':'panjin-bulletin','title':'盘锦市 2018 年国民经济和社会发展统计公报','url':'https://www.panjin.gov.cn/html/1934/2019-03-11/content-135962.html','note':'盘锦第三产业占比按公报三次产业增加值求比，保留一位小数。'},
 {'id':'rd-2018-check','title':'国家统计局、科技部、财政部 · 2018 年全国科技经费投入统计公报','url':'https://www.most.gov.cn/xxgk/xinxifenlei/fdzdgknr/kjtjbg/kjtj2019/201909/t20190903_148565.html','note':'附表载北京 R&D 经费 1870.8 亿元、山西全省 175.8 亿元，太原转录数超过全省，因此留空。'},
 {'id':'pm25-2018-check','title':'生态环境部 · 汾渭平原 2018 年环境空气质量核对','url':'https://www.mee.gov.cn/xxgk2018/xxgk/xxgk15/201901/t20190117_689885.html','note':'晋中在汾渭平原 11 个城市之中。原转录数超出该区域 2018 年全年浓度范围（49–69 微克/立方米），因此留空。'},
 {'id':'jianyang-2018-check','title':'简阳市 2018 年统计公报和财政预算执行情况（东方金诚图表 4、6）','url':'https://www.sse.com.cn/disclosure/bond/announcement/corporate/c/2020-06-19/3899750356381658672412128.pdf#page=10','note':'上交所披露文件所引简阳市统计公报与预算执行数，用于核对简阳市独立口径。'},
 {'id':'historical-codes','title':'2018 年行政区划代码','url':CODES,'note':'六位代码按统计年份关联。区划代码汇编标注 CC0。'},
 {'id':'economic-boundaries','title':'阿里云 DataV.GeoAtlas · 行政区代表点和边界','url':'https://datav.aliyun.com/portal/school/atlas/area_selector','note':'使用行政中心代表点。地级市统计映射到格中心所在市；边界与数据时点可能不同，历史莱芜单列。'}
]
def getnum(row,col,scale=1):
    v=row[column_index_from_string(col)-1]
    if not isinstance(v,(int,float)) or not math.isfinite(v):
        return None
    value=round(v*scale,5)
    return int(value) if value==int(value) else value

def yields(jobs):
    return {key:sum(jobs[i] for i in ix) if all(jobs[i] is not None for i in ix) else None for key,ix in YIELDS.items()}

def place_features(cache):
    def read(key):
        return json.loads((cache/key).read_bytes())['features']
    cities=[f for f in read('allcities') if f['properties'].get('level')=='city']
    provinces=[f for f in read('provGeo') if str(f['properties'].get('adcode')) in MUNICIPALITIES]
    centers={str(f['properties']['adcode']):f['properties'].get('center') for f in cities+provinces}
    laiwu=[f for f in read('jiningOld') if str(f['properties'].get('adcode')) in {'370116','370117'}]
    centers['371200']=next(f['properties']['center'] for f in laiwu if f['properties']['name']=='莱芜区')
    return centers,[(str(f['properties']['adcode']),f['geometry']) for f in cities+provinces]+[('371200',f['geometry']) for f in laiwu]

def grid_assign(geometries,ids):
    lookup={}
    for code,geometry in geometries:
        if code not in ids:
            continue
        for outer,*holes in polys(geometry):
            selection={}
            assign_cells([project(*p) for p in outer],code,selection)
            for ring in holes:
                hole={}
                assign_cells([project(*p) for p in ring],code,hole)
                for k in hole:
                    selection.pop(k,None)
            lookup.update(selection)
    source=(ROOT/'dist/data/geo.js').read_text().split('window.CIV_GEO=',1)[1]
    cells=json.JSONDecoder().raw_decode(source)[0]['cells']
    result=[]
    for x,y,prov,*_ in cells:
        row=round(y/PITCH)
        col=round((x-WIDTH/2*(row%2))/WIDTH)
        city=lookup.get((row,col))
        result.append(city if city and city[:2]==prov[:2] else None)
    return result

def workbook(cache,category):
    path=f'中国城市统计年鉴2019（EXCEL版）/中国城市统计年鉴2019（{category}）.xlsx'
    data=subprocess.check_output(['bsdtar','-xOf',str(cache/'book.rar'),path])
    return list(load_workbook(io.BytesIO(data),read_only=True,data_only=True).active.values)

def export(cache):
    inputs(cache)
    codes={}
    for line in (cache/'2018.txt').read_text().splitlines():
        code,name=line.split()
        codes.setdefault(name,[]).append(code)
    codes['莱芜市']=['371200']
    centers,geometry=place_features(cache)
    national=[round(v*10000) for _,_,v in SECTORS]
    total=172582000
    assert sum(national)==total
    cities=[];county_cities=[]
    for category in ['地级市','县级市']:
        rows=workbook(cache,category)
        for row in rows[6:] if category=='地级市' else rows[5:]:
            original=row[0]
            name=NAMES.get(original,original)
            if not name or not any(isinstance(x,(int,float)) for x in row[2:]):
                continue
            matches=[c for c in codes[name] if category=='县级市' or c in centers]
            assert len(matches)==1,(name,matches)
            code=matches[0]
            if category=='县级市':
                county_city=dict(id=code,name=name)
                for key,_,__,col,scale in COUNTY_FIELDS:
                    county_city[key]=getnum(row,col,scale)
                if code=='510185':
                    # The workbook reports GDP of 2,331.59 and revenue of 211.00
                    # (both in 100 million yuan), outside the city bulletin's scope.
                    # Keep only independently identifiable Jianyang observations.
                    county_city.update({key:None for key,*_ in COUNTY_FIELDS})
                    county_city.update(gdp=453.83, fiscalRevenue=23.74, fiscalExpenditure=58.95,
                        sources=['jianyang-2018-check'],note='简阳按本市公报和财政预算执行情况列示。年鉴转录表的 GDP 及预算数与本市口径不符，其余未能独立核实的项目留空。')
                county_cities.append(county_city)
                continue
            lon,lat=centers[code]
            out=dict(id=code,name=name.removesuffix('市'),provinceId=code[:2]+'0000',lon=lon,lat=lat)
            for key,_,__,col,scale in FIELDS:
                out[key]=getnum(row,col,scale)
            # The mirror lost the decimal point in Panjin's tertiary share.
            if code=='211100':
                out['tertiaryShare']=round(100*503.6/(96.8+616.6+503.6),1)
                out['sources']=['urban-yearbook-2019','panjin-bulletin']
            if code in ('110000','140100'):
                out['rdBudget']=1870.8 if code=='110000' else None
                out['sources']=['urban-yearbook-2019','rd-2018-check']
            if code=='140700':
                out['pm25']=None
                out['sources']=['urban-yearbook-2019','pm25-2018-check']
            shares=[out[k] for k in ('primaryShare','secondaryShare','tertiaryShare')]
            if all(v is not None for v in shares):
                assert all(0<=v<=100 for v in shares) and abs(sum(shares)-100)<0.3,(code,shares)
            jobs=[getnum(row,col) for col in SECTOR_COLS]
            # Check sector totals against separately published three-stratum totals.
            # Do not infer zeros from blanks; suppress a group when its reported
            # entries already exceed its total beyond rounding tolerance.
            for a,b,col in [(0,1,'DF'),(1,5,'DH'),(5,19,'DJ')]:
                subt=getnum(row,col)
                if subt is None:
                    continue
                subtotal=sum(n for n in jobs[a:b] if n is not None)
                if subtotal>subt*1.002+1:
                    jobs[a:b]=[None]*(b-a)
            unique=[]
            if out['totalJobs'] and out['totalJobs']>0:
                for i,val in enumerate(jobs):
                    if val is not None and val>0:
                        share=val/out['totalJobs']; base=national[i]/total
                        unique.append(dict(sectorId=SECTORS[i][0],label=SECTORS[i][1],jobs=val,
                                           share=round(100*share,3),nationalShare=round(100*base,3),lq=round(share/base,3)))
            out.update(sectorJobs=jobs,jobs=yields(jobs),specialty=max(unique,key=lambda t:t['lq']) if unique else None)
            cities.append(out)
    cities.sort(key=lambda c:c['id'])
    county_cities.sort(key=lambda c:c['id'])
    for rows in [cities,county_cities]:
        assert len({c['id'] for c in rows})==len(rows)
    assert len(cities)>=290 and len(county_cities)>=350
    cells=grid_assign(geometry,{x['id'] for x in cities})
    data=dict(year=2018,cities=cities,countyCities=county_cities,cellCity=cells,
        sectors=[dict(id=i,label=l) for i,l,_ in SECTORS],
        benchmark=dict(year=2018,name='全国城镇非私营单位',sectorJobs=national,jobs=yields(national),
                       totalJobs=total,sourceId='national-jobs-2018'),
        sources=SOURCES,metrics={k:dict(label=l,unit=u) for k,l,u,*_ in FIELDS},
        countyMetrics={k:dict(label=l,unit=u) for k,l,u,*_ in COUNTY_FIELDS},
        methodology='2018 年全市行政范围；就业只比较年末城镇单位，不含城镇私营、个体与广大农业从业者。金币=当年价GDP；粮食=农林牧渔岗位，生产=采矿+制造+建筑岗位，科研=信息软件+科研技术岗位，文化=文体娱乐岗位。倍数=当地行业就业占比÷全国同口径占比；取可用行业最高值。缺测行业不参与排名；含缺项的合计留空。格子显示所属城市统计总量，不表示格内估算量。县级市是独立的行政级别，其数值可能已包含在上级市合计中。')
    (ROOT/'dist/data/economy.js').write_text('window.CIV_ECONOMY='+json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':'))+';\n')
    print(f'{len(cities)} prefecture cities; {len(county_cities)} county-level cities; {sum(k is not None for k in cells)} associated cells.')
if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--cache',type=Path,default=Path(tempfile.gettempdir())/'chinaciv-economy')
    export(ap.parse_args().cache)
