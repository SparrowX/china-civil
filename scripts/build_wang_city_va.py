"""Extract Wang et al. city value added from the published archives, never intermediate demand."""
import csv
import gzip
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / 'scripts/inputs/city-industry-wang.json.gz'
CITY_HASHES = {
    2002: ('c56e8d42e1fa7ffb05a7d9dda5c164aa33fe0fa060a3a702bfb7e376d7afac07', '5dc4f045ba82ac74e675cfe1a3284fff32aab530af7146dceb0991b54bd8ee44'),
    2007: ('e58f83fb5ae3f00e05f7aede0163fe43b6bba8deff4f502b32dd82f42630e3c2', 'ef1843190178bfca27fa36d76e458a7385d8a3ca29e321a26cb8e4f6756098ee'),
    2012: ('fb6e45c7f791310101fe96adc694dce3a6bf372656339eb502bce243f07d5286', '2f05aaf8875b00ca35e406389075682af5410c566671411846e8b96c69b79df5'),
    2017: ('d7bac09db6ffeb79b58f2b355af623cbd08938374808ea468cac3ef307d00b77', '64c8b9d7116887e408960cb1c6ce149af0fab745dbe401a3cfbf388c5bf8d31e'),
}
IPIO_HASHES = {
    2002: 'c8f7662062840a96ea6e18bb0b0043d8d3254e7a1ea611bd9b8604a72f710d46',
    2007: 'e0481910e4973ff82d3848b7b4729df8cce2aefebb85b24972b8be403180c6b3',
    2012: 'ce33928fba1291ebf623244425a8f57136e9fa877f0d0b0f6376dbb9c8da3444',
    2017: 'f58c5daa1aa47ee6189bb8d7cbbac0aa5c83c234cce153735a26d8d147205104',
}
SECTORS_2002 = (
    '农林牧渔业|煤炭开采和洗选业|石油和天然气开采业|金属矿采选业|非金属矿采选业|食品制造与烟草加工|纺织业|'
    '服装、皮革、毛皮、羽绒及相关制品|木材加工及家具制造|造纸、纸制品、印刷与记录媒介复制|石油加工、炼焦与核燃料加工|'
    '化学工业|非金属矿物制品|金属冶炼与压延加工|金属制品|通用和专用设备制造|交通运输设备制造|电气机械及器材制造|'
    '电子及通信设备制造|仪器仪表、文化和办公用机械|其他制造产品|废品废料|电力、蒸汽和热水生产供应|燃气生产和供应|'
    '水的生产和供应|建筑业|交通运输和仓储|邮政服务|电信、计算机服务和软件|批发和零售|住宿和餐饮|金融和保险|'
    '房地产|租赁和商务服务|旅行社、旅游经营与导游服务|科学研究|专业、科学和技术服务|其他社会服务|教育服务|'
    '卫生、社会保障和福利|文化、体育和娱乐服务|公共管理及其他部门'
).split('|')
SOURCE = dict(id='wang-city-io-2002-2017', title='Yafei Wang 等 · 分企业所有制的城市间投入产出数据库（2002、2007、2012、2017）',
              url='https://doi.org/10.6084/m9.figshare.27601341', license='CC BY 4.0',
              licenseUrl='https://creativecommons.org/licenses/by/4.0/')
METHOD = dict(id='wang-city-io-method', title='Yafei Wang 等 · Scientific Data 城市投入产出表编制方法',
              url='https://doi.org/10.1038/s41597-025-04996-9')
HISTORICAL_LINKS = {
    '420600': ('襄樊', '襄阳市', '420600', 2010, '国函〔2010〕129号',
               'https://www.hubei.gov.cn/gbhis/2013/2013-06.pdf#page=15'),
    '520500': ('毕节地区', '毕节市', '522400', 2011, '国函〔2011〕130号',
               'https://xzqh.org/show/china/2011/52/520500.html'),
    '520600': ('铜仁地区', '铜仁市', '522200', 2011, '国函〔2011〕131号',
               'https://www.chinanews.com/gn/2011/11-09/3447921.shtml'),
}
DESCRIPTION = ('2002、2007、2012和2017年的城市增加值来自 Yafei Wang 等发布的分行业投入产出模型。'
               '大陆每年340个原始研究地区，城市内同一部门汇总三类所有制的最终增加值。'
               '原表以当年人民币万元计，地图以亿元展示。分项原表缺值保留为空。'
               '2002和2007年的最终文件沿用了2012部门说明，地图按各自核算基准表恢复实际部门。部门分类随年份变化。重庆城区、郊县和原表的省内其他地区保留原边界。按七普行政代码和地名匹配地级档案；'
               '原表地名简写仅接受完整同名或省略“市”“盟”行政后缀。另据国务院批复关联襄樊、毕节地区和铜仁地区的整地级沿革。'
               '历史和现行同名同码仍可能发生边界调整。'
               '香港、澳门、台湾使用同年研究部门分类，均属整个经济体。香港和澳门原表单位为人民币百万元；'
               '台湾以新台币百万元列值，依作者整合程序按固定0.21换成人民币。三地均只公布增加值合计。')


