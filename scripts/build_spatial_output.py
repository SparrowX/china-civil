"""Aggregate MapSPAM 2020, GDP 2023 and GHS-BUILT-S 2020 to atlas grids.

Requires Python 3.11+, numpy, rasterio, pyproj and shapely >= 2. Run with --cache to reuse downloads.
The web app needs only the generated spatial-output.js and city-output.js.
"""
import argparse
import hashlib
import json
import math
import os
import shutil
import tempfile
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import Window
import shapely
from build_population_grid import packed_grid
from build_geo import C, DEG, N, PITCH, R, RADIUS, RHO0, ROOT, WIDTH, unproject

NRES_STEM='GHS_BUILT_S_NRES_E2020_GLOBE_R2023A_4326_30ss'
NRES_URL=('https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_BUILT_S_GLOBE_R2023A/'
          +NRES_STEM+'/V1-0/'+NRES_STEM+'_V1_0.zip')
SPAM = 'https://digital-atlas.s3.amazonaws.com/cdh/data/mapspam2020-v2r2/cog/spam2020-'
INPUTS = {
    'spam-production.tif': (SPAM+'production-all.tif','sha256','4c23250fd780bab4d8193ecfea6f6b0f5fbc080fc41ee1e56166b5e1d133c8c2'),
    'spam-harvested_area.tif': (SPAM+'harvested_area-all.tif','sha256','758eeb1c92b0339bc7e6cfe930080e255268770d79ba9817a9c4886130656336'),
    'spam-yield.tif': (SPAM+'yield-all.tif','sha256','a77f78ea36a144fd677203f9e8a59e79bfc95b78c5d363a402854ec5aec20b3b'),
    'nres.zip': (NRES_URL,'sha256','22b39f250e230da0130e6ad99763cd30dd293e4fef3d6589978725dba25f3a34'),
    'gdp.tif': ('https://zenodo.org/api/records/23201003/files/gdp_500m_2023.tif/content','md5','03e50c17a48fe55fd4168cc26408d592'),
}
SOURCES = [
    dict(id='mapspam2020', title='IFPRI · MapSPAM 2020 v2r2 作物空间生产模型',
         url='https://doi.org/10.7910/DVN/SWPENT', distribution='https://cgiar-climate-data-hub.github.io/catalog/spam2020/',
         year=2020, license='CC BY-SA 4.0', licenseUrl='https://creativecommons.org/licenses/by-sa/4.0/',
         note='IFPRI 的模型把农业统计结合农地分布等信息分配至 5 角分格。使用 CGIAR 发布的原分辨率 GeoTIFF，汇总灌溉与雨养全部生产方式。六边格汇总及单产派生数据沿用 CC BY-SA 4.0。'),
    dict(id='nightGDP2023', title='Ye, Yang · 全球 500 米 GDP 模型，2023 图幅',
         url='https://doi.org/10.5281/zenodo.23201003', year=2023, license='CC BY 4.0', licenseUrl='https://creativecommons.org/licenses/by/4.0/',
         note='用夜间灯光、耕地、LandScan 人口和世界银行 GDP 估算经济活动分布。单位为 2015 年不变美元，模型原值为每像元美元。'),
    dict(id='jrcNonres2020',title='欧洲委员会 JRC · GHS-BUILT-S 非住宅建筑占地',
         url='https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA',
         year=2020,license='CC BY 4.0',licenseUrl='https://creativecommons.org/licenses/by/4.0/',
         note='Pesaresi 与 Politis，GHS-BUILT-S R2023A。结合 Sentinel-2、Landsat 推断主要非住宅用途的建筑占地，原格单位平方米。地图将 2020 年 30 角秒栅格汇总为平方公里。'),
]
CROPS = [
    ('rice','Rice','稻谷'),('whea','Wheat','小麦'),('maiz','Maize','玉米'),('soyb','Soy','大豆'),
    ('pota','Potato','马铃薯'),('rape','Rapeseed','油菜籽'),('cott','Cotton','籽棉'),
    ('grou','Groundnut','带壳花生'),('sugc','Sugarcane','甘蔗'),
]
CROP_NOTE = ('2020 年 IFPRI MapSPAM 模型估算。按原始 5 角分像元与本格在等积投影中的交叠面积计入产量。'
             '统计灌溉和雨养合计，保留原栅格有值的部分；全格缺测时留空。边界格覆盖完整六边形。')


