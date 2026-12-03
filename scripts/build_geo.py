#!/usr/bin/env python3
"""Rebuild the interactive atlas geometry with Python's standard library.

Usage: python3 scripts/build_geo.py --cache /path/to/raw-data
Verified upstream files are cached outside the project by default.
"""
import argparse
import bz2
import hashlib
import json
import math
import struct
import tempfile
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
LAND = 'ne_50m_land.geojson'
RIVERS = 'ne_50m_rivers_lake_centerlines.geojson'
LAKES = 'ne_50m_lakes.geojson'
NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/ca96624a56bd078437bca8184e78163e5039ad19/geojson/'
INPUTS = {
    '100000_full.json': (
        'https://raw.githubusercontent.com/vicanso/charts-rs/c2a7670c72e99d0c340708de4e16b4ac4d94ca7e/asset/geo/china/100000_full.json',
        '99adfeded5223848bbe37a0a12f8023e11ee12161c7800521c27db42fdeac275'),
    'topoWorld.rda': (
        'https://raw.githubusercontent.com/dankelley/oce/0f964553a2dd90ca79d6d024df63f4dd9422eae8/data/topoWorld.rda',
        '0b0d6f88551194d32718cafdec1a2e491f46f6342fe741331cf673919c8f7f39'),
    LAND: (NE + LAND, 'e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b'),
    RIVERS: (NE + RIVERS, 'f286e0ce978fde999ca2d7a78c764be08542e19b63cded52b05c12d5173ccc51'),
    LAKES: (NE + LAKES, 'd350b75978b26fe839b797c2c529b2fb8f47fb3983c03f4964e36d5df9378a52'),
}
DEG = math.pi / 180
R = 6371.0088
N = (math.sin(25 * DEG) + math.sin(47 * DEG)) / 2
C = math.cos(25 * DEG) ** 2 + 2 * N * math.sin(25 * DEG)
RHO0 = R * math.sqrt(C - 2 * N * math.sin(35 * DEG)) / N
WIDTH = 25
RADIUS = WIDTH / math.sqrt(3)
PITCH = RADIUS * 1.5
REGION = (47, -4, 159, 68)


def project(lon, lat):
    rho = R * math.sqrt(C - 2 * N * math.sin(lat * DEG)) / N
    angle = N * (lon - 105) * DEG
    return rho * math.sin(angle), rho * math.cos(angle) - RHO0


def unproject(x, y):
    rho = math.hypot(x, y + RHO0)
    return (105 + math.atan2(x, y + RHO0) / N / DEG,
            math.asin((C - (rho * N / R) ** 2) / (2 * N)) / DEG)


def read_source(cache, name):
    url, expected = INPUTS[name]
    path = cache / name
    if not path.exists():
        raw = urllib.request.urlopen(url, timeout=60).read()
    else:
        raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError(f'{name}: upstream snapshot has changed, check provenance before rebuilding')
    if not path.exists():
        path.write_bytes(raw)
    return raw


def dem_sampler(raw):
    # This verified RDX2 snapshot stores two XDR double vectors and a column-major
    # R integer matrix with longitude varying fastest. Assert each vector header.
    data = bz2.decompress(raw)
    def vector(kind, count, fmt):
        marker = struct.pack('>II', kind, count)
        if data.count(marker) != 1:
            raise ValueError('Unexpected topology R serialization')
        return struct.unpack_from(f'>{count}{fmt}', data, data.index(marker) + 8)
    lons = vector(14, 720, 'd')
    lats = vector(14, 360, 'd')
    z = vector(525, 720 * 360, 'i')
    assert (lons[0], lons[-1], lats[0], lats[-1]) == (-179.75, 179.75, -89.75, 89.75)
    def sample(lon, lat):
        fx, fy = (lon - lons[0]) * 2, (lat - lats[0]) * 2
        i, j = math.floor(fx), math.floor(fy)
        dx, dy = fx-i, fy-j
        values = [(z[720*(j+yy)+i+xx], wx*wy)
                  for xx, wx in [(0, 1-dx), (1, dx)] for yy, wy in [(0, 1-dy), (1, dy)]]
        # Eastern coastal pixels can average sea floor and land. Retain only
        # onshore candidates there. Preserve below-sea-level inland depressions.
        if lon > 105:
            values = [(v, w) for v, w in values if v >= 0]
        total = sum(w for _, w in values)
        return sum(v*w for v, w in values) / total if total > 0 else None
    return sample


