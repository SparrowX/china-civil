"""Build nationwide, province and named-school R&D project data from the MOE. Optional PDF refresh needs PyMuPDF."""
import argparse
import csv
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT/'scripts/inputs'
NAMES = ['rd','basic','applied','development']
COLUMN_KEYS = ['rdFunding','researchSpend','basicFunding','basicSpend','appliedFunding','appliedSpend','developmentFunding','developmentSpend']
YEARS = {
    2017:('201805/W020180522573775990138.pdf','9f6db1aa36f8db50137e05effdf63398e2113983e8c0f01ce9abedd7a5f4c324'),
    2024:('202512/W020251211434218702055.pdf','c04c884f2e3fa7fe1dbab629c3dbf8e9fc949add2e05517d3d35c97d900f0906'),
}
BASE = 'https://www.moe.gov.cn/jyb_xwfb/moe_2082/siju/kxjsxxs/gdxxkjtjzl/'
SOURCES = [
    {'id':'moe-projects-schools-2016','title':'教育部 · 2017 年高等学校科技统计资料汇编，表 61',
     'year':2016,'url':BASE+YEARS[2017][0]+'#page=236','note':'教育部直属高校逐校研发项目经费与项目数，包括其附属医院的理工农医科技活动。'},
    {'id':'moe-projects-provinces-2023','title':'教育部 · 2024 年高等学校科技统计资料汇编，表 14',
     'year':2023,'url':BASE+YEARS[2024][0]+'#page=31','note':'归集 2,240 所设有理工农医专业的高校及其附属医院。分省与全国记录均为直接公布值。'},
]
METHOD = ('金额为研发项目当年拨入和实际支出，单列基础研究、应用研究和试验发展。源表千元，展示万元。'
          '已核对的2018至2024版教育部公开汇编结束于表54，不再刊出2017版表55至66的具名学校清单。'
          '2016具名学校和2023分省汇总覆盖范围、年份不同。按项目归集的经费与研发经费内部支出属不同统计口径。')
CODES = '11 12 13 14 15 21 22 23 31 32 33 34 35 36 37 41 42 43 44 45 46 50 51 52 53 54 61 62 63 64 65'.split()
REGIONS = '北京市 天津市 河北省 山西省 内蒙古自治区 辽宁省 吉林省 黑龙江省 上海市 江苏省 浙江省 安徽省 福建省 江西省 山东省 河南省 湖北省 湖南省 广东省 广西壮族自治区 海南省 重庆市 四川省 贵州省 云南省 西藏自治区 陕西省 甘肃省 青海省 宁夏回族自治区 新疆维吾尔自治区'.split()
SCHOOL_FILE = INPUT/'research-detail-2016.tsv'
PROVINCE_FILE = INPUT/'research-provinces-2023.tsv'

def write_tsv(path, keys, rows):
    with path.open('w',encoding='utf-8',newline='') as stream:
        writer = csv.writer(stream,delimiter='\t',lineterminator='\n')
        writer.writerow(keys)
        writer.writerows(rows)

def read_tsv(path):
    with path.open(encoding='utf-8',newline='') as stream:
        return list(csv.DictReader(stream,delimiter='\t'))