def input_file(cache, name):
    url, algo, expected = INPUTS[name]
    path = cache/name
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=cache, delete=False) as out:
            tmp = Path(out.name)
        try:
            if name=='gdp.tif':
                download_ranges(url,tmp,734748533)
            else:
                with urllib.request.urlopen(url, timeout=180) as stream, tmp.open('wb') as out:
                    shutil.copyfileobj(stream, out, 1024*1024)
            if digest(tmp, algo) != expected:
                raise ValueError('Downloaded raster does not match pinned checksum: '+name)
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
    elif digest(path, algo) != expected:
        raise ValueError('Cached raster does not match pinned checksum: '+name)
    return path


def download_ranges(url,path,size):
    # The publisher can end long-running responses early; fetch bounded parts.
    step=12*1024**2
    with path.open('wb') as out:
        out.truncate(size)
        def part(start):
            end=min(size,start+step)
            request=urllib.request.Request(url,headers={'Range':f'bytes={start}-{end-1}'})
            for attempt in range(3):
                try:
                    with urllib.request.urlopen(request,timeout=90) as response:
                        expected=f'bytes {start}-{end-1}/{size}'
                        if response.status!=206 or response.headers.get('Content-Range')!=expected:
                            raise OSError('Publisher returned an unexpected range')
                        data=response.read()
                    if len(data)!=end-start:
                        raise OSError('Truncated range')
                    os.pwrite(out.fileno(),data,start)
                    return
                except OSError:
                    if attempt==2: raise
        with ThreadPoolExecutor(max_workers=5) as pool:
            list(pool.map(part,range(0,size,step)))


def digest(path, algo):
    with path.open('rb') as f:
        return hashlib.file_digest(f, algo).hexdigest()


def project(lon, lat):
    rho = R*np.sqrt(C-2*N*np.sin(lat*DEG))/N
    ang = N*(lon-105)*DEG
    return rho*np.sin(ang), rho*np.cos(ang)-RHO0


def get_grid():
    text=(ROOT/'dist/data/geo.js').read_text().split('window.CIV_GEO=',1)[1]
    data=json.JSONDecoder().raw_decode(text)[0]
    xy=np.array([r[:2] for r in data['cells']])
    # Restore unrounded lattice centers for exact shared edges.
    rows=np.rint(xy[:,1]/PITCH).astype(int)
    cols=np.rint(xy[:,0]/WIDTH-(rows%2)/2).astype(int)
    xy=np.column_stack((WIDTH*(cols+(rows%2)/2),PITCH*rows))
    corners=np.array([[0,-RADIUS],[WIDTH/2,-RADIUS/2],[WIDTH/2,RADIUS/2],
                      [0,RADIUS],[-WIDTH/2,RADIUS/2],[-WIDTH/2,-RADIUS/2]])
    vertices=xy[:,None,:]+corners
    polygons=shapely.polygons(vertices)
    lonlat=np.array([unproject(x,y) for x,y in vertices.reshape(-1,2)])
    bounds=(*lonlat.min(axis=0),*lonlat.max(axis=0))
    return rows,cols,polygons,bounds


def native_window(dataset,bounds):
    assert dataset.crs.to_epsg()==4326 and dataset.transform.b==dataset.transform.d==0
    w=dataset.window(*bounds)
    x0,y0=math.floor(w.col_off),math.floor(w.row_off)
    return Window(x0,y0,math.ceil(w.col_off+w.width)-x0,math.ceil(w.row_off+w.height)-y0)


def layer(key,name,unit,note,year,source,values,stops,palette,digits=0):
    finite=np.isfinite(values)
    return dict(key=key,name=name,unit=unit,note=note,year=year,sourceId=source,
                values=[round(float(v),digits) if ok else None for v,ok in zip(values,finite)],
                validCells=int(finite.sum()), stops=stops,palette=palette)


