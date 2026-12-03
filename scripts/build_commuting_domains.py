"""Commuting-cluster membership and county aggregates from the CC BY research release."""
import hashlib
from urllib.request import Request, urlopen

import pandas as pd


def commuting_zones(table, cache, locations, census):
    groups = table(cache, 'town_county_intersect_2017_.1').dropna(subset=['added2_county'])
    points = table(cache, 'center_comm_xy').set_index('comm_code')
    assert groups.county_code.is_unique and points.index.is_unique
    zones = []
    for anchor, members in groups.groupby('added2_county'):
        assert (members[['threshold','msa_pop_2017','msa_area','msa_density']].nunique() == 1).all()
        first = members.iloc[0]
        county_ids = sorted(str(int(i)) for i in members.county_code)
        anchor_id = str(int(anchor))
        assert anchor in points.index and first.threshold == 10
        geo = locations[anchor_id]
        county_name, city_name = geo.county_name, geo.city_name
        label = (city_name + '·' if city_name and city_name != county_name else '') + county_name + '通勤区'
        census_ids = [i for i in county_ids if i in census and i in locations and locations[i].county_name == census[i]['name']]
        coords = points.loc[anchor]
        zones.append([anchor_id, label, round(float(coords.comm_center_x),6), round(float(coords.comm_center_y),6),
                      int(first.msa_pop_2017), round(float(first.msa_area),3), round(float(first.msa_density),4),
                      bool(first.msa_pop_2017 >= 500000 and first.msa_density > 100), county_ids, census_ids])
    assert len(zones) == 1594 and sum(z[7] for z in zones) == 537
    assert sum(len(z[8]) for z in zones) == 2211 and all(73 < z[2] < 136 and 15 < z[3] < 55 for z in zones)
    return zones


REGISTRY = 'https://raw.githubusercontent.com/yescallop/areacodes/e2c2b2e1fb4ce1fb76e879aa0b80e229adaf950c/data/2015.txt'
REGISTRY_SHA = 'b607d8ee29def2aed7a323ebddd3464f22a0bbef204896ab0a225215f310eae8'


def survey_aggregates(table, cache, census):
    codefile = cache / '2015.txt'
    if not codefile.exists():
        codefile.write_bytes(urlopen(Request(REGISTRY,headers={'User-Agent':'Mozilla/5.0'}),timeout=60).read())
    assert hashlib.sha256(codefile.read_bytes()).hexdigest() == REGISTRY_SHA
    registry = dict(line.split(maxsplit=1) for line in codefile.read_text(encoding='utf8').splitlines() if line.strip())
    original = table(cache,'census2015_new_update')
    valid = original.loc[original.M61.between(1,8) & original.M62.between(0,300) & original.resloc_code9.notna()].copy()
    assert len(valid) == 1612824 and valid.M53.isin([1,2]).all()
    valid['origin'] = (valid.resloc_code9 // 1000).astype('int64')
    valid['within'] = valid.M62 <= 45
    valid['over'] = valid.M62 > 60
    stats = valid.groupby('origin').agg(n=('M62','size'),avg=('M62','mean'),median=('M62','median'),
                                        within=('within','mean'),over=('over','mean'))
    modes = pd.crosstab(valid.origin,valid.M61).reindex(columns=range(1,9),fill_value=0)
    linked = valid.loc[valid.workloc_code9.notna(),['origin','workloc_code9']].copy()
    linked['dest'] = (linked.workloc_code9 // 1000).astype('int64')
    assert len(linked) == 1418145
    pairs = linked.groupby(['origin','dest']).size()
    od_origins = linked.groupby('origin').size()
    units = []
    for i in sorted(set(stats.index) | set(linked.dest.unique())):
        ident = str(i)
        name = registry.get(ident) if i % 100 != 0 else None
        exact = ident if name and census.get(ident,{}).get('name') == name else None
        od_n = int(od_origins.get(i,0))
        same = round(int(pairs.get((i,i),0))*100/od_n,4) if od_n else None
        if i in stats.index:
            r = stats.loc[i]
            ns = [int(n) for n in modes.loc[i]]
            assert sum(ns) == r.n
            values = [int(r.n), round(float(r.avg),3), float(r['median']), round(float(r.within)*100,4), round(float(r.over)*100,4), ns]
        else:
            values = [0,None,None,None,None,[0]*8]
        units.append([ident,name,exact,*values,od_n,same])
    flows = [[str(a),str(b),int(n)] for (a,b),n in pairs.items()]
    assert len(flows) == 12479 and sum(x[2] for x in flows) == len(linked)
    return units, flows
