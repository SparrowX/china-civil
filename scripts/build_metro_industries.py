"""Distribute 2017 MRIO value added to 2015 eFUA footprints by same-year GDP.

Default: reconstruct the static site file from shipped city accounts and
auditable weights. Refresh weights from original files with:
  python scripts/build_metro_industries.py --raster-dir DIR --census-dir DIR --mrio-dir DIR
The raster directory contains gdp_500m_2017.tif, country_id_500m.tif and
iso_to_cid.json from Zenodo record 23201003. Spatial refresh requires NumPy,
Rasterio, pyproj, Shapely 2, openpyxl and pandas.
"""
import argparse
import csv
import gzip
import hashlib
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEIGHTS = ROOT/'scripts/inputs/metro-industry-weights.json.gz'
ACCOUNTS = ROOT/'scripts/inputs/city-industry-wang.json.gz'
OUT = ROOT/'dist/data/metro-industries.js'
FILE_HASH = {'gdp_500m_2017.tif': '8d894565f4a474545ed081705b5bfddc',
             'country_id_500m.tif': '9072136598e653d6bd3d505289f92b6c',
             'iso_to_cid.json': 'f1110990e816aef78a2d12b8d1867788'}
MODEL = ('在2015年JRC功能都市区边界上汇总2017年约500米GDP格网。每个来源地区的42部门当年人民币增加值，'
         '按该地区落入都市区的模型GDP占地区全域模型GDP的比例分配，再按圈累加。每部门使用同一地区权重；'
         '格网给总量的位置，行业结构来自投入产出研究。地理归属采用2010–2020可比面板和原研究县市对照，'
         '核对重庆城区和郊县、旧地级地区及省内合组。港澳分别按整经济体范围，台湾按GDP源底图经济体代码。'
         '覆盖率为可归属地区的格网GDP占圈内有值格网GDP之比；另列原图有值像元占比。'
         '缺测格和无法对应的地区不计入，未将已覆盖部分放大。')
SOURCES = [
    {'id': 'metro-industry-estimate', 'title': '2017年投入产出部门增加值与同年GDP格网的都市区估算',
     'url': 'https://doi.org/10.1038/s41597-025-04996-9', 'note': MODEL},
    {'id': 'wang-city-io-2002-2017', 'title': 'Wang 等 · 城市间投入产出表，2017年42部门增加值',
     'url': 'https://doi.org/10.6084/m9.figshare.27601341', 'license':'CC BY 4.0'},
    {'id': 'metro-industry-grid-2017', 'title': 'Ye, Yang · 2017年500米格网GDP及国家/经济体像元对应表',
     'url':'https://doi.org/10.5281/zenodo.23201003', 'license':'CC BY 4.0',
     'note':'空间权重取当年模型格网的不变价美元比值。分行业金额保留投入产出来源的当年人民币口径。'},
    {'id': 'ghsl-fua-2015', 'title':'JRC/OECD · 2015年模型功能都市区原始边界',
     'url':'https://human-settlement.emergency.copernicus.eu/ghs_fua.php'},
    {'id':'census-panel', 'title':'董磊等 · 2010–2020人口普查可比市县空间面板',
     'url':'https://github.com/leiii/census/tree/0ba0f1efae092f4aa6569ef38e53b3bb4d2f0087/data/census'},
    {'id':'commuting-zone-boundaries','title':'Chen、Gu、Zou · 乡镇面，用于还原重庆旧区边界',
     'url':'https://data.mendeley.com/datasets/9ng8663r8c/1','license':'CC BY 4.0'},
]


def original_files(root):
    paths = {name: root/name for name in FILE_HASH}
    for name, expected in FILE_HASH.items():
        with paths[name].open('rb') as src:
            if hashlib.file_digest(src, 'md5').hexdigest() != expected:
                raise ValueError(f'Unexpected original file: {name}')
    return paths