def crops(cache,polygons,bounds):
    tree=shapely.STRtree(polygons)
    count=len(polygons)
    shape=(len(CROPS),count)
    totals=np.zeros(shape)
    support=np.zeros(shape)
    area=np.zeros((3,count))
    weighted_yield=np.zeros((3,count))
    transferred=np.zeros(len(CROPS))
    with ExitStack() as stack:
        prod,harvested,native_yield=[stack.enter_context(rasterio.open(input_file(cache,name)))
                                    for name in ('spam-production.tif','spam-harvested_area.tif','spam-yield.tif')]
        for product in (harvested,native_yield):
            assert prod.descriptions==product.descriptions and prod.shape==product.shape
            # Published COG bounds differ by < 0.03 m at their far edge.
            np.testing.assert_allclose(prod.bounds,product.bounds,rtol=0,atol=3e-7)
        assert prod.count==46 and abs(prod.transform.a-1/12)<1e-8
        bands=[prod.descriptions.index(c[0])+1 for c in CROPS]
        w=native_window(prod,bounds)
        for offset in range(0,int(w.height),24):
            sub=Window(w.col_off,w.row_off+offset,w.width,min(24,w.height-offset))
            output=prod.read(bands,window=sub)
            ha=harvested.read(bands[:3],window=sub)
            yield_rate=native_yield.read(bands[:3],window=sub)
            valid=np.isfinite(output)&(output>=0)
            valid_yield=np.isfinite(ha)&(ha>0)&np.isfinite(yield_rate)&(yield_rate>=0)
            vr,vc=np.nonzero(valid.any(axis=0)|valid_yield.any(axis=0))
            if not len(vr): continue
            tr=prod.window_transform(sub)
            corners=[]
            for dx,dy in ((0,0),(1,0),(1,1),(0,1)):
                lon,lat=tr*(vc+dx,vr+dy)
                corners.append(np.column_stack(project(lon,lat)))
            footprints=shapely.polygons(np.stack(corners,axis=1))
            pi,hi=tree.query(footprints,predicate='intersects')
            areas=shapely.area(shapely.intersection(footprints[pi],polygons[hi]))
            inside=areas>1e-10
            pi,hi,areas=pi[inside],hi[inside],areas[inside]
            fractions=areas/shapely.area(footprints)[pi]
            assert np.max(np.bincount(pi,weights=fractions),initial=0)<1.0000001
            for b in range(len(bands)):
                ok=valid[b,vr[pi],vc[pi]]
                ids=hi[ok]
                amount=output[b,vr[pi[ok]],vc[pi[ok]]].astype(float)*fractions[ok]
                totals[b]+=np.bincount(ids,weights=amount,minlength=count)
                transferred[b]+=amount.sum()
                support[b]+=np.bincount(ids,weights=areas[ok],minlength=count)
                if b<3:
                    keep=valid_yield[b,vr[pi],vc[pi]]
                    row,col=vr[pi[keep]],vc[pi[keep]]
                    weight=ha[b,row,col]*fractions[keep]
                    area[b]+=np.bincount(hi[keep],weights=weight,minlength=count)
                    weighted_yield[b]+=np.bincount(hi[keep],weights=weight*yield_rate[b,row,col],minlength=count)
    np.testing.assert_allclose(totals.sum(axis=1),transferred,rtol=1e-12)
    assert np.all(support<=shapely.area(polygons)[None,:]+1e-5)
    totals[support==0]=np.nan
    result=[layer('spatialStaples','稻麦玉米合计 · 作物模型','吨',
                  CROP_NOTE+' 各作物分别汇总，三种作物均有原格记录时才显示合计。',2020,'mapspam2020',
                  totals[:3].sum(axis=0),[0,5000,30000,100000,250000],'green',1)]
    for b,(_,suffix,name) in enumerate(CROPS):
        result.append(layer('spatial'+suffix,name+'产量 · 作物模型','吨',CROP_NOTE,2020,'mapspam2020',
                            totals[b],[0,1000,10000,50000,150000],'green',1))
        if b<3:
            productivity=np.full(count,np.nan)
            np.divide(weighted_yield[b],area[b],where=area[b]>0,out=productivity)
            result.append(layer('spatial'+suffix+'Yield',name+'单产 · 作物模型','公斤/公顷',
                                '2020 年 IFPRI MapSPAM 原始单产栅格，按原像元落入本格的收获面积加权平均。'
                                '无正收获面积或无单产记录时留空。覆盖灌溉和雨养全部生产方式。',
                                2020,'mapspam2020',productivity,[0,2500,4500,6500,9000],'earth'))
    return result


