"""Aggregate NASA MCD12Q1 land-cover classes on the existing equal-area hex grid.

Run: python3 scripts/build_surface.py [--cache /path/to/cache]
Requires numpy and Pillow. Requests only land-cover tiles intersecting an atlas hex.
The climate normal is frozen in scripts/inputs/udel-climatology-1981-2010.csv.
USGS queries can be revised in the live catalogue; the build records a fingerprint.
"""
import argparse
import base64
import hashlib
import io
import json
import math
import tempfile
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

from build_geo import C, DEG, N, R, RADIUS, RHO0, ROOT, WIDTH
from surface_context import MISSING, load_climate, load_quakes, sample_climate

YEAR = 2024
STEP = 0.005  # Degrees per geographic image pixel, close to the native 500 m MODIS raster.
BLOCK = 8
SIDE = round(BLOCK / STEP)
LAYER = 'MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual'
ENDPOINT = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi'
PALETTE = 'https://gibs.earthdata.nasa.gov/colormaps/v1.3/MODIS_IGBP_Land_Cover_Type.xml'
PRODUCT = 'https://doi.org/10.5067/MODIS/MCD12Q1.061'
# Preserve mixed cropland as its own class. Forest excludes woody savanna.
GROUPS = (
    ('forest', '森林', '#427e50', (1, 2, 3, 4, 5)),
    ('shrub', '灌丛', '#ac996d', (6, 7)),
    ('savanna', '稀树草地', '#9bab66', (8, 9)),
    ('grass', '草地', '#c1bd70', (10,)),
    ('wetland', '湿地', '#72a4a0', (11,)),
    ('crop', '耕地', '#d7ad52', (12,)),
    ('built', '建设用地', '#ad6658', (13,)),
    ('mosaic', '耕地与自然植被镶嵌', '#b0a265', (14,)),
    ('snow', '常年冰雪', '#e0ece8', (15,)),
    ('bare', '裸地', '#c4ac91', (16,)),
    ('water', '水体', '#699eb2', (17,)),
)