def polys(geometry):
    return geometry['coordinates'] if geometry['type'] == 'MultiPolygon' else [geometry['coordinates']]


def simplify(line, tolerance):
    if len(line) < 4:
        return line
    stack = [(0, len(line)-1)]
    keep = {0, len(line)-1}
    while stack:
        start, end = stack.pop()
        ax, ay = line[start]
        bx, by = line[end]
        dx, dy = bx-ax, by-ay
        norm = dx*dx + dy*dy
        best, split = tolerance*tolerance, None
        for k in range(start+1, end):
            px, py = line[k]
            t = max(0, min(1, ((px-ax)*dx+(py-ay)*dy)/norm)) if norm else 0
            d2 = (px-ax-dx*t)**2 + (py-ay-dy*t)**2
            if d2 > best:
                best, split = d2, k
        if split is not None:
            keep.add(split)
            stack.extend([(start, split), (split, end)])
    return [line[i] for i in sorted(keep)]


def compact(points, tolerance=1.5, closed=True):
    pts = simplify(points, tolerance)
    # Keep tiny islands as polygons even below the simplifying tolerance.
    if closed and len(pts) < 4 and len(points) >= 4:
        n = len(points)-1
        pts = [points[i] for i in sorted({0, n//3, 2*n//3, n})]
    return [[round(x, 2), round(y, 2)] for x, y in pts]


def ring_bounds(points):
    return [min(p[0] for p in points), min(p[1] for p in points),
            max(p[0] for p in points), max(p[1] for p in points)]


def clip_ring(ring):
    # Sutherland–Hodgman clips coast geometry to the regional display extent.
    result = list(ring[:-1])
    for dimension, value, sign in [(0, REGION[0], 1), (0, REGION[2], -1),
                                    (1, REGION[1], 1), (1, REGION[3], -1)]:
        inp, result = result, []
        if not inp:
            break
        a = inp[-1]
        for b in inp:
            a_in = (a[dimension]-value)*sign >= 0
            b_in = (b[dimension]-value)*sign >= 0
            if a_in != b_in:
                t = (value-a[dimension]) / (b[dimension]-a[dimension])
                result.append([a[k] + t*(b[k]-a[k]) for k in (0, 1)])
            if b_in:
                result.append(b)
            a = b
    return result + [result[0]] if len(result) >= 3 else []


def assign_cells(ring, code, cells):
    # Even/odd scan conversion samples exact center containment before display simplification.
    _, top, _, bottom = ring_bounds(ring)
    for row in range(math.ceil(top/PITCH), math.floor(bottom/PITCH)+1):
        y = PITCH * row
        xs = sorted(x1 + (y-y1)*(x2-x1)/(y2-y1)
                    for (x1,y1),(x2,y2) in zip(ring, ring[1:]) if (y1 > y) != (y2 > y))
        offset = WIDTH/2 * (row % 2)
        for left, right in zip(xs[::2], xs[1::2]):
            for col in range(math.ceil((left-offset)/WIDTH), math.ceil((right-offset)/WIDTH)):
                cells[(row, col)] = code


def extract_outline(edges):
    graph = defaultdict(set)
    for (a,b), count in edges.items():
        if count % 2:
            graph[a].add(b)
            graph[b].add(a)
    rings = []
    while graph:
        first = next(iter(graph))
        ring = [first]
        while True:
            a = ring[-1]
            b = min(graph[a])
            for k, v in [(a,b),(b,a)]:
                graph[k].remove(v)
                if not graph[k]:
                    del graph[k]
            ring.append(b)
            if b == first:
                break
        rings.append(compact([project(*p) for p in ring]))
    return rings


def build(cache):
    sample = dem_sampler(read_source(cache, 'topoWorld.rda'))
    def features(name):
        return json.loads(read_source(cache, name))['features']
    provinces, dashes, edges, grid = [], [], Counter(), {}
    core_points, all_points = [], []
    for feat in features('100000_full.json'):
        props = feat['properties']
        code = str(props['adcode'])
        rings = []
        for polygon in polys(feat['geometry']):
            assert len(polygon) == 1, 'Unexpected inner ring; update cell subtraction'
            raw = [tuple(p) for p in polygon[0]]
            geom = [project(*p) for p in raw]
            rings.append(compact(geom))
            if code.isdigit():
                edges.update(tuple(sorted((a,b))) for a,b in zip(raw, raw[1:]) if a != b)
                assign_cells(geom, code, grid)
                core_points.extend(q for p,q in zip(raw,geom) if p[1]>=17)
            all_points.extend(geom)
        if not code.isdigit():
            dashes.extend(rings)
        else:
            provinces.append(dict(code=code,name=props['name'],rings=rings))
    cells = []
    for (row,col), code in sorted(grid.items()):
        x, y = col*WIDTH + (row%2)*WIDTH/2, row*PITCH
        z = sample(*unproject(x, y))
        nw = sample(*unproject(x-12.5, y-12.5))
        se = sample(*unproject(x+12.5, y+12.5))
        relief = math.tanh((se-nw)/520) if nw is not None and se is not None else 0
        cells.append([x, round(y, 2), code, round(z) if z is not None else None, round(relief, 3)])
    def regional_rings(source, tol):
        result = []
        for feat in features(source):
            for poly in polys(feat['geometry']):
                for raw in poly:
                    ring = clip_ring(raw)
                    if ring:
                        result.append(compact([project(*p) for p in ring], tol))
        return result
    rivers = []
    for f in features(RIVERS):
        g = f['geometry']
        for line in (g['coordinates'] if g['type']=='MultiLineString' else [g['coordinates']]):
            if any(REGION[0]<=x<=REGION[2] and REGION[1]<=y<=REGION[3] for x,y in line):
                rivers.append(compact([project(*p) for p in line], 1.5, closed=False))
    return dict(bounds=[round(x) for x in ring_bounds(core_points)],
                fullBounds=[round(x) for x in ring_bounds(all_points)],
                hexKm=WIDTH, radius=RADIUS, provinces=provinces, outline=extract_outline(edges),
                land=regional_rings(LAND, 2.2), lakes=regional_rings(LAKES, 1.1),
                rivers=rivers, dashes=dashes, cells=cells,
                sources=[
                    dict(id='province',name='阿里云 DataV.GeoAtlas',year='2026 年镜像',url='https://datav.aliyun.com/portal/school/atlas/area_selector',detail='34 个省级区域及海域标绘，底图作概览。'),
                    dict(id='elevation',name='NOAA / oce · topoWorld',year='2019 存档',url='https://search.r-project.org/CRAN/refmans/oce/html/topoWorld.html',detail='源网格 0.5°；在六边形中心双线性插值，海岸剔除水深样本。'),
                    dict(id='physical',name='Natural Earth',year='1:50m',url='https://www.naturalearthdata.com/downloads/50m-physical-vectors/',detail='周边陆地、主要河道及湖泊。')
                ])


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--cache', type=Path, default=Path(tempfile.gettempdir())/'chinaciv-geocache')
    args = p.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    geo = build(args.cache)
    data = json.dumps(geo, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    js = f"""/* Generated by scripts/build_geo.py. All projected units are kilometres. */
window.CIV_GEO={data};
(() => {{
  const rad = Math.PI / 180, n = {N!r}, c = {C!r}, radius = {R!r}, rho0 = {RHO0!r};
  window.CIV_GEO.project = (lon, lat) => {{
    const rho = radius * Math.sqrt(c - 2 * n * Math.sin(lat * rad)) / n;
    const a = n * (lon - 105) * rad;
    return [rho * Math.sin(a), rho * Math.cos(a) - rho0];
  }};
  window.CIV_GEO.unproject = (x, y) => {{
    const rho = Math.hypot(x, y + rho0);
    return [105 + Math.atan2(x, y + rho0) / n / rad,
      Math.asin((c - (rho * n / radius) ** 2) / (2 * n)) / rad];
  }};
}})();
"""
    out = ROOT/'dist/data/geo.js'
    out.write_text(js, encoding='utf8')
    print(f"{len(geo['cells']):,} cell centers, {len(geo['provinces'])} province geometries, "
          f"{len(geo['rivers'])} river lines, {len(geo['lakes'])} lake rings; {out.stat().st_size:,} bytes")


if __name__ == '__main__':
    main()
