"""Sum 2023 native GDP pixels within the 2015 JRC functional urban areas.

Python 3.11+, numpy, rasterio, pyproj and shapely >= 2.
Run python scripts/build_metro_gdp.py --cache /path/to/raw-raster-cache.
Append --check to rebuild in memory and compare the shipped artifact byte for byte.
The existing spatial-output downloader verifies the original GeoTIFF.
"""

import argparse
import base64
import gzip
import json
from pathlib import Path
import tempfile

import numpy as np
from pyproj import Transformer
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin
from rasterio.windows import Window
import shapely

from build_metros import FIELDS, ROOT, SNAPSHOT
from build_spatial_output import input_file, native_window


FUA_CRS = "ESRI:54009"
FUA_CELL_M = 1000
METHODOLOGY = (
    "以 JRC/OECD 的 2015 年功能都市区边界汇总 2023 年约 500 米 GDP 模型，金额单位为亿美元（2015 年不变价）。"
    "按原像元中心确定归属，保留源数据的零值。海洋或未赋国家代码的像元标为缺测，金额仅合计有效像元，"
    "不按覆盖率放大。覆盖率为边界内有效像元数占全部原像元中心数的比例。模型未分行业。"
)


def load_zones():
    with gzip.open(SNAPSHOT, "rt", encoding="utf-8") as source:
        records = [dict(zip(FIELDS, row, strict=True)) for row in json.load(source)]
    geometries = []
    for record in records:
        blob = base64.b64decode(record["geom"])
        # JRC GeoPackage geometries have a 40-byte header and an XY envelope.
        if blob[:2] != b"GP" or blob[3] != 3:
            raise ValueError("Unexpected source geometry encoding")
        geometries.append(shapely.from_wkb(blob[40:]))
    coords = shapely.get_coordinates(geometries)
    if not (coords % FUA_CELL_M == 0).all():
        raise ValueError("Urban area boundaries are not on the original 1 km grid")
    xmin, ymin = coords.min(axis=0)
    xmax, ymax = coords.max(axis=0)
    grid_shape = (int((ymax - ymin) / FUA_CELL_M), int((xmax - xmin) / FUA_CELL_M))
    labels = rasterize(((shape, i + 1) for i, shape in enumerate(geometries)), out_shape=grid_shape,
                       transform=from_origin(xmin, ymax, FUA_CELL_M, FUA_CELL_M), dtype="uint16")
    # All 1 km cells assigned once. A gap, overlap or unrepresented ring changes these counts.
    counts = np.bincount(labels.ravel(), minlength=len(records) + 1)[1:]
    expected = [record["FUA_area"] for record in records]
    np.testing.assert_array_equal(counts, expected)
    to_lonlat = Transformer.from_crs(FUA_CRS, "EPSG:4326", always_xy=True)
    lon, lat = to_lonlat.transform(coords[:, 0], coords[:, 1])
    return records, labels, (xmin, ymax), (lon.min(), lat.min(), lon.max(), lat.max())


def aggregate(dataset, labels, corner, bounds, count):
    if dataset.crs.to_epsg() != 4326 or dataset.nodata != -1 or dataset.shape != (31170, 80152):
        raise ValueError("Unexpected GDP GeoTIFF specifications")
    # The native Mollweide rings consist exclusively of horizontal/vertical 1 km cell edges.
    # In this northern-hemisphere extent their WGS84 extrema are at edge endpoints.
    window = native_window(dataset, bounds)
    lon = dataset.transform.c + (np.arange(window.col_off, window.col_off + window.width) + .5) * dataset.transform.a
    transform = Transformer.from_crs(dataset.crs, FUA_CRS, always_xy=True)
    totals = np.zeros(count + 1)
    all_pixels = np.zeros(count + 1, dtype=np.int64)
    valid_pixels = np.zeros_like(all_pixels)
    zero_pixels = np.zeros_like(all_pixels)
    xmin, ymax = corner
    for start in range(int(window.row_off), int(window.row_off + window.height), 64):
        height = min(64, int(window.row_off + window.height) - start)
        lat = dataset.transform.f + (np.arange(start, start + height) + .5) * dataset.transform.e
        x, y = transform.transform(*np.meshgrid(lon, lat))
        rows = np.floor((ymax - y) / FUA_CELL_M).astype(int)
        cols = np.floor((x - xmin) / FUA_CELL_M).astype(int)
        inside = (rows >= 0) & (rows < labels.shape[0]) & (cols >= 0) & (cols < labels.shape[1])
        zones = np.zeros(rows.shape, dtype=labels.dtype)
        zones[inside] = labels[rows[inside], cols[inside]]
        in_zone = zones > 0
        if not np.any(in_zone):
            continue
        raw = dataset.read(1, window=Window(window.col_off, start, window.width, height))[in_zone]
        zones = zones[in_zone]
        if not np.all(np.isfinite(raw)) or np.any((raw != dataset.nodata) & (raw < 0)):
            raise ValueError("Unknown negative or nonfinite GDP value")
        valid = raw != dataset.nodata
        all_pixels += np.bincount(zones, minlength=count + 1)
        valid_pixels += np.bincount(zones[valid], minlength=count + 1)
        zero_pixels += np.bincount(zones[raw == 0], minlength=count + 1)
        totals += np.bincount(zones[valid], weights=raw[valid], minlength=count + 1)
    return totals[1:], all_pixels[1:], valid_pixels[1:], zero_pixels[1:]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(tempfile.gettempdir()) / "chinaciv-spatial-raster")
    parser.add_argument("--output", type=Path, default=ROOT / "dist/data/metro-gdp.js")
    parser.add_argument("--check", action="store_true", help="Rebuild and compare without rewriting the site file")
    args = parser.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    records, labels, corner, bounds = load_zones()
    with rasterio.open(input_file(args.cache, "gdp.tif")) as gdp:
        totals, all_pixels, valid, zero = aggregate(gdp, labels, corner, bounds, len(records))
    by_id = {}
    for i, record in enumerate(records):
        key = "fua-" + str(int(record["eFUA_ID"]))
        if key in by_id or not 0 <= zero[i] <= valid[i] <= all_pixels[i]:
            raise ValueError(f"Invalid coverage or duplicate urban area: {key}")
        by_id[key] = {
            "modelGdp2023": round(float(totals[i]) / 1e8, 6) if valid[i] else None,
            "gdpAreaKm2": int(record["FUA_area"]),
            "gdpPixels": int(all_pixels[i]), "gdpValidPixels": int(valid[i]),
            "gdpMissingPixels": int(all_pixels[i] - valid[i]), "gdpZeroPixels": int(zero[i]),
            "gdpPixelCoverage": round(100 * float(valid[i]) / all_pixels[i], 4) if all_pixels[i] else None,
        }
    payload = {"year": 2023, "boundaryYear": 2015, "unit": "亿美元（2015 年不变价）",
               "methodology": METHODOLOGY, "sourceIds": ["nightGDP2023", "ghsl-fua-2015"], "byId": by_id}
    text = "window.CIV_METRO_GDP=" + json.dumps(payload, ensure_ascii=False, separators=(",", ":"),
                                              allow_nan=False) + ";\n"
    if args.check:
        if args.output.read_bytes() != text.encode("utf-8"):
            raise ValueError(f"Rebuilt data differ from {args.output}")
    else:
        args.output.write_text(text, encoding="utf-8")
    print(len(by_id), "urban areas;", int((valid > 0).sum()), "with GDP;", int(valid.sum()), "valid of",
          int(all_pixels.sum()), "pixels;", int((valid == all_pixels).sum()), "complete areas")


if __name__ == "__main__":
    main()
