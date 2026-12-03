"""Clip Natural Earth's generalized transport lines and intersect them with atlas hexes.

Dependencies: pyshp and shapely 2+. Pass a download directory containing the two
Natural Earth 1:10m zip files or let the script fetch the public-domain sources.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import urllib.request

import shapefile
from shapely import STRtree, make_valid, union_all
from shapely.geometry import LineString, Polygon
from build_geo import project

base=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('cache',type=Path)
cache=parser.parse_args().cache
cache.mkdir(exist_ok=True,parents=True)
geo=json.loads((base/'dist/data/geo.js').read_text().split('window.CIV_GEO=',1)[1].split(';\n',1)[0])
land=union_all([make_valid(Polygon(r)) for p in geo['provinces'] for r in p['rings']])
radius=geo['radius']
hexes=[Polygon([(x+radius*math.sin(k*math.pi/3),y+radius*math.cos(k*math.pi/3)) for k in range(6)]) for x,y,*_ in geo['cells']]
index=STRtree(hexes)
payload={'sources':[],'network':{}}
for mode,archive,name in [('road','roads','公路'),('rail','railroads','铁路')]:
    url='https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_'+archive+'.zip'
    path=cache/url.rsplit('/',1)[1]
    if not path.exists():
        urllib.request.urlretrieve(url,path)
    reader=shapefile.Reader(str(path))
    lengths=[0.0]*len(hexes)
    lines=[]
    records=0
    for record in reader.iterShapeRecords():
        if record.record.featurecla not in ('Railroad','Road'):
            continue
        shape=record.shape
        xmin,ymin,xmax,ymax=shape.bbox
        if xmin>136 or xmax<73 or ymin>54 or ymax<18:
            continue
        found=False
        limits=[*shape.parts,len(shape.points)]
        for start,end in zip(limits,limits[1:]):
            projected=LineString([project(*p[:2]) for p in shape.points[start:end]])
            clipped=land.intersection(projected)
            parts=clipped.geoms if hasattr(clipped,'geoms') else [clipped]
            for part in parts:
                if part.geom_type!='LineString' or part.length<.01:
                    continue
                # Use the unsimplified source for lengths. Display tolerance is 0.8 km.
                found=True
                lines.append([[round(x,2),round(y,2)] for x,y in part.simplify(.8).coords])
                for cell in index.query(part,predicate='intersects'):
                    lengths[cell]+=hexes[cell].intersection(part).length
        records+=found
    assert records>100 and any(lengths)
    payload['network'][mode]={'sourceFeatures':records,'lines':lines,'cellKm':[round(v,2) for v in lengths]}
    payload['sources'].append({'id':'ne-'+archive,'name':'Natural Earth · 1:10m '+name,'title':'Natural Earth · 1:10m '+name,'url':'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/'+archive+'/','download':url,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'note':'公开领域小比例尺线网。按图幅裁切，格内里程使用原线在等积投影下的长度。无收录线以零显示。线路通车状态和全部地方道路未核实。'})
    print(mode,records,len(lines),sum(v>0 for v in lengths),round(sum(lengths)))
(base/'dist/data/transport-network.js').write_text('window.CIV_TRANSPORT_NETWORK='+json.dumps(payload,ensure_ascii=False,separators=(',',':'))+';\n')