def extract(directory):
    import pymupdf
    def pdf(year):
        path = directory/f'{year}.pdf'
        if hashlib.sha256(path.read_bytes()).hexdigest()!=YEARS[year][1]:
            raise ValueError(f'Unrecognized {year} PDF')
        return pymupdf.open(path)
    with pdf(2017) as doc:
        rows=[]
        for page_no in [237,239]:
            # Each page is the right-hand half of a table. Its final band contains
            # aligned newline-separated numeric lists, one list per metric.
            columns=doc[page_no-1].find_tables().tables[0].extract()[-1]
            assert len(columns)==10
            values=[[int(''.join(value.split())) for value in column.splitlines()] for column in columns]
            rows.extend([page_no,*r] for r in zip(*values,strict=True))
        totals=rows.pop(0)
        for index in [1,3,4,5,6,8,9,10]:
            assert sum(row[index] for row in rows)==totals[index]
        left=read_tsv(INPUT/'moe-research-projects-2016.tsv')
        assert len(left)==len(rows)==65
        keys=['pdfPage','name','appliedProjects','appliedGrant','appliedExpense','developmentProjects','developmentGrant','developmentExpense']
        write_tsv(SCHOOL_FILE,keys,[[r[0],l['name'],r[1],r[4],r[5],r[6],r[9],r[10]] for l,r in zip(left,rows)])
    with pdf(2024) as doc:
        p=doc[30]
        words=p.get_text('words',sort=True)
        # The eight numeric columns have ruling lines spaced at 45.816 points.
        # Read by coordinates to reconstruct thousands-separated number groups.
        labels=['合计',*REGIONS]
        rows=[]
        for label in labels:
            anchor=next(w for w in words if w[4]==label and w[0]<80 and w[1]>125)
            aligned=[w for w in words if 119.6<w[0]<485 and abs(w[3]-anchor[3])<3]
            vals=['']*8
            for w in sorted(aligned,key=lambda w:w[0]):
                k=int((w[0]-119.6)//45.816)
                value=''.join(w[4].split())
                assert value.isdigit() and 0<=k<8
                vals[k]+=value
            rows.append([label,*map(int,vals)])
        for k in range(1,9):
            assert sum(r[k] for r in rows[1:])==rows[0][k]
        write_tsv(PROVINCE_FILE,['name',*COLUMN_KEYS],rows)

def build():
    metrics={}
    for i,prefix in enumerate(NAMES):
        scope=['研发项目','基础研究项目','应用研究项目','试验发展项目'][i]
        for suffix,label,unit in [('Funding','当年拨入','万元'),('Spend','当年支出','万元'),('Projects','数','项')]:
            key='researchSpend' if i==0 and suffix=='Spend' else prefix+suffix
            metrics[key]={'name':scope+label,'label':scope+label,'unit':unit}
    rows=[]
    for left,right in zip(read_tsv(INPUT/'moe-research-projects-2016.tsv'),read_tsv(SCHOOL_FILE),strict=True):
        assert left['name']==right['name'] and int(left['pdfPage'])+1==int(right['pdfPage'])
        d={**left,**right}
        name=d['name'].replace('(','（').replace(')','）')
        row={'id':'research-detail-2016-'+str(len(rows)+1),'name':name,'year':2016,'pdfPage':int(left['pdfPage']),
             'sourceId':SOURCES[0]['id'],'scope':'教育部直属学校研究与发展项目，理工农医及附属医院'}
        for suffix in ['Expense','Grant','Projects']:
            values=[int(d[p+suffix]) for p in NAMES]
            assert values[0]==sum(values[1:])
            for i,v in enumerate(values):
                key=NAMES[i]+{'Expense':'Spend','Grant':'Funding','Projects':'Projects'}[suffix]
                row['researchSpend' if key=='rdSpend' else key]=v if suffix=='Projects' else v/10
        rows.append(row)
    assert len(rows)==len({r['name'] for r in rows})==65 and sum(round(r['researchSpend']*10) for r in rows)==36967033
    regions=read_tsv(PROVINCE_FILE)
    assert [r['name'] for r in regions]==['合计',*REGIONS]
    regional=[]
    for code,r in zip(['000000',*(c+'0000' for c in CODES)],regions):
        vals=[int(r[c]) for c in COLUMN_KEYS]
        assert vals[0]==sum(vals[2::2]) and vals[1]==sum(vals[3::2])
        regional.append({'id':code,'name':'全国' if code=='000000' else r['name'],'year':2023,'sourceId':SOURCES[1]['id'],
                         **dict(zip(COLUMN_KEYS,(v/10 for v in vals)))})
    for key in COLUMN_KEYS:
        assert sum(round(r[key]*10) for r in regional[1:])==round(regional[0][key]*10)
    assert regional[0]['researchSpend']==16071607 and regional[0]['rdFunding']==19846086.9
    obj={'rows':rows,'provinces':{r['id']:r for r in regional[1:]},'national':regional[0],'metrics':metrics,'sources':SOURCES,
         'methodology':METHOD,'coverage':{'schools2016':65,'reportingSchools2023':2240,'regions2023':31}}
    outfile=ROOT/'dist/data/research-latest.js'
    outfile.write_text('window.CIV_RESEARCH_LATEST=(()=>{const d='+json.dumps(obj,ensure_ascii=False,separators=(',',':'))+
                       ';d.byName=Object.fromEntries(d.rows.map(r=>[r.name,r]));return d;})();\n',encoding='utf-8')
    print(obj['coverage'], obj['national'])

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pdf-dir',type=Path,help='Refresh from official yearbooks named 2017.pdf and 2024.pdf')
    args=parser.parse_args()
    if args.pdf_dir:
        extract(args.pdf_dir)
    build()
