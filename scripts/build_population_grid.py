"""Aggregate JRC's 2020 GHS-POP 1 km equal-area population raster to atlas grids.

Python 3 with numpy, pyproj and rasterio. The manifest pins every input tile.
Pixel centers are assigned to the nearest grid center on the unbounded hex lattice.
"""
import argparse
import base64
from itertools import groupby
import hashlib
import json
import tempfile
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from pyproj import Transformer
from rasterio.io import MemoryFile

from build_geo import C, DEG, N, PITCH, R, RHO0, ROOT, WIDTH

STEM='GHS_POP_E2020_GLOBE_R2023A_54009_1000_V1_0'
TILES_URL=('https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_POP_GLOBE_R2023A/'
           'GHS_POP_E2020_GLOBE_R2023A_54009_1000/V1-0/tiles/')
MANIFEST=ROOT/'scripts'/'ghsl-population-tiles.json'
DOC='https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php'


def tile_range(x,y):
    # Include 25 km around all cell centers: more than the hex radius and
    # distortion between Albers and Mollweide at these latitudes.
    rho=np.hypot(x,y+RHO0)
    lon=105+np.arctan2(x,y+RHO0)/N/DEG
    lat=np.arcsin((C-(rho*N/R)**2)/(2*N))/DEG
    mx,my=Transformer.from_crs('EPSG:4326','ESRI:54009',always_xy=True).transform(lon,lat)
    tiles=set()
    for dx in (-25000,25000):
        for dy in (-25000,25000):
            cc=np.floor((mx+dx+18041000)/1e6).astype(int)+1
            rr=np.floor((9000000-my+dy)/1e6).astype(int)+1
            tiles.update(zip(rr.tolist(),cc.tolist()))
    return sorted(tiles)


def fetch(cache,row,col,pins):
    name=f'{STEM}_R{row}_C{col}.zip'
    p=cache/name
    if pins is not None and name not in pins: raise ValueError('Unpinned input: '+name)
    if not p.exists():
        request=urllib.request.Request(TILES_URL+name,headers={'User-Agent':'chinaciv census build'})
        for attempt in range(3):
            try:
                data=urllib.request.urlopen(request,timeout=90).read()
                break
            except (OSError,urllib.error.URLError):
                if attempt==2: raise
        if pins is not None and hashlib.sha256(data).hexdigest()!=pins[name]:
            raise ValueError('Input digest mismatch: '+name)
        p.write_bytes(data)
    digest=hashlib.sha256(p.read_bytes()).hexdigest()
    if pins is not None and pins[name]!=digest: raise ValueError('Input digest mismatch: '+name)
    return name,digest


def packed_grid(values):
    # Runs of missing (-1) or zero are common in the bounding rectangle.
    # Codes 0 and 1 start such a run, followed by its length. Positive counts
    # start at code 2. Each code is an unsigned LEB128 integer.
    stream=bytearray()
    def write_code(n):
        while n>=128:
            stream.append((n&127)|128)
            n >>= 7
        stream.append(n)
    for kind,group in groupby(values.tolist(),key=lambda n: min(n,1)):
        if kind<=0:
            write_code(kind+1)
            write_code(sum(1 for _ in group))
        else:
            for n in group: write_code(n+1)
    return base64.b64encode(stream).decode('ascii')