def zonal_sums(raster,rows,cols,bounds,fine):
    count=len(rows)
    r0,c0=rows.min(),cols.min()
    index=np.full((rows.max()-r0+1,cols.max()-c0+1),-1)
    index[rows-r0,cols-c0]=np.arange(count)
    totals=np.zeros(count)
    support=np.zeros(count,int)
    transferred=0.
    fine_size=fine['width']*fine['height']
    fine_totals=np.zeros(fine_size)
    fine_support=np.zeros(fine_size,int)
    with rasterio.open(raster) as f:
        assert f.count==1
        w=native_window(f,bounds)
        for offset in range(0,int(w.height),96):
            sub=Window(w.col_off,w.row_off+offset,w.width,min(96,w.height-offset))
            data=f.read(1,window=sub)
            rr,cc=np.nonzero(np.isfinite(data)&(data>=0)&(data!=f.nodata))
            lon,lat=f.window_transform(sub)*(cc+.5,rr+.5)
            x,y=project(lon,lat)
            # Assign native pixel centers in the full lattice before the map mask.
            low=np.floor(y/PITCH).astype(int)
            high=low+1
            lc=np.rint(x/WIDTH-(low%2)/2).astype(int)
            hc=np.rint(x/WIDTH-(high%2)/2).astype(int)
            dl=(x-WIDTH*(lc+(low%2)/2))**2+(y-PITCH*low)**2
            dh=(x-WIDTH*(hc+(high%2)/2))**2+(y-PITCH*high)**2
            r=np.where(dl<=dh,low,high)-r0
            c=np.where(dl<=dh,lc,hc)-c0
            near=(r>=0)&(r<index.shape[0])&(c>=0)&(c<index.shape[1])
            ids=index[r[near],c[near]]
            hit=ids>=0
            values=data[rr[near][hit],cc[near][hit]].astype(float)
            ids=ids[hit]
            totals+=np.bincount(ids,weights=values,minlength=count)
            support+=np.bincount(ids,minlength=count)
            fx=np.floor((x[near][hit]-fine['x0'])/fine['spacing']).astype(int)
            fy=np.floor((y[near][hit]-fine['y0'])/fine['spacing']).astype(int)
            assert not np.any((fx<0)|(fy<0)|(fx>=fine['width'])|(fy>=fine['height']))
            indexes=fx+fine['width']*fy
            fine_totals+=np.bincount(indexes,weights=values,minlength=fine_size)
            fine_support+=np.bincount(indexes,minlength=fine_size)
            transferred+=values.sum()
    np.testing.assert_allclose(totals.sum(),transferred,rtol=1e-12)
    assert (support>0).sum()>count*.98
    totals[support==0]=np.nan
    np.testing.assert_allclose(fine_totals.sum(),transferred,rtol=1e-12)
    assert fine_support.sum()==support.sum()
    fine_totals[fine_support==0]=np.nan
    return totals,fine_totals


def spatial_layers(cache,rows,cols,bounds,fine):
    gdp_path=input_file(cache,'gdp.tif')
    with rasterio.open(gdp_path) as f:
        assert f.nodata==-1 and f.shape==(31170,80152)
    coarse_gdp,fine_gdp=zonal_sums(gdp_path,rows,cols,bounds,fine)
    note=('2023 年经济活动的 500 米模型估计，依据夜间灯光、耕地、LandScan 人口和世界银行 GDP。'
          '将原像元的 2015 年不变美元按像元中心归入本格并相加，折合亿美元。模型保留零值；'
          '全格无有效像元则留空。完整边界格可能含邻区。与按省分摊的 2024 年现价人民币 GDP 口径不同。')
    gdp_layer=layer('spatialGDP','GDP · 夜光与耕地模型','亿美元（2015 年不变价）',note,2023,'nightGDP2023',
                 coarse_gdp/1e8,[0,.5,5,25,100],'gold',5)
    archive=input_file(cache,'nres.zip')
    with zipfile.ZipFile(archive) as zipped:
        member,=[n for n in zipped.namelist() if n.endswith('.tif')]
        # Extract the verified single TIFF to the raw cache for tiled random access.
        with zipped.open(member) as src,tempfile.NamedTemporaryFile(dir=cache,suffix='.tif') as tmp:
            shutil.copyfileobj(src,tmp,1024*1024)
            tmp.flush()
            with rasterio.open(tmp.name) as f:
                assert abs(f.transform.a-1/120)<1e-7 and f.count==1
            coarse_nres,fine_nres=zonal_sums(tmp.name,rows,cols,bounds,fine)
    note=('2020 年 JRC GHS-BUILT-S 用卫星影像识别以非住宅用途为主的建筑占地。'
          '把 30 角秒原像元按中心计入本格并按面积求和，单位平方公里。该指标描述建筑占地，就业人数与工作地点须另行统计。')
    nres_layer=layer('spatialNonres','非住宅建筑占地 · 遥感模型','平方公里',note,2020,'jrcNonres2020',
                     coarse_nres/1e6,[0,.5,2,8,25],'earth',6)
    gdp_note='2023 年基于夜光、耕地、LandScan 人口和世界银行 GDP 的模型。500 米原像元按中心归入地图范围内的 5 公里方格，汇总为 2015 年不变价亿美元。'
    nres_note='2020 年 JRC 主要非住宅用途建筑占地。30 角秒原像元按中心归入地图范围内的 5 公里方格，加总并换算为平方公里。'
    specs=[(gdp_layer,'localGDP',gdp_note,fine_gdp,10**8,[0,.05,.5,2,10]),
           (nres_layer,'localNonres',nres_note,fine_nres,10**6,[0,.02,.2,1,5])]
    return [gdp_layer,nres_layer],specs