def verify(path, expected):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f'Unexpected source checksum: {path}')


def economic_areas(root):
    areas = {'HKG': ('810000','香港'), 'MAC': ('820000','澳门'), 'TWN': ('710000','台湾')}
    entries = {key: dict(code=key, name=name, provinceId=code, values={}, components={})
               for key, (code, name) in areas.items()}
    manifest = json.loads((ROOT/'scripts/inputs/city-industry-hmt-source.json').read_text())
    merge = root/'Inter-city IO for Greater China/code/Merge.R'
    verify(merge, manifest['mergeCodeSHA'])
    for ref in manifest['data']:
        p = root/ref['file']
        verify(p, ref['sha256'])
        with p.open(encoding='utf-8-sig') as f:
            header, *records = csv.reader(f)
        cols = [f'S{k:02d}' for k in range(1,43)]
        assert header[1:43] == cols
        assert [r[0] for r in records] == ['DOM.'+c for c in cols]+['IMP.'+c for c in cols]+['TOT_INT_INPUT','VA','TOT_INPUT']
        area, year = ref['id'], ref['year']
        factor = .0021 if area == 'TWN' else .01
        values = [round(float(v)*factor,8) for v in records[-2][1:43]]
        assert abs(sum(values)-ref['authorCNY100M']) < .00001
        entries[area]['values'][year] = values
    return list(entries.values())


def extract(root):
    # Only needed for re-extraction. Normal offline rebuilding uses the selective published-value snapshot.
    import pandas as pd
    from openpyxl import load_workbook
    codefile = root/'Estimate the shares at city-level by firm type/concordance/city code.dta'
    namefile = root/'Other data and code for mainland/concordance/Cityconcordance_final/Citymap - 20230529.xlsx'
    verify(codefile, 'b090f28814a398a42b9e43b6addedd99da876b4f156fd364026e7828fba8c5dc')
    verify(namefile, 'c8576c917df52f68117e9816789a44615347ad041eb8339c1b2d2647cd2acdd5')
    ordered = pd.read_stata(codefile)
    assert len(ordered) == ordered.Prefecturecode.nunique() == 340
    with_names = load_workbook(namefile, read_only=True, data_only=True)
    try:
        place_names = {str(int(code)): name for seq, code, _, name, *_ in list(with_names.active.values)[1:]
                       if seq is not None and int(seq) <= 340}
    finally:
        with_names.close()
    rows = []
    for row in ordered.itertuples(index=False):
        c = str(row.Prefecturecode)
        rows.append(dict(code=c, name=place_names[c].strip(), sourceName=row.Prefecturename_CN.strip(),
                         provinceId=str(row.Provincecode)+'0000', values={}, components={}))
    years = {}
    original_labels = {}
    for year, (va_sha, sectors_sha) in CITY_HASHES.items():
        main = root/f'IO table/{year}/MRIO files'
        csv_path, = main.glob('*/VA.csv')
        header = main/'MRIO/Chongqing_MRIO.xlsx'
        verify(csv_path, va_sha)
        verify(header, sectors_sha)
        book = load_workbook(header, read_only=True, data_only=True)
        try:
            codes, sectors = book['MRIO'].iter_rows(min_row=3, max_row=4, min_col=6, max_col=47, values_only=True)
            assert list(codes) == list(range(1,43))
            years[year] = [str(s).strip() for s in sectors]
        finally:
            book.close()
        p = root/f'IO table/IPIO tables with three firm ownerships/IPIO_DHF/IOT_DHF{year}.xlsx'
        verify(p, IPIO_HASHES[year])
        book = load_workbook(p, read_only=True, data_only=True)
        try:
            labels, = book.active.iter_rows(min_row=3, max_row=3, min_col=4, max_col=45, values_only=True)
            original_labels[year] = list(labels)
            assert len(set(labels)) == 42
            if year == 2002:
                assert labels[34:37] == ('Travel agency, tour operator and tourist guide services',
                                         'Scientific research', 'Professional, scientific and technical services')
                years[year] = SECTORS_2002
        finally:
            book.close()
        with csv_path.open() as f:
            accounts = [list(map(float, row)) for row in csv.reader(f)]
        assert len(accounts) == 5 and all(len(r) == 44541 for r in accounts)
        assert all(math.isfinite(x) and x == 0 for x in accounts[4][42840:])
        for j in range(42840):
            a = [r[j] for r in accounts]
            assert math.isfinite(a[4])
            if all(math.isfinite(x) for x in a[:4]):
                assert math.isclose(sum(a[:4]), a[4], abs_tol=.0001, rel_tol=1e-9)
        for i, row in enumerate(rows):
            aggregated = []
            for account in accounts:
                by_sector = []
                for k in range(42):
                    parts = [account[(i*3+ownership)*42+k] for ownership in range(3)]
                    by_sector.append(round(math.fsum(parts)/10000, 8) if all(map(math.isfinite, parts)) else None)
                aggregated.append(by_sector)
            row['values'][year] = aggregated[-1]
            row['components'][year] = aggregated[:4]
        assert math.isclose(math.fsum(x for row in rows for x in row['values'][year]),
                            math.fsum(accounts[4][:42840])/10000, abs_tol=.0001, rel_tol=1e-12)
    assert abs(rows[0]['values'][2017][0] - 124.290579688) < .000001
    data = dict(sectorNamesByYear=years, originalEnglishNamesByYear=original_labels, rows=rows, economicAreas=economic_areas(root))
    SNAPSHOT.write_bytes(gzip.compress(json.dumps(data, ensure_ascii=False, allow_nan=False,
                                                   separators=(',', ':')).encode(), mtime=0))


