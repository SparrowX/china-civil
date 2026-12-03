"""Build school science, park attendance and provincial insurance observations from the cited tables."""
import csv
import json
from pathlib import Path

scripts = Path(__file__).resolve().parent
data = scripts.parent/'dist'/'data'


def tsv(path):
    with path.open() as f:
        return list(csv.DictReader(f, delimiter='\t'))


def js(name):
    return json.loads((data/(name+'.js')).read_text().split('=', 1)[1].rstrip(';\n'))


def metric(name, unit, source, year=None):
    return dict(name=name, label=name, unit=unit, sourceId=source, year=year)


moe = 'moe-science-2016'
insurance = 'health-insurance-2021'
sources = [
    dict(id=moe,title='教育部 · 2017年高等学校科技统计资料汇编',url='https://www.moe.gov.cn/jyb_xwfb/moe_2082/siju/kxjsxxs/gdxxkjtjzl/201805/W020180522573775990138.pdf',note='2016年理工农医及附属医院。表55至57逐行列科技经费和人力，表61另列直属高校的研究与发展项目。源表金额千元，图鉴换算为万元。'),
    dict(id=insurance,title='国家卫生健康委 · 2022中国卫生健康统计年鉴，表13-2',url='https://www.nhc.gov.cn/mohwsbwstjxxzx/tjtjnj/202305/49beded3bd984669bfe9089c6f231cf5/files/1740022550235_90098.pdf#page=336',note='2021年末各地区参保登记人数，按制度和在职/退休区分。'),
    dict(id='scenic-visits',title='中国风景名胜区协会 · 2023年国家级风景名胜区旅游发展报告，表8',url='https://www.china-npa.org/uploads/1/file/public/202404/20240429143956_3ii83t7652.pdf#page=40',note='协会报告所列九处景区年度客流，以万人次公布，换算为人次。'),
    dict(id='beijing-park-oct24',title='北京市园林绿化局 · 2024年国庆七日公园接待量',url='https://www.beijing.gov.cn/ywdt/gzdt/202410/t20241010_3915770.html'),
    dict(id='beijing-park-may24',title='北京市公园管理中心 · 2024年五一公园接待量',url='https://gygl.beijing.gov.cn/xxgk/xxgk_gyxx/202405/t20240506_3661737.html'),
    dict(id='wuyi-accounts24',title='福建武夷山国家公园管理局 · 2024年度单位决算，第9页',url='https://wysgjgy.fj.gov.cn/zwgk/jcgh/202509/P020250916644571488711.pdf#page=9'),
    dict(id='panda-education24',title='国家林草局 · 大熊猫国家公园四川园区自然教育与生态体验',url='https://www.forestry.gov.cn/c/www/dfdt/638916.jhtml'),
    dict(id='tiger-museum25',title='国家林草局 · 珲春东北虎豹自然科普馆',url='https://www.forestry.gov.cn/lyj/1/lcdt/20261022/693025.html'),
    dict(id='angsai23',title='山水自然保护中心 · 2023年报，昂赛社区项目',url='https://www.shanshui.org/wp-content/uploads/2024/11/20241112042832982.pdf#page=16')
]
schools={r['学校']:r for r in tsv(scripts/'university-roster-2024.tsv')}
campuses={r['name']:r for r in js('campuses')['items']}
places={r['id']:r for r in js('places')['items']}
rd={r['name'].replace('(', '（').replace(')', '）'):r for r in tsv(scripts/'inputs'/'moe-research-projects-2016.tsv')}
research=[]
research_metrics={k:metric(name,unit,moe,2016) for k,name,unit in [
    ('scienceSpend','科技经费内部支出','万元'),('rdFte','研究与发展人员','人年'),('staff','教学与科研人员','人'),('scientists','教学科研人员中科学家与工程师','人'),
    ('funding','当年拨入科技经费','万元'),('government','其中政府资金','万元'),('enterprise','其中企事业单位委托','万元'),
    ('rdProjects','研究与发展项目','项'),('researchSpend','研究与发展项目当年支出','万元'),('basicSpend','其中基础研究项目支出','万元')]}
for i,r in enumerate(tsv(scripts/'inputs'/'moe-science-2016.tsv')):
    name=r['name'].replace('(', '（').replace(')', '）');roster=schools.get(name);campus=campuses.get(name)
    item=dict(id='moe16-'+str(i+1),name=name,year=2016,sourceId=moe,scope='逐校理工农医科技活动，含附属医院',pdfPage=int(r['pdfPage']),staff=int(r['staff']),scientists=int(r['engineers']),rdFte=int(r['rdFte']))
    for key,col in [('scienceSpend','scienceSpend'),('funding','fundingAnnual'),('government','government'),('enterprise','enterprise')]:
        item[key]=int(r[col])/10
    if roster:
        item.update(provinceId=roster['标识码'][2:4]+'0000',schoolCode=roster['标识码'],location=roster['所在地'])
    if campus:
        item.update(facilityId=campus['id'],lon=campus['lon'],lat=campus['lat'],coordinatePrecision=campus['coordinatePrecision'])
    if name in rd:
        extra=rd[name];item.update(rdProjects=int(extra['rdProjects']),researchSpend=int(extra['rdExpense'])/10,basicSpend=int(extra['basicExpense'])/10)
    research.append(item)

