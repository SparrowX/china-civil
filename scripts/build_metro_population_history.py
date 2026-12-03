"""Aggregate GHS-POP R2023A 1 km resident counts in the original 2015 eFUA polygons.

Run python scripts/build_metro_population_history.py --cache DIR [--download].
Requires Python 3.11+, NumPy, Rasterio, and Shapely 2. The checked-in tile
manifest pins each original source archive. --record-hashes is for initial
ingest of a documented public release.
"""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import gzip
import hashlib
import json
import math
from pathlib import Path
import tempfile
from urllib.request import Request, urlopen
import zipfile

import numpy as np
from rasterio import features
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
import shapely

from build_metros import FIELDS, ROOT, SNAPSHOT

MANIFEST = ROOT/'scripts/inputs/metro-population-tiles.json'
OUTPUT = ROOT/'dist/data/metro-population-history.js'
OUTLINE_HASH = '660ec6f780c5b33634653a47e6aada539510d6eb16847f8fbab49448ceea6c14'
BASE = 'https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_POP_GLOBE_R2023A'
SOURCE = {
    'id': 'metro-population-history', 'title': '欧盟联合研究中心 · GHS-POP R2023A 一公里居住人口',
    'url': 'https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php',
    'doi': '10.2905/2FF68A52-5B5B-4A22-8F40-C41DA8332CFE',
    'authors': 'M. Schiavina, S. Freire, A. Carioli, K. MacManus', 'license': 'CC BY 4.0',
    'note': '欧洲委员会联合研究中心 GHS-POP R2023A V1.0，World Mollweide 1 km，人/像元。1975至2020年为各期模型估计，2025年为该版本的短期预测。',
}
METHOD = ('按2015年GHS-FUA R2019A同一边界，累加GHS-POP R2023A每五年的1公里原始像元人数。'
          '采用World Mollweide等积网格；每圈所有时期均使用有数据的共同像元，先加总再四舍五入到人。'
          '2025年是模型预测。来源版本和空间尺度分别记录，原始都市区卡片的人口沿用GHS-POP R2019A。')


def make_masks():
    if hashlib.sha256(SNAPSHOT.read_bytes()).hexdigest() != OUTLINE_HASH:
        raise ValueError('Changed 2015 eFUA geometry snapshot')
    with gzip.open(SNAPSHOT) as src:
        rows = [dict(zip(FIELDS, row, strict=True)) for row in json.load(src)]
    boundaries = shapely.from_wkb([base64.b64decode(r['geom'])[40:] for r in rows])
    tree = shapely.STRtree(boundaries)
    xmin, ymin, xmax, ymax = shapely.total_bounds(boundaries)
    observed = np.zeros(1+len(rows), dtype=np.int64)
    masks = {}
    for row in range(math.floor((9e6-ymax)/1e6)+1, math.ceil((9e6-ymin)/1e6)+1):
        for col in range(math.floor((xmin+18041000)/1e6)+1, math.ceil((xmax+18041000)/1e6)+1):
            west, north = -18041000+(col-1)*1000000, 9000000-(row-1)*1000000
            box = shapely.box(west, north-1e6, west+1e6, north)
            ids = sorted(tree.query(box, predicate='intersects'))
            if not ids:
                continue
            affine = from_origin(west, north, 1000, 1000)
            labels = features.rasterize([(boundaries[i], i+1) for i in ids], out_shape=(1000, 1000),
                                        transform=affine, fill=0, dtype='uint16')
            cells = np.flatnonzero(labels)
            if len(cells):
                zone = labels.ravel()[cells]
                masks[row, col] = affine, cells, zone
                observed += np.bincount(zone, minlength=len(observed))
    expected = np.array([int(r['FUA_area']) for r in rows])
    if len(rows) != 1555 or not np.array_equal(observed[1:], expected):
        raise ValueError('Pixel assignment differs from the individual published eFUA areas')
    if expected.sum() != 392596:
        raise ValueError('Unexpected total eFUA area')
    return rows, masks


def tile_name(year, row, col):
    return f'GHS_POP_E{year}_GLOBE_R2023A_54009_1000_V1_0_R{row}_C{col}.zip'


def download(cache, name):
    target = cache/name
    if target.exists():
        return
    product = name.split('_V1_0_')[0]
    url = f'{BASE}/{product}/V1-0/tiles/{name}'
    for attempt in range(4):
        try:
            req = Request(url, headers={'User-Agent': 'chinaciv population history'})
            with urlopen(req, timeout=100) as src, tempfile.NamedTemporaryFile(dir=cache, delete=False) as dest:
                path = Path(dest.name)
                while chunk := src.read(1<<20):
                    dest.write(chunk)
            with zipfile.ZipFile(path) as archive:
                if archive.testzip():
                    raise ValueError('Invalid ZIP member')
            path.replace(target)
            return
        except (OSError, ValueError, zipfile.BadZipFile):
            if 'path' in locals():
                path.unlink(missing_ok=True)
            if attempt == 3:
                raise


