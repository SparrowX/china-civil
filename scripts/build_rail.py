"""Build the 2024 national railway origin/destination table, in ten thousand tonnes."""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NAMES = '北京 天津 河北 山西 内蒙古 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆'.split()
CODES = '11 12 13 14 15 21 22 23 31 32 33 34 35 36 37 41 42 43 44 45 46 50 51 52 53 54 61 62 63 64 65'.split()

def build():
    with (ROOT / 'scripts/rail-freight-2024.csv').open() as f:
        header, *rows = csv.reader(f)
    names = ['合计', *NAMES]
    assert header[1:] == names and [r[0] for r in rows] == names
    matrix = [[int(v) if v else None for v in r[1:]] for r in rows]
    assert all(len(r) == 32 for r in matrix) and matrix[0][0] == 395985
    for line in [*matrix, *zip(*matrix)]:
        assert abs(sum(v for v in line[1:] if v is not None) - line[0]) <= 6
    source = {'id': 'rail-od-2024', 'title': '国家统计局《中国统计年鉴2025》表16-16 · 国家铁路地区间货物交流',
              'url': 'https://www.stats.gov.cn/sj/ndsj/2025/html/C16-16.jpg',
              'note': '国家铁路 2024 年，发送地为行、到达地为列，含省内运输。按原表保留万吨整数、空白和已公布合计。'}
    return {'year': 2024, 'unit': '万吨', 'ids': [c+'0000' for c in CODES],
            'national': matrix[0][0], 'received': matrix[0][1:], 'sent': [r[0] for r in matrix[1:]],
            'matrix': [r[1:] for r in matrix[1:]], 'sources': [source]}

if __name__ == '__main__':
    result = build()
    (ROOT / 'dist/data/rail.js').write_text('window.CIV_RAIL='+json.dumps(result, ensure_ascii=False, separators=(',', ':'))+';\n')