def add_cities(payload):
    from build_housing_stock import current_districts
    current = {k:n for k,n,level in current_districts() if level=='prefecture'}
    data = json.loads(gzip.decompress(SNAPSHOT.read_bytes()))
    entries = {row['id']: row for row in payload['rows']}
    for r in data['rows']:
        region = r['code']+'00'
        province = r['provinceId']
        if region in {'110100','120100','310100'}:
            row = entries[province]
        else:
            special = r['code'] in {'5001','5090'} or '其他' in r['name'] or r['code'].endswith('90')
            candidate_names = {n+suffix for n in (r['name'],r['sourceName']) for suffix in ('','市','盟')}
            linked = region if not special and current.get(region) in candidate_names else None
            row = dict(id=('wang-'+r['code']) if special else region, name=r['name'], sourceName=r['sourceName'],
                       sourceCode=r['code'], level='researchRegion' if special else 'prefecture', provinceId=province,
                       linkedId=linked, values={}, totals={}, components={})
            if r['code'] == '5001':
                row['name'] = '重庆城区（原表“重庆市”）'
            if r['code'] == '4190':
                row['name'] = '河南其他（成品中文表头“济源”）'
                row['sourceAreaNote'] = '研究地区代码4190，作者地名对照写作河南其他，最终表中文标签写作济源。'
            if region in HISTORICAL_LINKS:
                old, new, prior_code, year, decree, href = HISTORICAL_LINKS[region]
                assert r['name'] == old and current[region] == new and not special
                row.update(linkedId=region, historicalId=prior_code, currentName=new, linkYear=year,
                           linkSource=href, linkNote=f'{decree}，{old}与{new}按整地级研究范围关联。')
            entries[row['id']] = row
        row['values'].update(r['values'])
        row['components'].update(r['components'])
        row['totals'].update({k:round(math.fsum(v),6) for k,v in r['values'].items()})
    for r in data['economicAreas']:
        region = r['provinceId']
        entries[region] = dict(id=region, name=r['name'], level='economy', sourceName=r['name'], sourceCode=r['code'],
                               provinceId=region, linkedId=region, values=r['values'], components={},
                               totals={k:round(math.fsum(v),6) for k,v in r['values'].items()})
    payload['rows'] = list(entries.values())
    payload['sectorNamesByYear'] = {**{str(y):payload['sectorNames'] for y in payload['years']}, **data['sectorNamesByYear']}
    payload['originalEnglishNamesByYear'] = data['originalEnglishNamesByYear']
    payload['sourcesByYear'] = {**{str(y):payload['sources'][0] for y in payload['years']},
                                 **{year:SOURCE for year in data['sectorNamesByYear']}}
    source_labels = json.loads((ROOT/'scripts/inputs/city-industry-va-labels.json').read_text())['rows']
    components = {year:[v[-2] for v in records[1:5]] for year,records in source_labels.items()}
    assert all(records[-1][-2] == '增加值合计' for records in source_labels.values())
    assert all(names == payload['componentNames'] for names in components.values())
    payload['componentNamesByYear'] = {**{str(y):payload['componentNames'] for y in payload['years']}, **components}
    payload['years'] = sorted([int(y) for y in payload['sectorNamesByYear']])
    payload['sources'] += [SOURCE,METHOD]
    payload['methodology'] += DESCRIPTION


if __name__ == '__main__':
    import argparse
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('originals',type=Path,help='Directory containing the unpacked archives')
    extract(p.parse_args().originals)