def source_file(cache, name, url):
    path = cache / name
    if path.exists():
        return path.read_bytes()
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=75) as res:
                data = res.read()
            if name.endswith('.png') and not data.startswith(b'\x89PNG'):
                raise ValueError(f'Expected PNG at {url}: {data[:100]!r}')
            # Interrupted downloads never enter the cache.
            with tempfile.NamedTemporaryFile(dir=cache, delete=False) as f:
                f.write(data)
            Path(f.name).replace(path)
            return data
        except (OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def color_table(cache):
    root = ET.fromstring(source_file(cache, 'palette.xml', PALETTE))
    entries = root.findall(".//ColorMap[@title='Classifications']/Entries/ColorMapEntry")
    groups = {code: idx for idx, group in enumerate(GROUPS) for code in group[3]}
    palette = {}
    for entry in entries:
        value = entry.get('sourceValue', '').split(',')[-1]
        if value.isdigit() and int(value) in groups:
            r, g, b = map(int, entry.get('rgb').split(','))
            palette[(r << 16) | (g << 8) | b] = groups[int(value)]
    assert len(palette) == 17
    return palette


def url_for(west, south):
    params = dict(SERVICE='WMS', VERSION='1.1.1', REQUEST='GetMap', SRS='EPSG:4326',
                  BBOX=f'{west},{south},{west+BLOCK},{south+BLOCK}', WIDTH=SIDE, HEIGHT=SIDE,
                  LAYERS=LAYER, STYLES='', FORMAT='image/png', TIME=f'{YEAR}-01-01')
    return ENDPOINT + '?' + urllib.parse.urlencode(params)


def load_tile(cache, tile, palette):
    west, south = tile
    raw = source_file(cache, f'{LAYER}-{YEAR}-{west}-{south}-{SIDE}.png', url_for(west, south))
    with Image.open(io.BytesIO(raw)) as image:
        if image.size != (SIDE, SIDE):
            raise ValueError(f'Unexpected GIBS tile size {image.size}')
        rgba = np.asarray(image.convert('RGBA'))
    ids = rgba[:, :, 0].astype('uint32') << 16 | rgba[:, :, 1].astype('uint32') << 8 | rgba[:, :, 2]
    classes = np.full(ids.shape, len(GROUPS), dtype=np.uint8)
    for color, group in palette.items():
        classes[ids == color] = group
    classes[rgba[:, :, 3] == 0] = len(GROUPS)
    unexpected = (classes == len(GROUPS)) & (rgba[:, :, 3] != 0) & (ids != 0x646464) & (ids != 0)
    if unexpected.any():
        raise ValueError(f'Found {unexpected.sum()} non-categorical pixels in {tile}')
    return tile, classes


def coordinates(x, y):
    rho = np.hypot(x, y + RHO0)
    lon = 105 + np.arctan2(x, y + RHO0) / (N * DEG)
    lat = np.arcsin((C - (rho*N/R)**2)/(2*N)) / DEG
    return lon, lat


def build(cache):
    geo_js = (ROOT / 'dist/data/geo.js').read_text().split('window.CIV_GEO=', 1)[1]
    geo, _ = json.JSONDecoder().raw_decode(geo_js)
    centers = np.asarray([row[:2] for row in geo['cells']])
    # One systematic 1 km x 1 km sample per point in the Albers equal-area hex.
    offsets = np.asarray([(x, y) for x in range(-12, 13) for y in range(-14, 15)
                          if abs(x) < WIDTH/2 and abs(y) < RADIUS - abs(x)/math.sqrt(3)])
    # A vertex-extrema envelope with a full sample of margin covers every block touched.
    tiles = set()
    for x, y in centers:
        lon, lat = coordinates(x + np.array([-13, -13, 13, 13]), y + np.array([-15, 15, -15, 15]))
        for west in range(math.floor(lon.min()/BLOCK)*BLOCK, math.floor(lon.max()/BLOCK)*BLOCK+1, BLOCK):
            for south in range(math.floor(lat.min()/BLOCK)*BLOCK, math.floor(lat.max()/BLOCK)*BLOCK+1, BLOCK):
                tiles.add((west, south))
    palette = color_table(cache)
    print(f'{len(tiles)} tiles; {len(offsets)} sample points per hex', flush=True)
    with ThreadPoolExecutor(max_workers=5) as pool:
        rasters = dict(pool.map(lambda t: load_tile(cache, t, palette), sorted(tiles)))
    source_hash = hashlib.sha256()
    for key in sorted(rasters):
        source_hash.update(str(key).encode())
        source_hash.update(rasters[key].tobytes())
    climate, climate_hash = load_climate(cache, source_file)
    quake_count, quake_max, quake_source, quake_events = load_quakes(cache, source_file, centers)
    auxiliary = np.empty((len(centers), 4), dtype='<i2')
    auxiliary[:, 2] = quake_count
    auxiliary[:, 3] = quake_max
    # Aggregate in chunks so intermediate coordinate arrays remain modest.
    counts = np.zeros((len(centers), len(GROUPS)), dtype='<u2')
    for start in range(0, len(centers), 200):
        batch = centers[start:start+200]
        pos = batch[:, None, :] + offsets
        lon, lat = coordinates(pos[:, :, 0], pos[:, :, 1])
        estimates = sample_climate(climate, lon, lat)
        auxiliary[start:start+len(batch), 0] = estimates['temp']
        auxiliary[start:start+len(batch), 1] = estimates['rain']
        west = np.floor(lon/BLOCK).astype(int)*BLOCK
        south = np.floor(lat/BLOCK).astype(int)*BLOCK
        xi = np.floor((lon-west)/STEP).astype(int).clip(0, SIDE-1)
        yi = np.floor((south+BLOCK-lat)/STEP).astype(int).clip(0, SIDE-1)
        sampled = np.full(xi.shape, len(GROUPS), dtype=np.uint8)
        for key, classes in rasters.items():
            mask = (west == key[0]) & (south == key[1])
            sampled[mask] = classes[yi[mask], xi[mask]]
        for idx in range(len(GROUPS)):
            counts[start:start+len(batch), idx] = (sampled == idx).sum(axis=1)
    valid = counts.sum(axis=1)
    if valid.min() == 0 or np.any(valid > len(offsets)):
        raise ValueError('Check raw coverage before publishing')
    climate_count = int(np.count_nonzero(auxiliary[:,0] != MISSING))
    if not climate_count or not np.array_equal(auxiliary[:,0] == MISSING, auxiliary[:,1] == MISSING):
        raise ValueError('Unpaired gridded climate observations')
    if not np.array_equal(quake_count == 0, quake_max == MISSING):
        raise ValueError('Earthquake counts and maximum magnitudes disagree')
    metadata = dict(year=YEAR, source='NASA MODIS · MCD12Q1 v6.1 / IGBP', url=PRODUCT,
                    method='2024 年 MODIS 500 米 IGBP 卫星土地覆盖分类。通过 GIBS 0.005° 分类栅格，在每个等面积六边形内按 1 公里间距采样，按有效样点估算各类占比。范围取完整六边形，沿海可含水域。纯耕地与农田自然植被镶嵌分别计算。',
                    climateSource=dict(source='美国特拉华大学 UDel v5.01 / NOAA PSL', url='https://psl.noaa.gov/data/gridded/data.UDel_AirT_Precip.html',
                                       period='1981–2010', validCells=climate_count, method='特拉华大学全球陆地气候 v5.01，NOAA PSL 分发。0.5° 原始气候格，按六边形内有效陆地样点取均值；相邻六边形可能共享源格。年均气温按月天数加权，年降水为月常值总和。缺少陆地源样点的格留空。', snapshotDigest=climate_hash),
                    climatePeriod='1981–2010', quakeSource=quake_source, samples=len(offsets), sourceDigest=source_hash.hexdigest(),
                    keys=[g[0] for g in GROUPS], names=[g[1] for g in GROUPS],
                    classes={g[1]:g[2] for g in GROUPS})
    encoded = base64.b64encode(counts.tobytes()).decode('ascii')
    peaks = json.dumps(quake_events, separators=(',', ':'))
    aux_encoded = base64.b64encode(auxiliary.tobytes()).decode('ascii')
    compact = json.dumps(metadata, ensure_ascii=False, separators=(',', ':'))
    js = ('/* Generated by scripts/build_surface.py from NASA categorical rasters. */\n'
          'window.CIV_SURFACE = (() => {\n'
          f'  const meta = {compact};\n'
          f'  const bytes = Uint8Array.from(atob("{encoded}"), c => c.charCodeAt(0));\n'
          '  const view = new DataView(bytes.buffer);\n'
          f'  const aux = new DataView(Uint8Array.from(atob("{aux_encoded}"), c => c.charCodeAt(0)).buffer);\n'
          f'  const peaks = {peaks};\n'
          '  const cells = [];\n'
          '  for (let offset=0; offset<bytes.length; offset+=2*meta.keys.length) {\n'
          '    const counts=meta.keys.map((_, i)=>view.getUint16(offset+2*i,true));\n'
          '    const valid=counts.reduce((sum,n)=>sum+n,0);\n'
          '    const cell={dominant:meta.names[counts.indexOf(Math.max(...counts))], samples:valid};\n'
          '    meta.keys.forEach((key,i)=>{ cell[key]=Math.round(1000*counts[i]/valid)/10; });\n'
          '    const pos = cells.length * 8;\n'
          f'    const value=(offset,scale)=>{{const v=aux.getInt16(pos+offset,true); return v==={MISSING}?null:v/scale;}};\n'
          '    cell.temp=value(0,10); cell.rain=value(2,1); cell.quakeCount=value(4,1); cell.quakeMax=value(6,100);\n'
          '    const peak=peaks[cells.length];\n'
          '    cell.quakeEvent=peak?{id:peak[0],date:peak[1],mag:cell.quakeMax,url:"https://earthquake.usgs.gov/earthquakes/eventpage/"+peak[0]}:null;\n'
          '    cells.push(cell);\n'
          '  }\n'
          '  return {...meta,cells};\n'
          '})();\n')
    out = ROOT/'dist/data/surface.js'
    out.write_text(js)
    print('raw raster SHA-256', source_hash.hexdigest(), flush=True)
    print(len(counts), 'cells;', valid.min(), 'to', valid.max(), 'valid samples per cell;', out.stat().st_size, 'bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path(tempfile.gettempdir())/'chinaciv-landcover')
    cache = parser.parse_args().cache
    cache.mkdir(parents=True, exist_ok=True)
    build(cache)
