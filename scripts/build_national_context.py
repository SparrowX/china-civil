"""Build the cited national context tab from published figures. Standard Python 3."""
import argparse
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
SOURCES=[
    ('social-pew','皮尤研究中心 · Measuring Religion in China','https://www.pewresearch.org/religion/2023/08/30/measuring-religion-in-china/','复核中国综合社会调查、中国家庭追踪调查及世界价值观调查已公布的成年受访者比例。题目、年份、样本覆盖不同。'),
    ('social-whitepaper','国务院新闻办公室 · 改革开放40年中国人权事业的发展进步','https://www.neac.gov.cn/seac/xwzx/201812/1130527.shtml','2018 年白皮书公布的全国估计、注册场所及院校数量。带“近”“余”的数据保留原文精度。'),
    ('social-veteran-jul','退役军人事务部 · 全国退役军人工作，2024 年 7 月','https://www.mva.gov.cn/sy/xx/bnxx/202407/t20240730_431783.html','全国六级退役军人服务体系，截至当时的服务机构及工作人员规模。'),
    ('social-veteran-dec','退役军人事务部 · 新时代新征程展现退役军人工作新担当新作为','https://www.mva.gov.cn/sy/xx/bnxx/202412/t20241216_458415.html','2024 年 12 月公布的建档、优待证及优惠服务累计数。服务对象范围包括退役军人和其他优抚对象。'),
    ('social-mof24','财政部 · 2024 年全国一般公共预算支出决算表','https://yss.mof.gov.cn/2024zyjs/202509/t20250904_3971520.htm','采用全国决算列。退役安置及管理属于社会保障和就业支出；国防支出另列。'),
    ('social-mof25','财政部 · 2025 年全国一般公共预算支出决算表','https://yss.mof.gov.cn/2025zyjs/202609/t20260916_3997526.htm','采用全国决算列。全国口径包括中央和地方。'),
    ('social-central24','财政部 · 国务院关于2024年中央决算的报告','https://bgt.mof.gov.cn/zhuantilanmu/rdwyh/ysbgjyszx/202506/t20250630_3966883.htm','采用中央本级国防支出决算。'),
    ('social-central25','财政部 · 2025 年中央一般公共预算支出决算表','https://yss.mof.gov.cn/2025zyjs/202607/t20260716_3993603.htm','采用中央本级国防支出决算。'),
    ('social-nhsa24','国家医疗保障局 · 2024 年全国医疗保障事业发展统计公报','https://app.www.gov.cn/govdata/gov/202507/14/532768/article.html','使用年度统计公报的参保人数与参保率。以万人公布时，分项与合计末位会有舍入。'),
    ('social-nhsa25','国家医疗保障局 · 2025 年全国医疗保障事业发展统计公报','https://www.nhsa.gov.cn/art/2026/7/16/art_7_21451.html','使用年度统计公报。基金收入和支出含生育保险。'),
]
SAMPLE_URL='https://www.pewresearch.org/religion/wp-content/uploads/sites/7/2023/08/PF_2023.08.30_religion-china_A-C.pdf'


def fact(name,value,unit,year,scope,source,qualifier=None):
    row=dict(name=name,value=value,unit=unit,year=year,scope=scope,sourceId=source)
    if qualifier:
        row['qualifier']=qualifier
    return row


