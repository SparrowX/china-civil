"""Build the offline municipal commuting comparison from both editions' tabulations.

2021–2023 observations use the three-year tables of the 2024 edition, PDF pages
27,29,31,35,37,39,41,45,47 (counting the cover). The 2024 observations use
the publisher's 2025 edition, page images P25,27,29,33,35,37,39,43,45,49.
The input preserves missing observations; there is no population extrapolation.
"""
from pathlib import Path
import csv
import gzip
import json
import subprocess

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / 'scripts/inputs/commuting-city-series.tsv'
YEARS = [2021, 2022, 2023, 2024]
METRIC_SPECS = [
    ('commuteMinutes','单程平均通勤时耗','分钟','居所至就业地点的早高峰全方式单程出行时间，按监测样本取平均。',29),
    ('commuteDistance','单程平均通勤距离','公里','各通勤起终点间的平均路网距离。两端直线距离 2.5 公里以内按骑行路网计算，较远的按小汽车路网计算。',37),
    ('within45Share','45 分钟以内通勤比重','%','单程通勤可在45分钟以内完成的人，占监测的中心城区通勤人口的比重。',25),
    ('over60Share','60 分钟以上通勤比重','%','单程通勤超过60分钟的人，占监测的中心城区通勤人口的比重。',27),
    ('within5kmShare','5 公里以内通勤比重','%','居住到工作地的单程路网距离短于5公里的人，占监测的中心城区通勤人口的比重。',39),
    ('transit45Share','45 分钟公交服务可达比重','%','门到门公交路线规划不超过45分钟的人，占监测的中心城区通勤人口的比重。方式包括轨道和公共汽电车，含接驳、候车与换乘。',45),
    ('rail800Share','职住两端均在轨道站 800 米内','%','居所、工作地两端均在轨道站点800米覆盖范围内的通勤者占比，仅列原报告有数值的城市。',43),
    ('separationDistance','职住分离度','公里','在观测职住空间布局上重新匹配居所与就业地点，得到理论可实现的最小平均通勤距离。',35),
    ('radius','通勤空间半径','公里','以覆盖90%中心城区通勤人口居住与工作分布的椭圆长轴衡量通勤空间。',33),
    ('intercityCommuters','每日跨市通勤人口','万人','2024 年研究覆盖22个超大、特大城市。市界两侧的进城和出城通勤人口合计。重庆以报告所定义的重庆都市圈边界为界。各城市数值存在共同通勤者，不宜跨城求和。',49),
    ('intercityInboundShare','跨市通勤中进城工作比重','%','每日跨市到本市工作的人数，除以同市进城与出城通勤人口之和。图中未标出可读数值的城市留空。',49),
]
OLD='commuting-2023-observations'
NEW='commuting-2024-observations'
SOURCE_2025='https://huiyan.baidu.com/boswebsite/cms/report/2025tongqin/'
IMAGE_2025='https://huiyan.baidu.com/cms/report/2025tongqin/'
SOURCES=[
    {'id':OLD,'title':'中国城市规划设计研究院等 ·《2024年度中国主要城市通勤监测报告》','url':'https://renqi.map.baidu.com/reports/landing?id=178','note':'采用同一报告的2021–2023年对照列；轨道覆盖表只列2022、2023年。2023年监测期为9–11月。'},
    {'id':NEW,'title':'中国城市规划设计研究院等 ·《2025年度中国主要城市通勤监测报告》','url':SOURCE_2025,'note':'观测为2024年9–11月，城市指标及跨市通勤规模均按发布图表读取。表中的城市对照口径为各城市各自的中心城区，无全国总体外推。'}
]
LOCAL_ID='commuting-2017-local'
SOURCES.append({'id':LOCAL_ID,'title':'Chen、Gu、Zou · 中国职住通勤都市圈研究复现数据（2017）','url':'https://doi.org/10.17632/9ng8663r8c.1',
    'note':'2017 年 9–11 月手机位置识别职住地；县和乡镇域内就业比例取作者公开的完整比例表。500 个县级起讫对和 3,000 个乡级起讫对是单独发布的随机样本。2015 年列来自当年人口抽样调查。作者发布版本 1，CC BY 4.0。'})

