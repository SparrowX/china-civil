"""Sample NASA Blue Marble: Next Generation, July 2004, for the map's color palette.

Input: a binary P6 PPM of the equirectangular NASA July global image.
Original: https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/
This release uses the 2048 x 1024 July downsample distributed in MaxwellLee/physics-lab:
https://github.com/MaxwellLee/physics-lab/blob/main/assets/textures/SOURCES.md
Build: djpeg -rgb earth_2048.jpg > /tmp/earth.ppm
       python3 scripts/surface_tint.py /tmp/earth.ppm dist/data/tint.js

Channels encode an artistic dry/green color mix and brightness, not land-use classes.
"""
import base64
import json
import math
import sys
from pathlib import Path

def clamp(v):
    return max(0, min(1, v))

def run(src, dest):
    with Path(src).open('rb') as f:
        assert f.readline().strip() == b'P6'
        line = f.readline()
        while line.startswith(b'#'):
            line = f.readline()
        w, h = map(int, line.split())
        assert f.readline().strip() == b'255'
        buf = f.read()
    west, south, east, north, step = 55, 4, 150, 61, 0.25
    cols, rows = round((east-west)/step)+1, round((north-south)/step)+1
    raw = bytearray()
    for row in range(rows):
        lat = north - step*row
        for col in range(cols):
            lon = west + step*col
            x, y = int((lon+180)*w/360), int((90-lat)*h/180)
            start=(y*w+x)*3
            r,g,b=buf[start:start+3]
            dryness = clamp((r-g+8)/39)
            brightness=clamp((r*.28+g*.60+b*.12)/186)
            raw.append(round(dryness*15)*16+round(brightness*15))
    data = dict(west=west,north=north,step=step,cols=cols,rows=rows,
                values=base64.b64encode(raw).decode('ascii'))
    Path(dest).write_text('window.CIV_TINT='+json.dumps(data,separators=(',',':'))+';\n')
if __name__ == '__main__':
    run(*sys.argv[1:])