def aggregate(cache, years, hashes, record):
    rows, masks = make_masks()
    n = len(rows)+1
    sums = np.zeros((len(years), n))
    supported = np.zeros(n, dtype=np.int64)
    valid_counts = np.zeros((len(years), n), dtype=np.int64)
    for (r, c), (affine, cells, zones) in masks.items():
        portions = []
        for year in years:
            name = tile_name(year, r, c)
            data = (cache/name).read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            if record:
                hashes[name] = digest
            if hashes.get(name) != digest:
                raise ValueError(f'Tile digest mismatch: {name}')
            with zipfile.ZipFile(cache/name) as archive:
                with MemoryFile(archive.read(name[:-4]+'.tif')) as memory, memory.open() as raster:
                    if (raster.shape != (1000,1000) or raster.transform != affine or raster.nodata != -200
                            or raster.crs.to_authority() != ('ESRI', '54009') or raster.count != 1):
                        raise ValueError(f'Tile differs from source grid: {name}')
                    values = raster.read(1).ravel()[cells]
            if not np.isfinite(values).all() or np.any((values<0) & (values!=-200)):
                raise ValueError(f'Invalid population value: {name}')
            portions.append(values)
        common = np.logical_and.reduce([p>=0 for p in portions])
        supported += np.bincount(zones[common], minlength=n)
        for i, values in enumerate(portions):
            sums[i] += np.bincount(zones[common], weights=values[common], minlength=n)
            valid_counts[i] += np.bincount(zones[values>=0], minlength=n)
    if (supported[1:]<=0).any() or (sums[:,1:]<0).any():
        raise ValueError('Missing a functional urban area')
    result = {}
    partial = {}
    for i, row in enumerate(rows, start=1):
        key = 'fua-'+str(int(row['eFUA_ID']))
        result[key] = np.rint(sums[:,i]).astype(int).tolist()
        total = int(row['FUA_area'])
        if supported[i] != total:
            partial[key] = {'common': int(supported[i]), 'total': total, 'valid': valid_counts[:,i].tolist()}
    source = {**SOURCE, 'name': SOURCE['title']}
    return {'sourceId': SOURCE['id'], 'years': years, 'projectionYears': [y for y in years if y>2020],
            'defaultPeriod': [2000,2020], 'boundaryYear': 2015, 'boundarySourceId': 'ghsl-fua-2015',
            'byId': result, 'incompleteCellsById': partial,
            'coverage': {'zoneCount': len(rows), 'allCells': 392596, 'commonCells': int(supported.sum()),
                         'partialZones': len(partial), 'tilesPerYear': len(masks)},
            'methodology': METHOD, 'sources': [source]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, required=True)
    parser.add_argument('--download', action='store_true')
    parser.add_argument('--record-hashes', action='store_true')
    parser.add_argument('--years', type=int, nargs='+')
    args = parser.parse_args()
    if args.years and not args.record_hashes:
        parser.error('--years is used when recording inputs for a new release')
    manifest = {} if args.record_hashes else json.loads(MANIFEST.read_text())
    years = sorted(set(args.years or manifest.get('years', range(1975,2030,5))))
    if 2000 not in years or 2020 not in years or any(y not in range(1975,2030,5) for y in years):
        parser.error('Missing default historical period or unsupported year')
    pins = manifest.get('sha256', {})
    if args.download:
        args.cache.mkdir(parents=True, exist_ok=True)
        _, masks = make_masks()
        with ThreadPoolExecutor(max_workers=12) as pool:
            list(pool.map(lambda name: download(args.cache, name),
                          [tile_name(y,r,c) for y in years for r,c in masks]))
    payload = aggregate(args.cache, years, pins, args.record_hashes)
    if args.record_hashes:
        pinned_2020 = json.loads((ROOT/'scripts/ghsl-population-tiles.json').read_text())
        if any(digest != pinned_2020[key] for key,digest in pins.items() if '_E2020_' in key):
            raise ValueError('2020 source differs from prior audited data')
        MANIFEST.write_text(json.dumps({'years': years, 'sha256': pins}, indent=2, sort_keys=True)+'\n')
    OUTPUT.write_text('window.CIV_METRO_POP_HISTORY='+json.dumps(payload, ensure_ascii=False,
                                                                 separators=(',', ':'))+';\n')
    print(years, payload['coverage'], OUTPUT.stat().st_size)