ZONE_ID='commuting-2017-zones'
SURVEY_ID='commuting-2015-survey'
SOURCES.extend([
    {'id':ZONE_ID,'title':'Chen、Gu、Zou · 2017 年全国通勤群成员、人口面积与研究中心点','url':'https://doi.org/10.17632/9ng8663r8c.1',
     'note':'作者发布的 10% 阈值县域整合表与中心点表；以作者 2022 年工作论文的人口和密度门槛标记 537 个都市区。作者数据版本 1，CC BY 4.0。'},
    {'id':SURVEY_ID,'title':'Chen、Gu、Zou · 2015 年全国 1% 人口抽样调查研究样本，县级汇总','url':'https://data.mendeley.com/datasets/9ng8663r8c/1',
     'note':'来源为复现包 census2015_new_update.dta 的居住地、工作地、通勤方式及时间字段。本站仅发布汇总，源文件无抽样权重。CC BY 4.0。'},
    {'id':'commuting-survey-2015-codes','title':'2015 年县级行政区划代码历史表 · 民政部行政区划代码汇编','url':'https://github.com/yescallop/areacodes/blob/e2c2b2e1fb4ce1fb76e879aa0b80e229adaf950c/data/2015.txt',
     'note':'用于核实六位调查编码与县名，未核实县名的编码单列。'},
])
SURVEY_METRICS=[
    ('surveyWorkers','通勤方式与时间有效样本','人','报告通勤方式和时长、并有居住地编码的受访就业者人数。'),
    ('commuteMinutes','单程平均通勤时间','分钟','对应调查居住地所有有效回答的算术平均值，含报告为零分钟的回答。'),
    ('medianMinutes','单程通勤时间中位数','分钟','对应调查居住地所有有效回答的中位数。'),
    ('within45Share','45 分钟以内通勤样本比重','%','有效通勤回答中，所报单程时间小于等于 45 分钟的比例。'),
    ('over60Share','超过 60 分钟通勤样本比重','%','有效通勤回答中，所报单程时间大于 60 分钟的比例。'),
    ('odResidenceSample','居住地、工作地编码均有效样本','人','对应居住地样本中、同时提供工作地点代码的人数。'),
    ('sameCountyShare','居住与工作县级编码相同比重','%','在双方编码均有效的样本中，居住与工作的六位编码相同的比例。'),
]

LOCAL_JS="""
const countiesById = new Map();
data.counties = local.counties.map(([id, label, prefectureId, censusId, withinCountyShare]) => {
  const row = {id, name:label || id, provinceId:id.slice(0,2)+'0000', prefectureId, censusId,
    withinCountyShare, zoneId:null, year:2017, sourceId:'commuting-2017-local'};
  countiesById.set(id,row);
  return row;
});
data.towns = local.towns.map(([id, label, lon, lat, withinTownShare]) => {
  const county = countiesById.get(id.slice(0,6));
  return {id, name:label || id, countyId:county.id, censusId:county.censusId, provinceId:county.provinceId,
    prefectureId:county.prefectureId, lon, lat, withinTownShare, year:2017, sourceId:'commuting-2017-local'};
});
data.countyFlows=local.countyFlows.map(([from,to,commuters2017,survey2015,surveyWeighted2015]) =>
  ({from,to,commuters2017,survey2015,surveyWeighted2015}));
data.townFlows=local.townFlows.map(([from,to,commuters2017]) => ({from,to,commuters2017}));
data.zones=local.zones.map(([id,name,lon,lat,population,areaKm2,density,isMetro,countyIds,censusIds]) => {
  const anchor=countiesById.get(id);
  for (const countyId of countyIds) countiesById.get(countyId).zoneId=id;
  return {id,zoneId:id,name,anchorCountyId:id,anchorCensusId:anchor?.censusId || null,provinceId:id.slice(0,2)+'0000',
    prefectureId:anchor?.prefectureId || null,lon,lat,population,areaKm2,density,isMetro,countyIds,censusIds,
    countyCount:countyIds.length,threshold:10,year:2017,sourceId:'commuting-2017-zones'};
});
data.surveyCounties=local.surveyUnits.map(([id,label,censusId,surveyWorkers,commuteMinutes,medianMinutes,within45Share,over60Share,modeCounts,odResidenceSample,sameCountyShare]) => ({
  id,name:label || '调查编码 '+id,censusId,geography:label?'county':'survey-code',provinceId:id.slice(0,2)+'0000',
  surveyWorkers,commuteMinutes,medianMinutes,within45Share,over60Share,odResidenceSample,sameCountyShare,
  modeCounts,modeShares:modeCounts.map(n=>surveyWorkers?Math.round(n*1e6/surveyWorkers)/10000:null),year:2015,sourceId:'commuting-2015-survey'
}));
data.surveyFlows=local.surveyFlows.map(([from,to,sample])=>({from,to,sample,year:2015,sourceId:'commuting-2015-survey'}));
return data;
"""
def prefecture_lookup():
    file = ROOT/'dist/data/census.js'
    cmd = "global.window=global;require(process.argv[1]);process.stdout.write(JSON.stringify(CIV_CENSUS.prefectures.map(({id,name,provinceId})=>({id,name,provinceId}))));"
    records=json.loads(subprocess.check_output(['node','-e',cmd,str(file)]))
    return {r['name']:r for r in records}

