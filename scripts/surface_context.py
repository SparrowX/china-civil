"""UDel / NOAA PSL climate normals and USGS ComCat earthquake counts for atlas hexes."""
import csv
import hashlib
import io
import struct
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from build_geo import PITCH, ROOT, WIDTH, project

CLIMATE_URL = 'https://psl.noaa.gov/thredds/dodsC/Datasets/udel.airt.precip/'
CLIMATE_SNAPSHOT = ROOT/'scripts/inputs/udel-climatology-1981-2010.csv'
QUAKE_URL = 'https://earthquake.usgs.gov/fdsnws/event/1/query'
QUAKE_YEARS = range(2000, 2025, 5)
MISSING = -32768


def fetch_climate_snapshot(cache, fetch):
    # UDel v5.01 on NOAA PSL. A DAP2 Grid serializes its array first, then
    # time, latitude and longitude. Read the maps too so georeferencing is checked.
    rows, cols = 113, 143
    values = {}
    for variable in ('air', 'precip'):
        query = urllib.parse.quote(f'{variable}[0:1:11][68:1:180][139:1:281]', safe=':')
        url = f'{CLIMATE_URL}{variable}.mon.v501.ltm.1981-2010.nc.dods?{query}'
        raw = fetch(cache, f'udel-{variable}-1981-2010.dods', url)
        header, body = raw.split(b'Data:\n', 1)
        if f'Float32 {variable}[time = 12][lat = 113][lon = 143]'.encode() not in header:
            raise ValueError('Unrecognized DAP2 array dimensions')
        pos = 0

        def array(size, dtype):
            nonlocal pos
            if struct.unpack_from('>II', body, pos) != (size,size):
                raise ValueError('Invalid DAP2 array length')
            result = np.frombuffer(body, dtype=dtype, count=size, offset=pos+8)
            pos += 8+result.nbytes
            return result

        cube = array(12*rows*cols,'>f4').reshape(12,rows,cols).astype('float64')
        array(12,'>f8')
        lats = array(rows,'>f4')
        lons = array(cols,'>f4')
        assert pos == len(body)
        assert np.allclose(lats,55.75 - np.arange(rows)/2)
        assert np.allclose(lons,69.75 + np.arange(cols)/2)
        cube[cube < -1000] = np.nan
        if variable == 'air':
            # The period contains 7 leap years in 30 years.
            days = [31,28+7/30,31,30,31,30,31,31,30,31,30,31]
            values['temp'] = np.average(cube,axis=0,weights=days)
        else:
            values['rain'] = 10*cube.sum(axis=0)  # Monthly land precipitation totals are in cm.
    CLIMATE_SNAPSHOT.parent.mkdir(exist_ok=True)
    with CLIMATE_SNAPSHOT.open('w') as f:
        f.write('latitude,longitude,annual_temperature_C,annual_precipitation_mm\n')
        for i,lat in enumerate(lats):
            for j,lon in enumerate(lons):
                temp, rain = values['temp'][i,j],values['rain'][i,j]
                if np.isfinite(temp) and np.isfinite(rain):
                    f.write(f'{lat:g},{lon:g},{temp:.3f},{rain:.2f}\n')


def load_climate(cache, fetch):
    if not CLIMATE_SNAPSHOT.exists():
        fetch_climate_snapshot(cache, fetch)
    climate = {key:np.full((113,143), np.nan) for key in ['temp','rain']}
    with CLIMATE_SNAPSHOT.open() as f:
        for record in csv.DictReader(f):
            i = round((55.75-float(record['latitude']))*2)
            j = round((float(record['longitude'])-69.75)*2)
            climate['temp'][i,j] = float(record['annual_temperature_C'])
            climate['rain'][i,j] = float(record['annual_precipitation_mm'])
    return climate, hashlib.sha256(CLIMATE_SNAPSHOT.read_bytes()).hexdigest()


def sample_climate(climate, lon, lat):
    row = np.floor((56-lat)*2).astype(int)
    col = np.floor((lon-69.5)*2).astype(int)
    out = {}
    for key, grid in climate.items():
        sample = grid[row,col]
        count = np.isfinite(sample).sum(axis=1)
        values = np.nansum(sample, axis=1, dtype='float64') / np.maximum(count, 1)
        out[key] = np.where(count, np.rint(values*(10 if key=='temp' else 1)), MISSING).astype('<i2')
    return out


def load_quakes(cache, fetch, centers):
    def get_csv(start):
        # The full bounding box exceeds the service's 20,000-event ceiling.
        params = dict(format='csv', starttime=f'{start}-01-01',
                      endtime=f'{start+4}-12-31T23:59:59.999', minmagnitude=4.5,
                      minlatitude=2, maxlatitude=55, minlongitude=72, maxlongitude=136,
                      eventtype='earthquake', orderby='time-asc')
        return fetch(cache, f'comcat-{start}-M4.5.csv', QUAKE_URL+'?'+urllib.parse.urlencode(params))

    center_index = {}
    for index, (x,y) in enumerate(centers):
        row = round(y/PITCH)
        col = round(x/WIDTH - (row % 2)/2)
        center_index[row,col] = index

    counts = np.zeros(len(centers), dtype='<i2')
    strongest = np.full(len(centers), MISSING, dtype='<i2')
    peak_events = {}
    event_ids = set()
    snapshot = hashlib.sha256()
    with ThreadPoolExecutor(max_workers=3) as pool:
        for raw in pool.map(get_csv, QUAKE_YEARS):
            snapshot.update(hashlib.sha256(raw).digest())
            reader = csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))
            for event in reader:
                event_id = event['id']
                if event_id in event_ids:
                    continue
                event_ids.add(event_id)
                mag = float(event['mag'])
                if mag < 4.5 or event['type'] != 'earthquake':
                    raise ValueError(f'Unexpected ComCat filter result: {event_id}')
                x, y = project(float(event['longitude']), float(event['latitude']))
                nearest_row = round(y/PITCH)
                candidates = []
                for row in range(nearest_row-1, nearest_row+2):
                    col = round(x/WIDTH - (row%2)/2)
                    distance = (row*PITCH-y)**2 + ((col+(row%2)/2)*WIDTH-x)**2
                    candidates.append((distance,row,col))
                _, row, col = min(candidates)
                index = center_index.get((row,col))
                if index is not None:
                    counts[index] += 1
                    encoded_mag = round(mag*100)
                    if encoded_mag > strongest[index]:
                        strongest[index] = encoded_mag
                        peak_events[index] = [event_id, event['time'][:10]]
    summary = dict(source='USGS ComCat 综合地震目录', url='https://earthquake.usgs.gov/data/comcat/',
                   period='2000–2024', minMagnitude=4.5, count=int(counts.sum()),
                   method='2000 至 2024 年 UTC；按 ComCat 首选震级筛选 M≥4.5、类型为地震的事件。按震中归入整格，0 表示该时段目录中无符合条件事件。次数不代表受灾人数或未来风险。',
                   snapshotDigest=snapshot.hexdigest())
    return counts, strongest, summary, peak_events