def make():
    source_rows=[dict(id=i,title=t,url=u,note=n) for i,t,u,n in SOURCES]
    source_rows[0]['methodUrl']=SAMPLE_URL
    survey='social-pew'
    cgss='中国综合社会调查，成人调查覆盖大陆 28 个省级地区。'
    cfps='中国家庭追踪调查，成人调查覆盖大陆 25 个省级地区。'
    culture=[
        fact('自报有宗教信仰',10,'%',2018,cgss+'此题询问宗教归属。',survey),
        fact('自报信仰佛教',4,'%',2018,cgss+'此题询问宗教归属。',survey),
        fact('相信佛或菩萨',33,'%',2018,cfps+'就相应信念直接提问。',survey),
        fact('相信风水',47,'%',2018,cfps+'独立题目，可同时认同其他信念。',survey),
        fact('每年至少有几次烧香',26,'%',2016,cfps+'询问习俗频率。',survey),
        fact('过去一年至少一次祭扫亲属墓地',75,'%',2018,cgss+'习俗题只问部分样本。',survey),
        fact('在意重要事件是否择吉日',62,'%',2018,cgss+'包括比较和非常在意，习俗题只问部分样本。',survey),
        fact('过去一年曾到场所祈求好运',24,'%',2018,cgss+'习俗题只问部分样本。',survey),
        fact('认为宗教在生活中重要',13,'%',2018,'世界价值观调查，成人调查覆盖大陆 29 个省级地区；含相当重要或非常重要。',survey),
    ]
    official='social-whitepaper'
    white=[
        fact('信教公民',2,'亿人',2018,'全国白皮书概数，原文为近 2 亿。',official,'近'),
        fact('宗教教职人员',38,'万人',2018,'全国白皮书概数，原文为 38 万余人。',official,'超'),
        fact('依法登记宗教活动场所',14.4,'万处',2018,'全国依法登记名录总数。',official),
        fact('宗教院校',91,'所',2018,'全国宗教院校总数。',official),
    ]
    veteran=[
        fact('退役军人服务中心（站）',61,'万个',2024,'截至 7 月，国家至村（社区）六级合计；原文为 61 万余个。','social-veteran-jul','超'),
        fact('服务中心（站）专兼职人员',100,'万人',2024,'截至 7 月，全国服务体系专兼职岗位人员，原文为近百万人。','social-veteran-jul','近'),
        fact('已建档服务对象',4200,'万人',2024,'截至 12 月，全国累计；包括其他优抚对象，原文为 4200 多万名。','social-veteran-dec','超'),
        fact('累计发放优待证',3500,'万张',2024,'截至 12 月，全国累计，原文为 3500 多万张。','social-veteran-dec','超'),
        fact('为持证人减免门票的 A 级以上景区',1600,'家',2024,'截至 12 月，全国参与机构，原文为 1600 多家。','social-veteran-dec','超'),
    ]
    fiscal=[]
    health=[]
    for year,national,central,resettlement,management,rural,local_old,insured,workers,residents,enterprise,public,other,income,expense in [
        (2025,18106.23,17846.65,1670.89,275.53,168.08,72.78,133069.39,38856.12,94213.27,24984.70,6889.24,6982.18,35921.32,30055.19),
        (2024,16909.29,16652.08,1701.94,282.45,163.46,65.42,132662.08,37948.34,94713.73,24535.36,6797.07,6615.91,34913.37,29764.03),
    ]:
        code=str(year)[-2:]
        mof='social-mof'+code
        for label,val in [('退役安置支出',resettlement),('退役军人管理事务支出',management),
                          ('在乡复员、退伍军人生活补助',rural),('农村籍退役士兵老年生活补助',local_old)]:
            veteran.append(fact(label,val,'亿元',year,'全国一般公共预算年度决算；按原表科目列示。',mof))
        fiscal.extend([
            fact('全国国防支出',national,'亿元',year,'全国一般公共预算年度决算，包含中央本级及地方。',mof),
            fact('中央本级国防支出',central,'亿元',year,'中央一般公共预算本级年度决算，已含于全国数。','social-central'+code)
        ])
        nhsa='social-nhsa'+code
        health.append(fact('基本医疗保险参保率',95,'%',year,'公报公布的全国年末参保率，保留公布精度。',nhsa))
        for label,val in [('基本医保参保人数',insured),('职工医保参保人数',workers),('城乡居民医保参保人数',residents),
                          ('职工医保中的企业参保人',enterprise),('职工医保中的机关事业单位参保人',public),('职工医保中的灵活就业等其他参保人',other)]:
            health.append(fact(label,val,'万人',year,'全国年末参保人数，职工医保与城乡居民医保分制度统计。',nhsa))
        for label,val in [('基本医保基金收入',income),('基本医保基金支出',expense)]:
            health.append(fact(label,val,'亿元',year,'全国全年基本医疗保险基金，含生育保险。',nhsa))
        assert abs(insured-workers-residents)<=.011 and abs(workers-enterprise-public-other)<.001
        assert 0<central<national
    topics=[dict(name=k,rows=v) for k,v in [('文化习俗与信仰调查',culture),('宗教事务全国概况',white),
                                          ('退役军人服务与保障',veteran),('国防财政决算',fiscal),('基本医疗保险',health)]]
    ids={s['id'] for s in source_rows}
    for topic in topics:
        assert len({(r['year'],r['name']) for r in topic['rows']})==len(topic['rows'])
        assert all(r['sourceId'] in ids and r['value']>=0 and r['scope'] for r in topic['rows'])
    return dict(topics=topics,sources=source_rows)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',action='store_true',help='Compare the offline build with the packaged data')
    args=parser.parse_args()
    data=make()
    out=ROOT/'dist/data/national-context.js'
    rendered='window.CIV_NATIONAL_CONTEXT='+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n'
    if args.check:
        if not out.exists() or out.read_text()!=rendered: raise SystemExit('National context differs from published build')
    else:
        out.write_text(rendered,encoding='utf8')
    print(len(data['topics']),'topics;',sum(len(t['rows']) for t in data['topics']),'figures;',len(data['sources']),'sources;',len(rendered.encode()),'bytes')
