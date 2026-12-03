"""Build county demographic health observations for the atlas, using Python and Node."""
import argparse
import csv
import gzip
import hashlib
import io
import json
from collections import Counter
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile

from build_housing_stock import CHECKSUM, NS, ROOT, URL, current_districts

DATA = ROOT / 'scripts/inputs/county-health-2010.tsv.gz'
OUTPUT = ROOT / 'dist/data/county-health.js'
FIELDS = {'BN': ('crudeBirth2010', '人口粗出生率'), 'BO': ('crudeDeath2010', '人口粗死亡率'),
          'BP': ('naturalIncrease2010', '人口自然增长率')}
SOURCE_ID = 'census-vital-2010'
FORM_URL = 'https://www.stats.gov.cn/sj/pcsj/rkpc/6rp/html/fu09.htm'
UNDER5_PAGES = ROOT / 'scripts/inputs/county-under5-page-index.tsv.gz'
UNDER5_PDF = 'https://ars.els-cdn.com/content/image/1-s2.0-S0140673615005541-mmc1.pdf'
UNDER5_SHA = '67bc6dabc643288291a9c266baace69c6b3ee7c779d1f21365b0ee74a40dc115'
PERIOD = '2009-11-01 至 2010-10-31'
METHOD = ('六普以户登记2009年11月1日至2010年10月31日的出生与死亡事件。'
          '三项比率按原表每千人口公布值保留；粗死亡率包括各年龄，受当地年龄结构影响。'
          '2010与2020地区按行政层级、名称及代码对应，同名同码仍可能经历过边界调整。'
          '原表空项留空，不对缺报地区计算替代率。')
SOURCES = [{'id': SOURCE_ID, 'year': 2010, 'title': '国务院人口普查办公室、国家统计局人口和就业统计司 · 中国2010年人口普查分县资料',
            'url': URL, 'note': '董磊等整理的固定版本。短表出生、死亡和自然增长率，单位为‰。'},
           {'id': 'census-vital-form-2010', 'year': 2010, 'title': '国家统计局 · 第六次全国人口普查表填写说明',
            'url': FORM_URL, 'note': '死亡人口调查表及户记录H4注明登记时间范围。'},
           {'id': 'under-five-appendix', 'year': 2016, 'title': 'Wang 等 · 中国 2,851 县五岁以下儿童死亡率研究，补充表 1',
            'url': UNDER5_PDF, 'note': '原文及论文附表可联网查阅；离线保存行政代码与页码索引。'}]