def write_city_grid(values, bounds, spacing, source):
    x0,y0,width,height=bounds
    meta=json.dumps(dict(year=2020,spacing=spacing,x0=x0,y0=y0,width=width,height=height,
                         source=source),ensure_ascii=False,separators=(',',':'))
    js='''/* GHS-POP 2020, R2023A. Integer residents per 5 km cell. */
window.CIV_CITY_GRID=(()=>{
  const grid=META, bytes=atob(PACKED), people=new Int32Array(grid.width*grid.height);
  let offset=0, i=0;
  function integer(){
    let n=0, shift=0, byte;
    do { byte=bytes.charCodeAt(offset++); n+=(byte&127)*2**shift; shift+=7; } while(byte&128);
    return n;
  }
  while(offset<bytes.length){
    const n=integer();
    if(n>=2){people[i++]=n-1;continue;}
    const run=integer(); people.fill(n-1,i,i+run); i+=run;
  }
  if(i!==people.length)throw new Error('GHS-POP grid length mismatch');
  grid.people=people;
  grid.value=(x,y)=>{
    const c=Math.floor((x-grid.x0)/grid.spacing),r=Math.floor((y-grid.y0)/grid.spacing);
    if(r<0||r>=grid.height||c<0||c>=grid.width)return null;
    const count=people[r*grid.width+c];return count>=0?count:null;
  };
  return grid;
})();\n'''
    (ROOT/'dist/data/civ-city-grid.js').write_text(js.replace('META',meta).replace('PACKED',json.dumps(packed_grid(values))))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=Path(tempfile.gettempdir())/'chinaciv-ghsl')
    args=parser.parse_args()
    args.cache.mkdir(parents=True,exist_ok=True)
    geo=json.JSONDecoder().raw_decode((ROOT/'dist/data/geo.js').read_text().split('window.CIV_GEO=',1)[1])[0]
    xy=np.array([r[:2] for r in geo['cells']]);size=len(xy)
    rr=np.rint(xy[:,1]/PITCH).astype(int)
    cc=np.rint((xy[:,0]-(rr%2)*WIDTH/2)/WIDTH).astype(int)
    rmin,rmax=rr.min(),rr.max()
    cmin,cmax=cc.min(),cc.max()
    index=np.full((rmax-rmin+1,cmax-cmin+1),-1,dtype=int)
    index[rr-rmin,cc-cmin]=np.arange(size)
    totals=np.zeros(size); support=np.zeros(size,dtype=int)
    spacing=5
    x0=int(np.floor((xy[:,0].min()-WIDTH/2)/spacing))*spacing
    y0=int(np.floor((xy[:,1].min()-geo['radius'])/spacing))*spacing
    fw=int(np.ceil((xy[:,0].max()+WIDTH/2-x0)/spacing))
    fh=int(np.ceil((xy[:,1].max()+geo['radius']-y0)/spacing))
    fine_totals=np.zeros(fw*fh)
    fine_support=np.zeros(fw*fh,dtype=int)
    tiles=tile_range(xy[:,0],xy[:,1])
    pins=json.loads(MANIFEST.read_text()) if MANIFEST.exists() else None
    with ThreadPoolExecutor(max_workers=5) as pool:
        downloaded=dict(pool.map(lambda t:fetch(args.cache,*t,pins),tiles))
    to_lonlat=Transformer.from_crs('ESRI:54009','EPSG:4326',always_xy=True)
    for name in downloaded:
        with zipfile.ZipFile(args.cache/name) as archive:
            with MemoryFile(archive.read(name[:-4]+'.tif')) as mem, mem.open() as raster:
                data=raster.read(1); bounds=raster.bounds
                assert raster.width==raster.height==1000 and raster.res==(1000,1000)
                rows,cols=np.nonzero(np.isfinite(data)&(data>=0))
        lon,lat=to_lonlat.transform(bounds.left+(cols+.5)*1000,bounds.top-(rows+.5)*1000)
        valid=np.isfinite(lon)&np.isfinite(lat)
        samples=data[rows[valid],cols[valid]]
        lon,lat=lon[valid],lat[valid]
        rho=R*np.sqrt(C-2*N*np.sin(lat*DEG))/N
        angle=N*(lon-105)*DEG
        x,y=rho*np.sin(angle),rho*np.cos(angle)-RHO0
        # A nearest hex center can lie in either of the two rows bracketing
        # the pixel. Select between the nearest column on each candidate row.
        r0=np.floor(y/PITCH).astype(int)
        r1=r0+1
        c0=np.rint(x/WIDTH-(r0%2)/2).astype(int)
        c1=np.rint(x/WIDTH-(r1%2)/2).astype(int)
        d0=(x-WIDTH*(c0+(r0%2)/2))**2+(y-r0*PITCH)**2
        d1=(x-WIDTH*(c1+(r1%2)/2))**2+(y-r1*PITCH)**2
        r=np.where(d0<=d1,r0,r1);c=np.where(d0<=d1,c0,c1)
        inside=(r>=rmin)&(r<=rmax)&(c>=cmin)&(c<=cmax)
        ids=index[r[inside]-rmin,c[inside]-cmin];hit=ids>=0
        values=samples[inside][hit]
        totals+=np.bincount(ids[hit],values,minlength=size)
        fid=(np.floor((y[inside][hit]-y0)/spacing).astype(int)*fw+
             np.floor((x[inside][hit]-x0)/spacing).astype(int))
        fine_totals+=np.bincount(fid,values,minlength=fw*fh)
        fine_support+=np.bincount(fid,minlength=fw*fh)
        support+=np.bincount(ids[hit],minlength=size)
    if (support>0).sum()<size*.98: raise ValueError('Incomplete GHS-POP tile coverage')
    if max(support)>580: raise ValueError('Overlapping raster pixels')
    source={'id':'ghsl-pop','name':'欧盟联合研究中心（JRC）GHS-POP R2023A',
            'title':'GHS-POP 2020 · 1 公里常住人口栅格','url':DOC,
            'authors':'Schiavina M., Freire S., Carioli A., MacManus K. — European Commission, Joint Research Centre',
            'note':'依建筑分布分配人口的统计模型。将 1 公里像元按中心归入 25 公里六边格后加总，单位为人；边界格按完整六边形计算，可能含邻区人口。不与中国人口普查总数校准。'}
    payload={'year':2020,'source':source,'people':[int(round(t)) if n else None for t,n in zip(totals,support)]}
    out=ROOT/'dist/data/population-grid.js'
    out.write_text('window.CIV_POPGRID='+json.dumps(payload,ensure_ascii=False,separators=(',',':'))+';\n')
    if abs(fine_totals.sum()-totals.sum())>1 or fine_support.sum()!=support.sum():
        raise ValueError('Pixel totals disagree between the two output grids')
    fine_values=np.where(fine_support>0,np.rint(fine_totals),-1).astype(np.int32)
    fine_source={**source,'note':'2020 年居住人口模型。每个有效的 1 公里像元按中心落入等积投影下的 5 公里方格，合计后取整，单位为人。仅纳入地图六边形范围内的像元。沿海、边境的方格可能只覆盖部分面积。'}
    write_city_grid(fine_values,(x0,y0,fw,fh),spacing,fine_source)
    print(f'{sum(fine_support>0):,} cells with GHS-POP at 5 km. Dense shape {fw} × {fh}; '
          f'{int(np.max(fine_values)):,} people in the most populated fine cell.')
    if pins is None: MANIFEST.write_text(json.dumps(downloaded,indent=2,sort_keys=True)+'\n')
    print(f'{len(tiles)} input tiles; {sum(support):,} valid pixel centers; '
          f'{sum(support>0):,}/{len(totals):,} mapped hexes; {sum(totals):,.0f} estimated residents inside the mapped hexes.')

if __name__=='__main__': main()
