"""Build the offline county and prefecture livelihoods tables from archived observations.

Run with Python 3 and Node.js. Archived tabulations retain source IDs and original
observation periods. The original census workbook is shared with build_census.py.
"""
import argparse
import csv
import json
import math
import subprocess
from datetime import date
from itertools import accumulate
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / 'scripts/livelihood-data'
OUTPUT = ROOT / 'dist/data/livelihood.js'
RENT_REPO = 'https://github.com/shuijingoj/creprice_HousePriceData/tree/c1ada7635b16370039264cdf49a0ffda787d4092'
LISTING_REPO = 'https://github.com/changao1/70-China-cities-housing-index-data-by-national-bureau-of-statistics/blob/ea4ab25ca2ceabfeb37b6a392f8a83c3aeca89f8/supplementary/'

def source(key, title, url, note):
    return dict(id=key, title=title, name=title, url=url, note=note)

SOURCES = [
    source('livelihood-sh-rent-2010','上海市第六次全国人口普查资料 · 长表 9-5','https://tjj.sh.gov.cn/huibian/html/B0905.htm','按租房家庭户每月租房费用分八档。2010 年原十八区县逐档加总可复核全市户数。'),
    source('livelihood-sh-rent-2020','上海市人口普查年鉴 2020 · 长表 9-5','https://tjj.sh.gov.cn/tjnj/2020rktjnj/BNJc-9-5.xls','按租房家庭户每月租房费用分十档，含 16 个区。各区合计等于七普分县长表住房来源为租赁的家庭户数。'),
    source('livelihood-exit','社会科学文献出版社 · 中国减贫研究数据库','https://www.jianpincn.com/skwx_jp/County.aspx?name=%25u79F0%25u591A%25u53BF','832 个国家级贫困县目录所附逐县正式退出日期。此日期与上一考核年度可能不同。'),
    source('livelihood-poverty-profile','中国减贫研究数据库 · 贫困县县情与脱贫进度','https://www.jianpincn.com/skwx_jp/County.aspx?name=%25u534E%25u6C60%25u53BF','逐县链接附于观测记录。采用资料明确给出的年份、历史发生率或当年剩余贫困人口。综合贫困发生率遵照原文另列。'),
    source('livelihood-huachi-poverty','华池年鉴 2020 · 2019 年扶贫开发','https://gsdfszw.org.cn/gsxnj/qys_306/hcnj/202403/P020240328550704210049.pdf#page=176','年鉴明确为综合贫困发生率 0.43%，年末剩余 182 户 490 人，采用其准确指标名称。'),
    source('livelihood-compiled-incomes','聚汇数据 · 分地区城乡居民人均可支配收入','https://www.gotohui.com/ranking?category=life','从各市按年公开的区县收入榜摘录，逐条附原数据详情链接。同一观测优先采用本项目收录的政府年鉴。'),
    source('livelihood-jiangsu','2025 江宁统计年鉴 · 江苏各县市区居民收入附表','https://www.jiangning.gov.cn/sjfb/tjnj/202511/P020251105401626891883.pdf#page=224','2024 年分县市区全体、城镇、农村居民人均可支配收入，单位元。原表缺项留空。'),
    source('livelihood-gansu','2025 华池统计年鉴 · 甘肃各地县城乡居民收入附表','https://www.hcx.gov.cn/Upload/main/InfoPublicity/PublicInformation/File/2026/01/05/2025%E5%B9%B4%E7%BB%9F%E8%AE%A1%E5%B9%B4%E9%89%B4.pdf#page=250','2024 年城镇和农村居民分别统计，本表不推算全体居民收入。'),
    source('livelihood-quanzhou','泉州统计年鉴 2025 · 表 4-10 各县市区居民人均可支配收入','https://tjj.quanzhou.gov.cn/tsys/UpLoadFiles/43sjfb/129ndsj/qztjnj2025/cn/html/0410_4-10.html','采用 2024 年列。鲤城不含开发区，县域排除台商投资区时遵循原表标注。'),
    source('livelihood-nbs70','国家统计局 · 2024 年 12 月 70 城商品住宅销售价格变动','https://www.stats.gov.cn/xxgk/sjfb/zxfb2020/202501/t20250117_1958323.html','市辖区调查范围，以房屋买卖合同网签等资料编制。环比、同比及全年平均的基期分别为上月、上年同月、上年同期。'),
    source('livelihood-creprice','中国房价行情 · 市、区住宅出售和出租行情归档',RENT_REPO,'2014 年 3 月至 2019 年 3 月的市场供给栏。租金按元/平方米·月或元/月，出售按元/平方米。供给套数为平台统计样本。'),
    source('livelihood-58','58 同城 · Chang Gao 汇编年度住宅挂牌单价',LISTING_REPO+'58tongcheng_city_avg_price_annual_2010-2024.csv','年度挂牌价，2010–2024 年。各年覆盖不同，与其他平台分列。'),
    source('livelihood-anjuke','安居客 · Chang Gao 汇编年度住宅挂牌单价',LISTING_REPO+'anjuke_city_avg_price_annual_2015-2024.csv','年度挂牌价，2015–2024 年。价格代表平台样本，非成交、评估或全部存量住房价值。'),
    source('livelihood-gotohui-xtop','聚汇数据 · 2026 年 11 月全国县级房价公开榜','https://fangjia.gotohui.com/xtop','保留公开榜中匹配到县名的观测。2026 年 11 月截面，榜单按价格排名，未收录地区留空。页面按月更新。'),
    source('livelihood-gotohui-qtop','聚汇数据 · 2026 年 11 月全国区级房价公开榜','https://fangjia.gotohui.com/qtop','保留公开榜中能匹配到城市与区的观测。页面未明示成交样本，属于网站房价指标。'),
    source('livelihood-house-annual','聚汇数据 · 城市年度房价与分县区房价表','https://fangjia.gotohui.com/years/300/2024/','县区取原表年度均价列，城市取 2024 年逐月二手房和新房列。县区的“年度均价”未明示市场样本和成交口径。每项附对应城市的年度表。'),
    source('livelihood-house-report','中国房价行情 · 2024 年 12 月各城市房地产数据报告','https://www.creprice.cn/report/cd/2024-12.html','各城市月报的住宅房价、房租和分区县单价。城市辖下的排行榜通常只展示前十名，覆盖与本地市场样本相关。图表中按万元表示的报价保留原文精度。'),
    source('livelihood-qingpu','上海市青浦区统计局 · 2024 年统计公报','https://www.shqp.gov.cn/stat/stat/upload/202504/0415_153515_670.pdf#page=10','2024 年全区新建商品住宅销售均价。'),
    source('livelihood-baiyin','白银市人民政府 · 白银市2025年度住房发展计划附表2','https://www.baiyin.gov.cn/cms_files/filemanager/20891329/attach/20253/8b2765702cc149adb6d12b9a2bef1366.pdf#page=44','2024 年按县区新建商品住房销售均价，附表保留 2021 至 2024 年。正式文件地址随归档资料记录。'),
]
def metric(name,unit,period,source_id,note):
    return dict(name=name,unit=unit,year=period if isinstance(period,int) or '–' in period else int(period[:4]),period=period,sourceId=source_id,description=note)