parks=[]
def observation(name, province, year, value, group, source, place=None, facility=None, scope=None, bound=False, period=None):
    row=dict(id='visit-'+str(len(parks)+1),name=name,provinceId=province,year=year,scope=scope or group,comparisonGroup=group,sourceId=source)
    row['visitsLowerBound' if bound else 'visits']=value
    if period:row['period']=period
    if place:
        r=places[place];row.update(placeId=place,lon=r['lon'],lat=r['lat'])
    if facility:row['facilityId']=facility
    parks.append(row)

for name,prov,old,new,place in [
    ('青城山—都江堰风景名胜区及青城后山','510000',938.88,1069.27,'whc-1001'),('九寨沟风景名胜区','510000',50.17,442.39,'whc-637'),
    ('黄龙国家级风景名胜区','510000',62.05,279.32,'whc-638'),('乐山大佛风景名胜区','510000',425,694,None),('泰山风景名胜区','370000',417.60,861.90,'whc-437'),
    ('新疆天山天池风景名胜区','650000',330.14,265.72,None),('武夷山风景名胜区','350000',341.14,447.92,'whc-911'),
    ('修武县云台山风景名胜区','410000',239,346.60,None),('嵩山风景名胜区','410000',380.16,545.22,None)]:
    for year,visits in [(2019,old),(2023,new)]:
        observation(name,prov,year,round(visits*10000),'协会调查的风景名胜区 · 全年','scenic-visits',place,scope=name+'接待客流')
for name,value,place in [('天坛公园',950900,'whc-881'),('颐和园',940700,'whc-880'),('圆明园遗址公园',628400,None)]:
    observation(name,'110000',2024,value,'北京市重点公园 · 国庆七日','beijing-park-oct24',place,period='10月1日至7日')
for name,value,place in [('颐和园',750000,'whc-880'),('天坛公园',700000,'whc-881'),('北京动物园',413000,None)]:
    observation(name,'110000',2024,value,'北京市属公园 · 五一五日','beijing-park-may24',place,period='5月1日至5日')
observation('武夷山国家公园主景区','350000',2024,3231400,'国家公园主景区入园','wuyi-accounts24',facility='park-wuyishan')
observation('大熊猫国家公园四川园区','510000',2024,4400000,'四川园区自然教育与生态体验访客','panda-education24',facility='park-panda',bound=True)
observation('珲春东北虎豹自然科普馆','220000',2025,150000,'单馆接待游客','tiger-museum25',facility='park-tiger-leopard',bound=True)
observation('昂赛大猫谷社区发展项目','630000',2023,182,'澜沧江源园区昂赛社区项目参加人次','angsai23',facility='park-sanjiangyuan')
health_meta={k:{**metric(n,u,insurance,2021),'topic':'医疗保障','description':'年末按参保地登记。参保地可能与常住地不同。'} for k,n,u in [
    ('insuredTotal','基本医保参保人数','万人'),('insuredResident','城乡居民基本医保参保','万人'),('insuredEmployee','职工基本医保参保','万人'),('insuredWorking','在职职工参保','万人'),('insuredRetired','退休人员参保','万人'),('fundIncome','职工医保基金收入','亿元'),('fundExpense','职工医保基金支出','亿元'),('fundBalance','职工医保基金累计结存','亿元')]}
provinces={r['name']:r['id'] for r in js('stats')['provinces']}
health={provinces[r['province']]:{k:float(r[k]) for k in health_meta} for r in tsv(scripts/'inputs'/'health-insurance-2021.tsv')}
output=dict(research=research,parks=parks,metrics=dict(research=research_metrics,parkVisits=dict(visits=dict(name='接待人次',unit='人次'),visitsLowerBound=dict(name='报道人数超过',unit='人次'))),health=dict(metrics=health_meta,provinces=health,national=dict(zip(health_meta,[136297,100866,35431,26106,9324,19003.1,14746.7,29439.7]))),sources=sources)
assert len(research)==1815 and sum(r['rdFte'] for r in research)==391226 and sum(round(r['scienceSpend']*10) for r in research)==125127407
assert round(sum(r.get('researchSpend',0) for r in research)*10)==36967033
assert len(health)==31 and all(abs(v['insuredResident']+v['insuredEmployee']-v['insuredTotal'])<0.2 for v in health.values())
(data/'rankings.js').write_text('window.CIV_RANKINGS='+json.dumps(output,ensure_ascii=False,separators=(',',':'))+';\n')
