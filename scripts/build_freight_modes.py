"""Build the offline freight atlas from source-linked published tables."""
import csv
import json
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[1]
INPUTS = PROJECT / 'scripts' / 'inputs' / 'freight-modes'
OUTPUT = PROJECT / 'dist' / 'data' / 'freight-modes.js'

METRICS = {}
for metric, name in [('total', '合计'), ('rail', '铁路'), ('road', '公路'), ('water', '水路')]:
    METRICS[metric] = dict(name=name + '货运量', unit='万吨', type='ton')
    METRICS[metric + 'Tkm'] = dict(name=name + '货物周转量', unit='亿吨公里', type='tkm')

MODES = {
    'hkPort': ('香港与内地港口', '香港港口与内地主要装卸港的全年抵港、离港货物。以原表千公吨换算为吨。'),
    'hkTruck': ('香港与内地城市货车', '北往南来调查，按货车在内地的起点或终点分组。车次为两向合计的调查期日均值。'),
    'twTruck': ('台湾公路货物', '2024年汽车货运抽样调查。包括20县市内、县市间的推估货量。路线货运按业者营运据点编列。原表横线留空。'),
    'inlandWater': ('内地集装箱航线', '指定定期航线完成的集装箱运输量，两向合计。统计期随各来源列出。'),
    'inlandIntermodal': ('内地集装箱铁水联运', '交通运输部等发布的具名铁水联运线路。统计量为各线路的标准集装箱数，重箱另有标注。'),
    'airportTruck': ('前置货站公路接驳', '出口空运货物从前置货站经公路送往上海浦东机场的地面接驳量。各观测期可能重叠。'),
    'inlandBulk': ('内地大宗货物铁水联运', '交通运输部等发布的铁水联运项目，按实际承运吨数列示。'),
}


def read_tsv(filename):
    with (INPUTS / filename).open(encoding='utf-8', newline='') as handle:
        return list(csv.DictReader(handle, delimiter='\t'))


def main():
    annual_sources = {}
    sources = {}
    for src in read_tsv('annual-sources.tsv'):
        src_id = src['id']
        annual_sources.setdefault(src['year'], {})[src['type']] = src_id
        sources[src_id] = {k: src[k] for k in ['id', 'title', 'url']}
    for src in read_tsv('survey-sources.tsv'):
        assert src['id'] not in sources
        sources[src['id']] = src

    annual = {}
    for obs in read_tsv('annual.tsv'):
        year, province = obs['year'], obs['province']
        series = annual.setdefault(year, {})
        assert province not in series and set(annual_sources[year]) == {'ton', 'tkm'}
        values = {}
        for col in METRICS:
            if obs[col]:
                val = float(obs[col])
                assert val >= 0
                values[col] = int(val) if val.is_integer() else val
        series[province] = values
    assert all(len(points) == 32 and '000000' in points for points in annual.values())

    routes = []
    keys = set()
    for row in read_tsv('survey-routes.tsv'):
        assert row['sourceId'] in sources and row['mode'] in MODES
        assert len(row['origin']) == len(row['destination']) == 6
        key = tuple(row[k] for k in ('mode', 'period', 'originName', 'destinationName'))
        assert key not in keys
        keys.add(key)
        row['year'] = int(row['year'])
        value = float(row['value'])
        row['value'] = int(value) if value.is_integer() else value
        row['directed'] = row['directed'] == '1'
        assert row['value'] >= 0
        routes.append(row)
    sources['mot-road-method-2021'] = dict(id='mot-road-method-2021', title='交通运输部 · 2021年公路货运量统计方法说明', url='https://xxgk.mot.gov.cn/jigou/zhghs/202109/P020210922569924763717.pdf')
    data = {
        'metrics': METRICS, 'methodSources': ['mot-road-method-2021'],
        'modes': {k: dict(name=n, description=d) for k, (n, d) in MODES.items()},
        'annual': annual, 'annualSources': annual_sources, 'sources': list(sources.values()), 'routes': routes,
        'annualNote': '2004—2024年各版《中国统计年鉴》次年所载年度数，全国及内地31省区市。全国合计含部分未分地区或未单列运输方式。2021年公路货运量统计改为规模以上企业全面调查与规模以下业户波动推算相结合。各年度版统计制度及历史修订可能不同。原表空白保持缺值。',
        'routeNote': '路线仅覆盖对应调查、港口名录或具名联运项目。同一托运可能涉及多种方式。省级统计归属与起讫地调查分别列示。',
    }
    OUTPUT.write_text('window.CIV_FREIGHT_MODES=' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
    print(f'{len(annual)} years, {sum(map(len,annual.values()))} annual region records, {len(routes)} route observations, {len(sources)} sources')


if __name__ == '__main__':
    main()