METRICS = {}
PREF_METRICS = {}
RENT_BANDS = {
    2010: dict(lowerBounds=[0,100,200,500,1000,1500,2000,3000],
               labels=['100元以下','100–200元','200–500元','500–1,000元',
                       '1,000–1,500元','1,500–2,000元','2,000–3,000元','3,000元以上']),
    2020: dict(lowerBounds=[0,200,500,1000,2000,3000,4000,6000,8000,10000],
               labels=['200元以下','200–499元','500–999元','1,000–1,999元','2,000–2,999元',
                       '3,000–3,999元','4,000–5,999元','6,000–7,999元','8,000–9,999元','10,000元及以上']),
}
def register_housing_defs():
    for year in RENT_BANDS:
        src='livelihood-sh-rent-'+str(year)
        METRICS[f'rentMedianLower{year}']=metric(f'租房家庭户月租中位档下界（{year}）','元/户·月',year,src,'六普、七普上海长表按租房费用档统计。数值为中位家庭户落入的原表档次的下界，首档下界记为零。完整档次见租金分布。')
        METRICS[f'rentAtLeast1000Pct{year}']=metric(f'月租在千元及以上档的租房家庭户（{year}）','%',year,src,'以该地区本期长表中报告租房费用的家庭户为分母。')
    for k,label in [('rentSourcePct','租赁'),('selfBuiltPct','自建'),('boughtPct','购买'),('giftPct','继承或赠予'),('otherTenurePct','其他'),('ownerSourcePct','自建、购买或继承赠予')]:
        METRICS[k]=metric('住房来源为'+label+'的家庭户','%',2020,'census-panel','第七次人口普查长表，分母为当地长表样本家庭户数。住房来源衡量取得途径。')
    for k,label in [('pipedWaterPct','住房内有管道自来水'),('kitchenPct','住房内有厨房'),('toiletPct','住房内有厕所'),('bathingPct','住房内有洗澡设施'),('liftPct','所在建筑有电梯')]:
        METRICS[k]=metric(label+'的家庭户','%',2020,'census-panel','第七次人口普查长表，以当地长表样本家庭户数作分母。')
    for key,n in [('incomeAll','全体'),('incomeUrban','城镇'),('incomeRural','农村')]:
        METRICS[key]=metric(n+'居民人均可支配收入','元/人·年',2024,'livelihood-jiangsu','2024 年名义可支配收入，按收入原表所列居民范围。各行另存本地表的来源。')
        if key!='incomeAll':
            METRICS[key+'2025']=metric(n+'居民人均可支配收入（2025）','元/人·年',2025,'livelihood-compiled-incomes','2025 年名义可支配收入，保留各市公开表的县区数据与逐项详情。')
    METRICS['povertyExitYear']=metric('原贫困县正式退出公告年份','年','2017–2020','livelihood-exit','取名录给出的正式退出日期。年份代表县级政策认定事件，不能解读为贫困人口占比。')
    for key,label in [('marketQuote','房价公开榜月均价'),('marketNewQuote','房价公开榜新房均价')]:
        METRICS[key]=metric(label,'元/平方米','2026-11','livelihood-gotohui-xtop','仅限两份县、区公开榜的 2026 年 11 月记录。原表未说明是成交还是挂牌，覆盖偏向价格居前的地区。')
    METRICS['newSaleOfficial']=metric('新建商品住宅销售均价','元/平方米',2024,'livelihood-qingpu','本地统计机关或住房发展规划公布的县区实际销售均价。')
    METRICS['marketAnnual2024']=metric('平台住宅年度均价','元/平方米',2024,'livelihood-house-annual','聚汇对应城市的辖区房价表，采用原表年度均价。该列未说明二手房或新房的样本构成。')
    for defs,prefix in [(METRICS,'report'),(PREF_METRICS,'pref')]:
        for key,label,unit in [('RentSqm2024','住宅月租金单价','元/平方米·月'),('SaleSqm2024','住宅出售单价','元/平方米')]:
            defs[prefix+key]=metric(label+'（2024年12月）',unit,'2024-12','livelihood-house-report','中国房价行情平台公开住宅市场月报，县区取各城市分别公布的排名。')
    for key,label in [('usedMarketSqm','二手房'),('newMarketSqm','新房')]:
        PREF_METRICS[key]=metric(label+'平台月均价','元/平方米','2024-12','livelihood-house-annual','各地市年度页按月列出的平台指标，保留 2024 年各有值月份。')
    for prefix,defs in [('district',METRICS),('city',PREF_METRICS)]:
        for k,name,unit in [('AskingRentSqm','挂牌租金单价','元/平方米·月'),('AskingRentUnit','挂牌套均月租金','元/月'),('AskingSaleSqm','挂牌出售单价','元/平方米'),('RentListings','在租供给样本','套'),('SaleListings','在售供给样本','套')]:
            defs[prefix+k]=metric(name,unit,'2019-02','livelihood-creprice','中国房价行情的供给栏。固定显示 2019 年 2 月，历史序列按实际出现的月份保留，挂牌值与成交值分列。')
    for k,s,p in [('ask58','58 同城','livelihood-58'),('askAnjuke','安居客','livelihood-anjuke')]:
        PREF_METRICS[k]=metric(s+'住宅年均挂牌价','元/平方米',2024,p,'2024 年本平台的年度挂牌单价，历史年度保留在序列中。')
    for prefix,title in [('new','新建商品住宅'),('used','二手住宅')]:
        for tail,comparison,base in [('Mom','12月环比','上月'),('Yoy','12月同比','上年同月'),('Annual','全年平均','上年同期')]:
            PREF_METRICS[prefix+'Home'+tail]=metric(title+'销售价格指数·'+comparison,'指数','2024-12','livelihood-nbs70',base+'为 100，70 城调查范围为市辖区。')
