"""Re-extract public local commuting indicators and OD samples from Chen, Gu & Zou.

Usage: python build_commuting_local.py [--cache SOURCE_DIR]. Requires pandas.
The resulting public-source snapshot feeds build_commuting.py for offline builds.
Original data DOI 10.17632/9ng8663r8c.1, CC BY 4.0; researchers released only
samples of the two OD matrices, alongside the complete published within-unit shares.
"""
import argparse
import gzip
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen
import pandas as pd
from build_commuting_domains import commuting_zones, survey_aggregates

ROOT=Path(__file__).resolve().parents[1]
SOURCE='https://data.mendeley.com/public-files/datasets/9ng8663r8c/files'
INPUTS={
    'town_county_intersect_2017_.1':('5052f9f8-ac0f-4d34-8b26-6e39346dfab1','a55570b1c0c6775a7bb050e6b48a2557120e4814eb4933541f24355413477f69'),
    'center_comm_xy':('5d41b967-ed68-48b7-ab1d-f2605fd2c186','b700545a18f94d7f08fbfd055ea7622cc4a124f87e6605af99f7faea6aa28652'),
    'census2015_new_update':('d965ce6f-18e5-4e95-8ce4-56489a3fb10b','f761cf88468240a722c4158b394ace0138daa5c854aefde111ce9ad6419c0c8b'),
    'county_baidu_pop_nbs':('bd2ac450-cab1-4437-90c2-5cc7850bbe53','85fd25a1b9279d81240e8916f3879c99764ff2db9cdbf9cd2d2f8941a2deb62a'),
    'WithinCommShare_county_CN':('d2688142-a7a8-4430-a122-809ded0d3504','77bbf9c52c5c92b76a4ef6cdd491553b3b88f65e1fff93e1440a992732762dd6'),
    'WithinCommShare_town_CN':('9aac74ee-35b6-4d1b-b8a5-e62f23411536','e080e34bc5e87e3555ebe0319f56158eeb03c518539400099232da48a780b116'),
    'NBS_TownPop':('22afcfe4-3a0d-41b9-b1db-17300f52a81c','166105a4f56fa124c7a581eb1a3239477823e6ff66dfd2ac5a3fc5887e2f33ea'),
    'town_xy_wgs84_baidu':('c963a0df-d2d8-4786-a90e-53327febb8a4','a483b03efc69f66b3547eeb45c0af45241f32f196f5df32b1bda76062685d1f2'),
    'commuting_matched_random500':('311b77fb-5e99-4d56-95d8-9e34fdfad255','d835c8f1f34f2ea9d0d1450647e4fa80e079cdc36403e8457feb58d05c72ed62'),
    'commuting_town_2017_random3000':('1ab17771-a677-449f-9e6c-2072c36a99a7','b35eab08f06123c3c76e12c9e0c62084e28e3ae8443a57530c7413c819e6ae26'),
}
def table(cache,name):
    ident,sha=INPUTS[name]
    path=cache/(name+'.dta')
    data=path.read_bytes() if path.exists() else urlopen(Request(f'{SOURCE}/{ident}/file_downloaded',headers={'User-Agent':'Mozilla/5.0'}),timeout=60).read()
    assert hashlib.sha256(data).hexdigest()==sha,name
    if not path.exists():path.write_bytes(data)
    return pd.read_stata(path)

def census_index():
    cmd="global.window=global;require(process.argv[1]);process.stdout.write(JSON.stringify(CIV_CENSUS.counties.map(({id,name,prefectureId})=>({id,name,prefectureId}))));"
    data=json.loads(subprocess.check_output(['node','-e',cmd,str(ROOT/'dist/data/census.js')]))
    return {r['id']:r for r in data}

def code(x):
    return str(int(x))

def share(value):
    assert 0<=value<=1
    return round(value*100,4)

def generate(cache):
    cache.mkdir(parents=True,exist_ok=True)
    geo={code(r.county_code):r for r in table(cache,'county_baidu_pop_nbs').itertuples()}
    census=census_index()
    counties=[]
    for r in table(cache,'WithinCommShare_county_CN').itertuples():
        ident=code(r.orig)
        location=geo.get(ident)
        name=location.county_name if location else None
        selected=census.get(ident)
        match=selected if selected and selected['name']==name else None
        pref=match['prefectureId'] if match else code(location.city_code)+'00' if location else None
        counties.append([ident,name,pref,ident if match else None,share(r.ownshare)])
    county_ids={r[0] for r in counties}
    coords={code(r.town_code):(r.town_name,round(r.x_wgs84,5),round(r.y_wgs84,5)) for r in table(cache,'town_xy_wgs84_baidu').itertuples()}
    names={code(r.town_code):r.town_name for r in table(cache,'NBS_TownPop').itertuples()}
    town_flows=[]
    for r in table(cache,'commuting_town_2017_random3000').itertuples():
        frm,to=code(r.origin_town_code),code(r.dest_town_code)
        names.setdefault(frm,r.origin_town_name)
        names.setdefault(to,r.dest_town_name)
        town_flows.append([frm,to,int(r.commuters_2017)])
    towns=[]
    for r in table(cache,'WithinCommShare_town_CN').itertuples():
        ident=code(r.orig)
        assert ident[:6] in county_ids
        name,lon,lat=coords.get(ident,(names.get(ident),None,None))
        towns.append([ident,name,lon,lat,share(r.ownshare)])
    county_flows=[[code(r.origin_county_code),code(r.dest_county_code),int(r.commuters_2017),int(r.commuters_census15),round(r.commuters_census15_weighted,6)] for r in table(cache,'commuting_matched_random500').itertuples()]
    town_ids={r[0] for r in towns}
    for flows,ids in [(county_flows,county_ids),(town_flows,town_ids)]:
        assert len({(a,b) for a,b,*_ in flows})==len(flows)
        assert all(a in ids and b in ids and n>=0 for a,b,n,*_ in flows)
    assert len(counties)==2856 and len(towns)==39715
    assert len(county_flows)==500 and len(town_flows)==3000
    packed={'counties':sorted(counties),'towns':sorted(towns),'countyFlows':sorted(county_flows),'townFlows':sorted(town_flows)}
    packed['zones']=commuting_zones(table,cache,geo,census)
    packed['surveyUnits'],packed['surveyFlows']=survey_aggregates(table,cache,census)
    target=ROOT/'scripts/inputs/commuting-local-2017.json.gz'
    target.write_bytes(gzip.compress(json.dumps(packed,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
    print(len(counties),'counties,',len(towns),'townships,',len(county_flows)+len(town_flows),'sample OD pairs;',sum(r[3] is not None for r in counties),'census matches')

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--cache',type=Path,default=Path(tempfile.gettempdir())/'chinaciv-commuting-source')
    generate(ap.parse_args().cache)