def refresh(raster_dir, census_dir, mrio_dir):
    import numpy as np
    import rasterio
    from rasterio.enums import MergeAlg
    from rasterio.features import rasterize
    from rasterio.windows import Window, bounds as window_bounds, transform as window_transform
    from pyproj import Transformer
    import shapely
    from build_metro_gdp import load_zones
    from build_spatial_output import native_window
    from metro_industry_units import load_units

    files = original_files(raster_dir)
    iso = json.loads(files['iso_to_cid.json'].read_text())
    assert iso['CHN'] == 48 and iso['TWN'] == 169 and all(code not in iso for code in ('HKG','MAC'))
    source_units = load_units(census_dir, mrio_dir)
    with (census_dir/'census_city_2010-2020_v1.csv').open(encoding='utf-8-sig') as src:
        for row in csv.DictReader(src):
            key = {'810000':'HKG', '820000':'MAC'}.get(row['city_code'])
            if key:
                source_units[key] = shapely.make_valid(shapely.from_wkt(row['coord']))
    keys = sorted(source_units)
    geoms = [source_units[k] for k in keys]
    tree = shapely.STRtree(geoms)
    keys.append('TWN')
    records, zone_labels, (xmin,ymax), fua_bounds = load_zones()
    zone_count, city_count = len(records)+1, len(keys)+1
    denominator = np.zeros(city_count)
    matrix = np.zeros((zone_count, city_count))
    zone_total = np.zeros(zone_count)
    zone_pixels = np.zeros(zone_count, dtype=np.int64)
    zone_valid = np.zeros_like(zone_pixels)
    taiwan_pixels = 0
    geo = Transformer.from_crs('EPSG:4326', 'ESRI:54009', always_xy=True)
    # The selected areas, including the offshore islands of the Taiwan economy,
    # are enclosed by this full geographic extent. No eFUA clipping of cities.
    bounds = shapely.total_bounds(geoms)
    bounds = [min(bounds[0], fua_bounds[0], 115.), min(bounds[1], fua_bounds[1], 3.),
              max(bounds[2], fua_bounds[2], 124.), max(bounds[3], fua_bounds[3], 27.)]
    with rasterio.open(files['gdp_500m_2017.tif']) as ds, rasterio.open(files['country_id_500m.tif']) as countries:
        if (ds.crs.to_epsg()!=4326 or ds.nodata!=-1 or ds.shape!=(31170,80152) or
                countries.transform!=ds.transform or countries.shape!=ds.shape or countries.crs!=ds.crs):
            raise ValueError('Unexpected source grid')
        window = native_window(ds, bounds)
        lon = ds.transform.c + (np.arange(window.col_off, window.col_off+window.width)+.5)*ds.transform.a
        for first in range(int(window.row_off), int(window.row_off+window.height), 64):
            h = min(64, int(window.row_off+window.height)-first)
            w = Window(window.col_off, first, window.width, h)
            ids = sorted(tree.query(shapely.box(*window_bounds(w,ds.transform)), predicate='intersects'))
            raw = ds.read(1,window=w)
            economy = countries.read(1,window=w)
            if not np.isfinite(raw).all() or np.any((raw < 0) & (raw != -1)):
                raise ValueError('Invalid source GDP cell')
            valid = raw >= 0
            owner = np.zeros(raw.shape, dtype='uint16')
            if ids:
                affine = window_transform(w, ds.transform)
                common = dict(out_shape=raw.shape,transform=affine,dtype='uint16')
                owner = rasterize([(geoms[i],i+1) for i in ids], **common)
                hits = rasterize([(geoms[i],1) for i in ids], merge_alg=MergeAlg.add, **common)
                owner[(hits != 1) | (economy!=iso['CHN'])] = 0
            taiwan = economy==iso['TWN']
            taiwan_pixels += int(np.count_nonzero(taiwan))
            owner[taiwan] = len(keys)
            denominator += np.bincount(owner[valid],weights=raw[valid],minlength=city_count)
            lat = ds.transform.f+(np.arange(first,first+h)+.5)*ds.transform.e
            if max(lat)<fua_bounds[1] or min(lat)>fua_bounds[3]:
                continue
            cols = (lon>=fua_bounds[0]) & (lon<=fua_bounds[2])
            x,y = geo.transform(*np.meshgrid(lon[cols],lat))
            rr = np.floor((ymax-y)/1000).astype(int)
            cc = np.floor((x-xmin)/1000).astype(int)
            clipped = (rr>=0)&(rr<zone_labels.shape[0])&(cc>=0)&(cc<zone_labels.shape[1])
            zones = np.zeros(rr.shape, dtype='uint16')
            zones[clipped] = zone_labels[rr[clipped],cc[clipped]]
            in_zone = zones>0
            cells = zones[in_zone]
            zone_pixels += np.bincount(cells,minlength=zone_count)
            source_values = raw[:,cols][in_zone]
            ok = source_values>=0
            cells = cells[ok]
            source_values = source_values[ok]
            zone_valid += np.bincount(cells,minlength=zone_count)
            zone_total += np.bincount(cells,weights=source_values,minlength=zone_count)
            pairs = cells.astype(int)*city_count+owner[:,cols][in_zone][ok]
            # A small dense table avoids repeated per-cell Python work.
            matrix += np.bincount(pairs,weights=source_values,minlength=zone_count*city_count).reshape(matrix.shape)
    # Independently counted across the entire original global country-ID TIFF.
    if taiwan_pixels != 159499:
        raise ValueError('The calculation window clips the Taiwan denominator')
    if np.any(matrix[:,1:].sum(axis=0)>denominator[1:]*(1+1e-10)+.01):
        raise ValueError('Assigned more than full source-region GDP')
    if not np.allclose(matrix.sum(axis=1),zone_total,rtol=2e-12,atol=.03):
        raise ValueError('Lost or duplicated a native GDP pixel')
    if zone_pixels[1:].min()<=0 or zone_total[1:].min()<=0:
        raise ValueError('Missing urban region')
    by_id = {}
    for i,record in enumerate(records,start=1):
        parts = {keys[j-1]:round(matrix[i,j],4) for j in np.flatnonzero(matrix[i]) if j}
        by_id['fua-'+str(int(record['eFUA_ID']))] = [int(zone_pixels[i]),int(zone_valid[i]),round(zone_total[i],4),parts]
    result = {'year':2017, 'denominators':{k:round(float(denominator[j]),4) for j,k in enumerate(keys,start=1)},
              'byId':by_id, 'fields':['totalPixels','validPixels','validGdp2015Usd','intersectionGdp2015UsdByCode']}
    WEIGHTS.write_bytes(gzip.compress(json.dumps(result,separators=(',',':'),sort_keys=True).encode(),mtime=0))