register_housing_defs()
ALIASES={'东乡县':'622926','龙胜县':'450328','那曲市色尼区':'540602','大柴旦行委':'632857',
         '贡山县':'533324','兰坪县':'533325','双江县':'530925','上饶县':'361104','万山特区':'520603'}
def input_rows(name):
    with (INPUT/name).open() as f:
        return list(csv.DictReader(f,delimiter='\t'))

def add_rent_distributions(counties,census):
    rental_2020={id:raw[7] for id,_,_,_,raw in census['counties']}
    city_totals={2010:[48515,81211,96852,35681,24353,15564,11227,7531],
                 2020:[24681,38752,66102,82013,46624,36289,34269,10031,4298,6247]}
    observed={yr:[0]*len(totals) for yr,totals in city_totals.items()}
    grouped={}
    names=set()
    for row in input_rows('census-rent-bands.tsv'):
        yr=int(row['year'])
        id=row['censusId']
        name=row['sourceName']
        counts=list(map(int,row['bandCounts'].split(',')))
        assert (yr,name) not in names and counties[id]['provinceId']=='310000'
        assert len(counts)==len(RENT_BANDS[yr]['labels']) and all(n>=0 for n in counts)
        assert sum(counts)==int(row['renterHouseholds'])
        names.add((yr,name))
        rec=grouped.setdefault((id,yr),dict(counts=[0]*len(counts),sourceNames=[]))
        rec['sourceNames'].append(name)
        for i,n in enumerate(counts):
            rec['counts'][i]+=n
            observed[yr][i]+=n
    assert observed==city_totals
    for (id,yr),dist in grouped.items():
        bounds=RENT_BANDS[yr]['lowerBounds']
        counts=dist['counts']
        n=sum(counts)
        assert n>0 and (yr!=2020 or n==rental_2020[id])
        cumulative=list(accumulate(counts))
        first=next(i for i,total in enumerate(cumulative) if total>=(n+1)//2)
        second=next(i for i,total in enumerate(cumulative) if total>=n//2+1)
        # Publish a single median bracket only if both middle ranks fall inside it.
        dist.update(households=n,medianBand=first if first==second else None)
        county=counties[id]
        county.setdefault('rentDistributions',{})[yr]=dist
        if first==second:
            county[f'rentMedianLower{yr}']=bounds[first]
        county[f'rentAtLeast1000Pct{yr}']=round(sum(counts[bounds.index(1000):])*100/n,3)

def main(check=False):
    # Use the distributed census for the denominator, geographic keys and real zeros.
    js="""global.window=global;require(process.argv[1]);const d=CIV_CENSUS;console.log(JSON.stringify({counties:d.counties.map(c=>[c.id,c.name,c.provinceId,c.prefectureId,c.raw.slice(137)]),prefectures:d.prefectures.map(c=>[c.id,c.name,c.provinceId])}));"""
    census=json.loads(subprocess.check_output(['node','-e',js,str(ROOT/'dist/data/census.js')]))
    counties={}
    for id,name,province,pref,raw in census['counties']:
        r=dict(id=id,censusId=id,name=name,provinceId=province,prefectureId=pref,year=2020,metricSources={})
        total=raw[0];counts=raw[7:12]
        if total and len(counts)==5:
            assert all(v is None or 0 <= v <= total for v in raw[1:12]), id
            if all(v is not None for v in counts):
                assert sum(counts)==total, id
            for key,value in zip(('pipedWaterPct','kitchenPct','toiletPct','bathingPct','liftPct'),raw[1:6]):
                if value is not None:r[key]=round(value*100/total,3)
            for k,n in zip(['rentSourcePct','selfBuiltPct','boughtPct','giftPct','otherTenurePct'],counts):
                if n is not None:r[k]=round(n*100/total,3)
            if all(v is not None for v in counts[1:4]):r['ownerSourcePct']=round(sum(counts[1:4])*100/total,3)
        counties[id]=r
    add_rent_distributions(counties,census)
    prefs={i:dict(id=i,censusId=i,name=n,provinceId=p,year=2024,metricSources={}) for i,n,p in census['prefectures']}
    roster=[]
    for r in input_rows('poverty-exits.tsv'):
        id=r['censusId'] or ALIASES.get(r['sourceName']);announced=date.fromisoformat(r['announced'])
        assert 2017<=announced.year<=2020
        roster.append(dict(name=r['sourceName'],provinceId=r['provinceId'],censusId=id,announced=announced.isoformat()))
        if id:
            c=counties[id]; assert c['provinceId']==r['provinceId'] and 'povertyExitYear' not in c
            c.update(povertyExitYear=announced.year,povertyExitDate=announced.isoformat(),povertySourceName=r['sourceName'])
    assert len(roster)==832 and len({(r['provinceId'],r['name']) for r in roster})==832
    tables={'county':(counties,METRICS),'prefecture':(prefs,PREF_METRICS)}
    seen=set()
    profile_ids={r['name']:r['censusId'] for r in roster}
    for a in input_rows('poverty-history.tsv'):
        name=a['sourceName']; year=int(a['year']); kind=a['kind']; id=profile_ids[name]
        if not id:continue
        # The primary county yearbook identifies this shorthand profile rate as composite.
        if name=='华池县' and year==2019 and kind=='rate':kind='composite'
        prefix,label,unit={
            'rate':('povertyRate','贫困发生率','%'),
            'composite':('povertyComposite','综合贫困发生率','%'),
            'people':('poorResidents','剩余贫困人口','人')
        }[kind]
        key=f'{prefix}{year}'
        METRICS[key]=metric(f'{label}（{year}）',unit,year,'livelihood-poverty-profile','减贫资料明确报告的县域历史观测。发生率采用原文口径，综合发生率另列；人口以原文精度换算为人。各年度覆盖取决于公开县情。')
        val=float(a['value'])
        assert 2013<=year<=2020 and key not in counties[id]
        assert math.isfinite(val) and val>=0 and (val.is_integer() if kind=='people' else val<=100)
        counties[id][key]=int(val) if val.is_integer() else val
        url='https://www.jianpincn.com/skwx_jp/County.aspx?name='+''.join('%25u'+format(ord(c),'04X') for c in name)
        counties[id].setdefault('metricUrls',{})[key]=url
    local=next(s for s in SOURCES if s['id']=='livelihood-huachi-poverty')
    assert counties['621023'].get('povertyComposite2019')==0.43
    counties['621023']['poorResidents2019']=490
    for key in ('povertyComposite2019','poorResidents2019'):
        counties['621023']['metricUrls'][key]=local['url']
        counties['621023']['metricSources'][key]=local['id']
    for a in input_rows('income-comparisons.tsv'):
        id,key,period=a['id'],a['field'],a['year']; val=float(a['value']); rec=counties[id]
        assert str(METRICS[key]['period'])==period and key not in rec and math.isfinite(val) and val>0
        assert a['detail'].startswith('https://www.gotohui.com/life/show-') and a['url'].endswith('/'+period)
        seen.add(('county',id,key,period))
        rec[key]=int(val) if val.is_integer() else val
        rec['metricSources'][key]='livelihood-compiled-incomes'
        rec.setdefault('metricUrls',{})[key]=a['detail']
    for a in input_rows('housing-supplement.tsv'):
        scope,id,key,period=a['scope'],a['id'],a['field'],a['period']
        recs,defs=tables[scope]; rec=recs[id]; val=float(a['value']); val=int(val) if val.is_integer() else val
        observation=(scope,id,key,period)
        assert observation not in seen and key in defs and math.isfinite(val) and val>0
        assert a['url'].startswith('https://')
        seen.add(observation)
        if key in ('usedMarketSqm','newMarketSqm'):
            assert len(period)==7 and period[:5]=='2024-' and 1<=int(period[5:])<=12
            rec.setdefault('history',{}).setdefault(key,[]).append([period,val])
            rec.setdefault('metricUrls',{})[key]=a['url']
        else:
            assert period==str(defs[key]['period'])
        if period==str(defs[key]['period']):
            rec[key]=val
            rec.setdefault('metricUrls',{})[key]=a['url']
    source_ids={s['id'] for s in SOURCES}
    for a in input_rows('observations.tsv'):
        scope,id,key,period=a['scope'],a['id'],a['field'],a['period']
        units,defs=tables[scope];assert id in units and key in defs,(scope,id,key)
        record=units[id];val=float(a['value']);val=int(val) if val.is_integer() else val
        assert math.isfinite(val) and val>=0 and a['source'] in source_ids
        k=(scope,id,key,period)
        if k in seen:raise ValueError('Duplicate observation: '+str(k))
        seen.add(k)
        if key.startswith(('ask','district','city')):
            record.setdefault('history',{}).setdefault(key,[]).append([period,val])
        else:
            assert period==str(defs[key]['period'])
        if period==str(defs[key]['period']):
            record[key]=val
            if a['source']!=defs[key]['sourceId']:record['metricSources'][key]=a['source']
    for id,val in [('310118',50359),('620422',5039),('620421',5537),('620423',4745),('620403',5127)]:
        counties[id]['newSaleOfficial']=val
        if id!='310118':counties[id]['metricSources']['newSaleOfficial']='livelihood-baiyin'
    for records in (counties,prefs):
        for r in records.values():
            for series in r.get('history',{}).values():
                series.sort(key=lambda pair:pair[0])
            keys=[k for k in r if k in METRICS or k in PREF_METRICS]
            ds=METRICS if records is counties else PREF_METRICS
            r['sources']=list(dict.fromkeys(r['metricSources'].get(k,ds[k]['sourceId']) for k in keys))
    output=dict(metrics=METRICS,prefectureMetrics=PREF_METRICS,sources=SOURCES,rows=list(counties.values()),prefectures=[r for r in prefs.values() if r['sources'] or r.get('history')],povertyRoster=roster,rentBands=RENT_BANDS)
    payload=('window.CIV_LIVELIHOOD='+json.dumps(output,ensure_ascii=False,separators=(',',':'),allow_nan=False)+';\n').encode('utf-8')
    if check:
        if not OUTPUT.exists() or OUTPUT.read_bytes()!=payload:
            raise SystemExit('Distributed livelihood data differs from the archived tables. Run the builder.')
    else:
        with NamedTemporaryFile(dir=OUTPUT.parent,delete=False) as tmp:
            tmp.write(payload)
        replacement=Path(tmp.name)
        replacement.chmod(0o644)
        replacement.replace(OUTPUT)
    print('County observations', {k:sum(k in r for r in counties.values()) for k in METRICS})
    print('Prefecture observations', {k:sum(k in r for r in prefs.values()) for k in PREF_METRICS})
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',action='store_true',help='check the distributed file without modifying it')
    main(parser.parse_args().check)
