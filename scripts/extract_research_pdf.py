"""Extract tables 55–57 and 61 from the Ministry of Education 2017 science yearbook.

Requires PyMuPDF. The original PDF has unruled data rows and often joins digits
from adjacent columns in a text span. Use the table rules and glyph positions
to recover the original number cells, including thin spaces within thousands.
"""
import argparse
from bisect import bisect_right
import csv
from pathlib import Path

import pymupdf


def page_rows(page, columns):
    table = page.find_tables().tables[0]
    cuts = sorted({round(x, 2) for cell in table.cells for x in (cell[0], cell[2])})
    assert len(cuts) == columns + 1
    left, _, _, bottom = table.bbox
    top = next(c[1] for c in table.cells if abs(c[0] - left) < .5 and abs(c[3] - bottom) < 1)
    chars = []
    for block in page.get_text('rawdict')['blocks']:
        for line in block.get('lines', []):
            for span in line['spans']:
                for char in span['chars']:
                    y = char['origin'][1]
                    if char['c'].strip() and top + 1 < y < bottom + .5:
                        x = (char['bbox'][0] + char['bbox'][2]) / 2
                        chars.append((x, y, char['c']))
    baselines = []
    for x, y, ch in sorted(chars, key=lambda item: item[1]):
        if cuts[1] < x < cuts[2] and ch.isdigit() and (not baselines or y - baselines[-1] > 3):
            baselines.append(y)
    rows = [[''] * columns for _ in baselines]
    for x, y, ch in sorted(chars, key=lambda item: (round(item[1]), item[0])):
        col = bisect_right(cuts, x) - 1
        if 0 <= col < columns and (col == 0 or ch.isdigit()):
            i = min(range(len(baselines)), key=lambda j: abs(y - baselines[j]))
            if abs(y - baselines[i]) < 13:
                rows[i][col] += ch
    assert all(r[0] and all(v.isdigit() for v in r[1:]) for r in rows), page.number
    return [[page.number + 1, *r] for r in rows]


def write_table(path, header, rows):
    with path.open('w', encoding='utf-8', newline='') as f:
        writer = csv.writer(f, delimiter='\t', lineterminator='\n')
        writer.writerow(header.split())
        writer.writerows(rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path)
    args = parser.parse_args()
    out = Path(__file__).parent / 'inputs'
    with pymupdf.open(args.pdf) as pdf:
        schools = [row for i in range(101, 220, 2) for row in page_rows(pdf[i], 14)]
        projects = [row for i in (235, 237) for row in page_rows(pdf[i], 11)]
    # Source table 53 provides the control totals for all 13 school columns.
    control = [1027400, 990142, 385857, 391226, 383973, 278716, 312865,
               153701459, 148373078, 98016334, 38543397, 11813347, 125127407]
    assert [sum(int(r[k]) for r in schools) for k in range(2, 15)] == control
    total = projects.pop(0)
    assert total[1] == '合计'
    # Two published personnel totals differ by one person-year after school-level rounding.
    for k in (2, 4, 5, 6, 7, 9, 10, 11):
        assert sum(int(r[k]) for r in projects) == int(total[k])
    write_table(out/'moe-science-2016.tsv',
                'pdfPage name staff engineers senior rdFte rdScientists rdSenior rdFull fundingTotal fundingAnnual government enterprise other scienceSpend', schools)
    write_table(out/'moe-research-projects-2016.tsv',
                'pdfPage name rdProjects rdProjectFte rdGrad rdGrant rdExpense basicProjects basicFte basicGrad basicGrant basicExpense', projects)