def main():
    cities=prefecture_lookup()
    metrics={k:dict(label=label,name=label,unit=unit,description=desc,sourceId=NEW,
                    url=IMAGE_2025+f'P{page:02}.png') for k,label,unit,desc,page in METRIC_SPECS}
    by_city={}
    with INPUT.open(encoding='utf8',newline='') as f:
        for row in csv.DictReader(f,delimiter='\t'):
            city=row['city']
            assert city in cities,city
            year=int(row['year'])
            r=by_city.setdefault(city,{})
            assert year in YEARS and year not in r
            obs={k:float(row[k]) if row[k] else None for k in metrics}
            for k,value in obs.items():
                if value is None: continue
                assert value>=0 and (metrics[k]['unit']!='%' or value<=100)
                obs[k]=int(value) if value.is_integer() else value
            assert obs['within45Share']+obs['over60Share']<=100
            r[year]=obs
    assert len(by_city)==45
    rows=[]
    for name,history in by_city.items():
        geo=cities[name]
        for year in YEARS:
            history.setdefault(year,dict.fromkeys(metrics))
        rows.append(dict(**geo,prefectureId=geo['id'],year=2024,**history[2024],history=history))
    rows.sort(key=lambda x:x['id'])
    assert sum(r['intercityCommuters'] is not None for r in rows)==22
    assert sum(r['rail800Share'] is not None for r in rows)==42
    assert sum(r['history'][2021]['commuteMinutes'] is not None for r in rows)==44
    data=dict(year=2024,years=YEARS,rows=rows,metrics=metrics,sources=SOURCES,
        yearSources={y:NEW if y==2024 else OLD for y in YEARS},
        methodology='中心城区以通勤起终点至少一端位于中心城建成区为准。发布方据秋季连续三个月的位置服务和运营商手机信令识别职住地，以250米网格汇总。数据反映识别到的通勤样本，无法代表逐户普查。跨市通勤另取跨越行政边界的进城、出城人群。')
    data['countyMetrics']={'withinCountyShare':{'name':'居住者在本县就业比重','label':'居住者在本县就业比重','unit':'%','year':2017,'sourceId':LOCAL_ID}}
    data['townMetrics']={'withinTownShare':{'name':'居住者在本乡镇街道就业比重','label':'居住者在本乡镇街道就业比重','unit':'%','year':2017,'sourceId':LOCAL_ID}}
    data['localMethodology']='以识别到居所与工作地的通勤者为分母，计算居住在本行政单元的人中、也在本行政单元工作者的比例。六位代码和县名都一致时才映射到七普。乡级代码和地名采用作者的历史登记，未提供坐标时留空。'
    data['flowMethodology']='方向从居住地到工作地。公开样本包括县级500个起讫对和乡级3000个起讫对，均可含同地就业。人数为这些起讫对2017年的职住识别人数；2015年原始与加权调查样本单列。各地公开边数不能代表其全部通勤或全部去向。'
    data['zoneSourceId']=ZONE_ID
    data['surveySourceId']=SURVEY_ID
    data['zoneMethodology']='以 2017 年秋季识别的居住至就业通勤流为依据。从乡镇开始，将本地就业居民向另一单元通勤的比例超过 10% 的单元反复合并并更新流量。一个县须有过半人口落入同一乡镇群才可划入该群，同时考虑地域连续性。发布表含 1,594 个有县归属的群；按工作论文的人口至少 50 万、密度超过 100 人/平方公里筛出 537 个都市区。人口、面积和密度为作者县级归整表原值，人口年份为 2017。代表点来自作者中心坐标表，通勤区按研究锚点县命名。'
    data['zoneMethodUrl']='https://english.phbs.pku.edu.cn/uploadfile/2022/0329/20220329024835858.pdf'
    data['surveyMethodology']='2015 年全国 1% 人口抽样调查的研究子样本，以调查时登记的居住地、工作地代码前六位汇总。时间与方式取同时有两项有效回答及居住地的 1,612,824 名就业受访者；其中 1,418,145 人另有有效工作地可形成定向流。原始人数均未加权，方式比例以对应居住地有效通勤回答为分母。单程时长包含零分钟，未报告的地点保留缺失。无法与 2015 年县名登记核实的调查代码保留原编号，七普关联还须历史县名与六位代码都一致。仅用作工作地的编码，其居住地样本数为零，居住地均值、比重留空。'
    data['surveyModeNames']=['步行','自行车','电动自行车','摩托车','汽车','公共汽车','轨道交通','其他']
    data['surveyMetrics']={k:{'name':label,'label':label,'unit':unit,'description':desc,'sourceId':SURVEY_ID,'year':2015} for k,label,unit,desc in SURVEY_METRICS}
    local=gzip.decompress((ROOT/'scripts/inputs/commuting-local-2017.json.gz').read_bytes()).decode()
    rendered='window.CIV_COMMUTING=(()=>{\nconst data='+json.dumps(data,ensure_ascii=False,allow_nan=False,separators=(',',':'))+';\nconst local='+local+';\n'+LOCAL_JS+'})();\n'
    (ROOT/'dist/data/commuting.js').write_text(rendered)
    print(len(rows),'cities;',sum(v is not None for r in rows for y in YEARS for v in r['history'][y].values()),'observations in year-by-city tables')

if __name__=='__main__': main()