def write_city_output(specs,geometry):
    layers={}
    for coarse,key,note,raw,scale,stops in specs:
        finite=np.isfinite(raw)
        assert np.max(raw[finite])<2**53
        integers=np.where(finite,np.rint(raw),-1).astype(np.int64)
        source_meta={k:coarse[k] for k in ('name','unit','palette','sourceId','year')}
        layers[key]=dict(**source_meta,key=key,validCells=int(finite.sum()),note=note,stops=stops,
                         scale=scale,packed=packed_grid(integers))
    meta=json.dumps(dict(**geometry,layers=layers),ensure_ascii=False,separators=(',',':'))
    js='''/* Native economic and building rasters aggregated to 5 km atlas squares. */
window.CIV_CITY_OUTPUT=(()=>{
  const grid=META;
  for(const layer of Object.values(grid.layers)){
    const bytes=atob(layer.packed), values=new Float64Array(grid.width*grid.height);
    let offset=0,i=0;
    function integer(){
      let n=0,factor=1,byte;
      do {byte=bytes.charCodeAt(offset++); n+=(byte&127)*factor; factor*=128;} while(byte&128);
      return n;
    }
    while(offset<bytes.length){
      const code=integer();
      if(code>=2){values[i++]=(code-1)/layer.scale;continue}
      const run=integer(); values.fill(code-1,i,i+run); i+=run;
    }
    if(i!==values.length)throw new Error('Spatial output grid length mismatch');
    layer.values=values;delete layer.packed;
  }
  grid.value=(key,x,y)=>{
    const col=Math.floor((x-grid.x0)/grid.spacing),row=Math.floor((y-grid.y0)/grid.spacing);
    if(!grid.layers[key]||col<0||row<0||col>=grid.width||row>=grid.height)return null;
    const value=grid.layers[key].values[row*grid.width+col];
    return value>=0?value:null;
  };
  return grid;
})();
'''
    (ROOT/'dist/data/city-output.js').write_text(js.replace('META',meta),encoding='utf8')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache',type=Path,default=Path(tempfile.gettempdir())/'chinaciv-spatial-raster')
    args=parser.parse_args()
    args.cache.mkdir(exist_ok=True,parents=True)
    rows,cols,polygons,bounds=get_grid()
    layers=crops(args.cache,polygons,bounds)
    grid_js=(ROOT/'dist/data/civ-city-grid.js').read_text().split('const grid=',1)[1]
    grid=json.JSONDecoder().raw_decode(grid_js)[0]
    fine={k:grid[k] for k in ('spacing','x0','y0','width','height')}
    assert fine['spacing']==5
    national,local=spatial_layers(args.cache,rows,cols,bounds,fine)
    layers=national+layers
    write_city_output(local,fine)
    payload=dict(sources=SOURCES,layers=layers)
    rendered='window.CIV_SPATIAL_OUTPUT='+json.dumps(payload,ensure_ascii=False,separators=(',',':'),allow_nan=False)+';\n'
    path=ROOT/'dist/data/spatial-output.js'
    path.write_text(rendered,encoding='utf-8')
    for l in layers:
        print(l['key'],l['validCells'],max(v for v in l['values'] if v is not None))


if __name__=='__main__':
    main()