def build():
    with gzip.open(WEIGHTS) as src:
        weights = json.load(src)
    with gzip.open(ACCOUNTS) as src:
        source = json.load(src)
    sectors = source['sectorNamesByYear']['2017']
    assert len(sectors)==42
    accounts = {row['code']:row['values']['2017'] for row in source['rows']+source['economicAreas']}
    if any(len(a)!=42 or not all(isinstance(v,(float,int)) and math.isfinite(v) for v in a) for a in accounts.values()):
        raise ValueError('Incomplete 2017 sector values')
    denominators = weights['denominators']
    if set(denominators)-accounts.keys():
        raise ValueError('Geometry without matching MRIO region')
    used = {k:0. for k in denominators}
    by_id = {}
    for key,(all_cells,valid,all_gdp,overlap) in weights['byId'].items():
        valid_units = {k:value for k,value in overlap.items() if value>0 and denominators[k]>0}
        shares = {k:value/denominators[k] for k,value in valid_units.items()}
        for k,f in shares.items():
            used[k] += f
        estimate = [math.fsum(accounts[k][j]*f for k,f in shares.items()) for j in range(42)] if shares else None
        amount = math.fsum(valid_units.values())
        if amount>all_gdp*(1+1e-9)+.02:
            raise ValueError('Supported total larger than the urban GDP total')
        coverage = min(100.,100*amount/all_gdp)
        by_id[key] = {'values':[round(v,7) for v in estimate] if estimate else None,
                      'total':round(math.fsum(estimate),6) if estimate else None,
                      'coveragePct':round(coverage,5),'validPixelPct':round(100*valid/all_cells,5),
                      'contributingCities':len(shares),'completeWeight':abs(all_gdp-amount)<=.01}
    if len(by_id)!=1555 or any(f>1+1e-9 for f in used.values()):
        raise ValueError('Invalid spatial allocation')
    result = {'year':2017,'boundaryYear':2015,'weightYear':2017,'unit':'亿元','sectorNames':sectors,
              'sourceRegionCount':len(accounts),'matchedRegionCount':len(denominators),
              'excludedRegionCodes':sorted(accounts.keys()-denominators.keys()),
              'byId':by_id,'sourceId':'metro-industry-estimate','methodology':MODEL,'sources':SOURCES}
    OUTPUT = 'window.CIV_METRO_INDUSTRIES='+json.dumps(result,ensure_ascii=False,separators=(',',':'),allow_nan=False)+';\n'
    OUT.write_text(OUTPUT)
    print(len(by_id),sum(bool(r['values']) for r in by_id.values()),'with coverage,',len(denominators),'source areas,',
          max(used.values()),'maximum allocated regional share')


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--raster-dir',type=Path)
    p.add_argument('--census-dir',type=Path)
    p.add_argument('--mrio-dir',type=Path)
    a = p.parse_args()
    if any([a.raster_dir,a.census_dir,a.mrio_dir]):
        if not all([a.raster_dir,a.census_dir,a.mrio_dir]):
            p.error('A spatial rebuild needs all three source directories')
        refresh(a.raster_dir,a.census_dir,a.mrio_dir)
    build()