def extract(workbook):
    if hashlib.sha256(workbook.read_bytes()).hexdigest() != CHECKSUM:
        raise ValueError('Source workbook differs from the pinned edition')
    with zipfile.ZipFile(workbook) as archive:
        shared = [''.join(s.itertext()) for s in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
        xml = ET.fromstring(archive.read('xl/worksheets/sheet1.xml'))
    text = io.StringIO()
    cols = ['A', 'B', *FIELDS]
    writer = csv.DictWriter(text, delimiter='\t', fieldnames=cols, lineterminator='\n')
    writer.writeheader()
    for line in xml.findall('.//s:row', NS):
        row = {}
        for cell in line:
            column = re.sub(r'\d+', '', cell.get('r'))
            value = cell.find('s:v', NS)
            if column in cols and value is not None:
                row[column] = shared[int(value.text)].strip() if cell.get('t') == 's' else value.text
        if re.fullmatch(r'\d{6}', row.get('B', '')):
            writer.writerow(row)
    DATA.write_bytes(gzip.compress(text.getvalue().encode(), mtime=0))


def extract_under5_pages(pdf_path):
    if hashlib.sha256(pdf_path.read_bytes()).hexdigest() != UNDER5_SHA:
        raise ValueError('Unexpected Wang et al. supplementary PDF')
    with tempfile.TemporaryDirectory() as scratch:
        if shutil.which('pdftotext'):
            cmd = ['pdftotext', '-layout', '-enc', 'UTF-8', str(pdf_path), '-']
        else:
            script = Path(scratch) / 'read.swift'
            script.write_text(
                'import Foundation\nimport PDFKit\n'
                'let d=PDFDocument(url:URL(fileURLWithPath:CommandLine.arguments[1]))!\n'
                'for i in 0..<d.pageCount { print(d.page(at:i)!.string ?? "", terminator:"\\u{000C}") }\n'
            )
            cmd = ['swift', '-module-cache-path', str(Path(scratch)/'cache'), str(script), str(pdf_path)]
        pages = subprocess.check_output(cmd, text=True).split('\f')
    # PDF pages 13–100 contain Web Table 1. Check every code precedes the 17 annual estimates.
    # The persistent index contains only the code and physical page, never figures from the table.
    found = {}
    expr = re.compile(r'\b([1-6]\d{5})\s+(?:\d+(?:\.\d+)?\s+){16}\d+(?:\.\d+)?\s*$')
    for page_no in range(13, 101):
        codes = [m[1] for line in pages[page_no-1].splitlines() if (m := expr.search(line))]
        assert codes, page_no
        for code in codes:
            assert code not in found, code
            found[code] = page_no
    assert len(found) == 2851 and found['110101'] == 16 and found['350322'] == 20 and found['330681'] == 100
    data = '2012_code\tpdf_page\n' + ''.join(f'{code}\t{page}\n' for code, page in sorted(found.items()))
    UNDER5_PAGES.write_bytes(gzip.compress(data.encode(), mtime=0))


def build():
    current = current_districts()
    metrics = {}
    details = ('本期登记出生数相对当地人口的千分率。', '本期登记全龄死亡数相对当地人口的千分率，未作年龄标准化。',
               '本期出生与死亡之差相对当地人口的千分率；可因死亡数多于出生数而为负。')
    for (key, label), description in zip(FIELDS.values(), details):
        metrics[key] = dict(name=label, label=label, year=2010, period=PERIOD, unit='‰',
                            sourceId=SOURCE_ID, note=description, description=description)
    rows = []
    with gzip.open(DATA, 'rt', encoding='utf-8') as f:
        for d in csv.DictReader(f, delimiter='\t'):
            code = d['B']
            level = 'province' if code.endswith('0000') else 'prefecture' if code.endswith('00') else 'county'
            r = dict(id=code, name=d['A'], level=level, provinceId=code[:2]+'0000',
                     linked2020Id=code if (code, d['A'], level) in current else None)
            for col, (key, _) in FIELDS.items():
                r[key] = round(float(d[col]), 2) if d[col] else None
            birth, death, growth = [r[key] for key, _ in FIELDS.values()]
            if birth is not None and death is not None and growth is not None:
                assert birth >= 0 and death >= 0 and abs(birth-death-growth) <= .011, code
            rows.append(r)
    counts = Counter(r['level'] for r in rows)
    assert counts == dict(county=2857, prefecture=333, province=31)
    assert len(rows) == len({r['id'] for r in rows})
    assert next(r for r in rows if r['id']=='110101')['crudeDeath2010']==6.14
    coverage = {level: {key: sum(r['level']==level and r[key] is not None for r in rows)
                        for key in metrics} for level in counts}
    with gzip.open(UNDER5_PAGES, 'rt', encoding='utf-8') as f:
        by_code = {r['2012_code']: int(r['pdf_page']) for r in csv.DictReader(f, delimiter='\t')}
    assert len(by_code) == 2851 and min(by_code.values()) == 13 and max(by_code.values()) == 100
    under5_ref = dict(title='中国县级五岁以下儿童死亡率及其95%不确定区间', url=UNDER5_PDF,
                      article='https://doi.org/10.1016/S0140-6736(15)00554-1',
                      note='联网打开论文附表。按2012年行政代码定位，1996—2012年逐年模型估计，每千活产。'
                           '研究将2,851县归并为2,732个分析单元，同一分析单元中的县可共享估计。',
                      online=True, geoYear=2012, startYear=1996, endYear=2012, byCode=by_code)
    meta = dict(year=2010, period=PERIOD, sources=SOURCES, metrics=metrics, coverage=coverage,
                methodology=METHOD, under5Reference=under5_ref)
    keys = list(rows[0])
    compact = lambda v: json.dumps(v, ensure_ascii=False, separators=(',',':'), allow_nan=False)
    js = ('/* Data compilation license:\n' + (ROOT/'scripts/census.LICENSE').read_text().strip() + '\n*/\n'
          'window.CIV_COUNTY_HEALTH=(()=>{\nconst meta='+compact(meta)+';\nconst keys='+compact(keys)+';\n'
          'const rows='+compact([[r[k] for k in keys] for r in rows])+'.map(v=>Object.fromEntries(keys.map((k,i)=>[k,v[i]])));\n'
          'const byId=Object.fromEntries(rows.map(r=>[r.id,r]));\n'
          'const linked2020=Object.fromEntries(rows.filter(r=>r.linked2020Id).map(r=>[r.linked2020Id,r]));\n'
          'return {...meta, rows, byId, linked2020};\n})();\n')
    OUTPUT.write_text(js)
    print(json.dumps(coverage, ensure_ascii=False))


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-xlsx', type=Path, help='Re-extract the SHA-256-pinned original workbook')
    parser.add_argument('--under5-pdf', type=Path, help='Rebuild source-page index from the pinned appendix (pdftotext or macOS Swift/PDFKit)')
    args=parser.parse_args()
    if args.source_xlsx: extract(args.source_xlsx)
    if args.under5_pdf: extract_under5_pages(args.under5_pdf)
    build()
