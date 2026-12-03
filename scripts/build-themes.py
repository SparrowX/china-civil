"""Build regional indicators and the university, museum and disaster indexes."""
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = {
    "grain2024": ("国家统计局 · 2024 年粮食产量公告（表 2）", "https://www.stats.gov.cn/zwfwck/sjfb/202412/t20241213_1957744.html", 2024),
    "science2024": ("国家统计局、科技部、财政部 · 2024 年科技经费投入公报（附表 2）", "https://www.stats.gov.cn/sj/zxfb/202509/t20250929_1961429.html", 2024),
    "water2024": ("水利部《中国水资源公报 2024》· 省级水资源表转录", "https://www.chinabaogao.com/data/202506/755358.html", 2024),
    "health2022": ("《重庆卫生健康统计年鉴 2024》表 12.8（引自《中国卫生健康统计年鉴 2023》）", "https://wsjkw.cq.gov.cn/zwgk_242/fdzdgknr/tjxx/sjzl/ndzl/202503/W020250327356379362444.pdf#page=380", 2022),
    "flood2024": ("公报编写组 ·《2024 年中国水旱灾害及其防御成效综述》（表 1、2）", "https://www.cfdm.cn/cn/article/pdf/preview/10.16867/j.issn.1673-9264.2025596.pdf", 2024),
    "income2024": ("《2025 重庆市沙坪坝区统计年鉴》· 2024 年全国各省市指标（十一）", "https://www.cqspb.gov.cn/bm/qtjj_64050/zwgk_64054/fdzdgknr_64056/tjzl/tjnj/202511/P020251223336739078689.pdf#page=239", 2024),
    "college2024": ("教育部 · 全国普通高等学校名单（2024 年 6 月 20 日）", "https://www.moe.gov.cn/jyb_xxgk/s5743/s5744/A03/202406/t20240621_1136990.html", 2024),
    "events2024": ("国家防灾减灾救灾委员会办公室、应急管理部 · 2024 年全国十大自然灾害", "https://www.mem.gov.cn/xw/yjglbgzdt/202502/t20250212_516042.shtml", 2024),
    "museum2019": ("国家文物局 · 2019 年度全国博物馆名录", "https://www.gov.cn/zhengce/zhengceku/2020-05/22/5513734/files/1b6a0d01bf584c20bf17d5801a3e3e6f.pdf", 2019),
    "minerals2022": ("自然资源部 · 2022 年全国矿产资源储量统计表（芒市自然资源局发布原表）", "https://www.dhms.gov.cn/gtj/Attach/2403/06XYLJKNFI24032714334505A7F8ED.pdf", 2022),
    "energyOutput2024": ("国家统计局 ·《中国统计年鉴 2025》表 9-19 分地区主要能源产品产量", "https://www.stats.gov.cn/sj/ndsj/2025/html/C09-19.jpg", 2024),
    "saltOutput2024": ("国家统计局 ·《中国统计年鉴 2025》表 13-13 分地区主要工业产品产量", "https://www.stats.gov.cn/sj/ndsj/2025/html/C13-13.jpg", 2024),
    "ironOutput2024": ("矿权资源网 · 2024 年 12 月中国分省市铁矿石原矿（全年累计列）", "https://www.kq81.com/AspCode/KyxtShow.asp?ArticleId=523635", 2024),
    "migration2020": ("国家统计局 ·《中国人口普查年鉴 2020》短表 7-3 现住地与户口登记地", "https://www.stats.gov.cn/sj/pcsj/rkpc/7rp/zk/html/A0703.jpg", 2020),
    "residence2020": ("国家统计局 ·《中国人口普查年鉴 2020》长表 7-7 现住地和五年前常住地", "https://www.stats.gov.cn/sj/pcsj/rkpc/7rp/zk/html/B0707.jpg", 2020),
}
METRICS = {
    "grainArea": ("粮食播种面积", "千公顷", "农业", "grain2024", "年度粮食作物播种面积，复种计入各季播种。"),
    "grainOutput": ("粮食总产量", "万吨", "农业", "grain2024", "夏粮、早稻和秋粮全年合计。"),
    "grainYield": ("粮食单产", "公斤/公顷", "农业", "grain2024", "每公顷播种面积的粮食产量。"),
    "researchSpend": ("研发经费", "亿元", "科技", "science2024", "基础研究、应用研究和试验发展实际支出。"),
    "researchIntensity": ("研发投入强度", "%", "科技", "science2024", "研发经费占当年地区生产总值的比重，采用发布时的 GDP 口径。"),
    "precipitation": ("年降水量", "毫米", "水文", "water2024", "水资源公报发布的省域平均年降水深。"),
    "waterResources": ("水资源总量", "亿立方米", "水文", "water2024", "当地降水形成的地表与地下水资源，扣除二者重复部分。"),
    "healthBeds": ("医疗卫生机构实有床位", "张", "医疗", "health2022", "2022 年医疗卫生机构实有床位合计。"),
    "bedsPer1000": ("每千人床位", "张/千人", "医疗", "health2022", "每千人口拥有的医疗卫生机构实有床位。"),
    "doctorsPer1000": ("每千人医师", "人/千人", "医疗", "health2022", "每千人口拥有的执业医师及执业助理医师。"),
    "nursesPer1000": ("每千人护士", "人/千人", "医疗", "health2022", "每千人口拥有的注册护士。"),
    "floodAffected": ("洪涝受灾人次", "万人次", "防灾", "flood2024", "2024 年洪涝累计受灾人次。未列省份保留为空。"),
    "floodLoss": ("洪涝直接损失", "亿元", "防灾", "flood2024", "2024 年已报洪涝直接经济损失，属于历史发生值。"),
    "droughtAffected": ("干旱受灾人次", "万人次", "防灾", "flood2024", "2024 年公报表 2 所列 16 省的干旱受灾人次；其余省份留空。"),
    "droughtLoss": ("干旱直接损失", "亿元", "防灾", "flood2024", "2024 年已报干旱直接经济损失。表 2 只列 16 省。"),
    "residentIncome": ("居民人均可支配收入", "元/人", "民生", "income2024", "2024 年全体居民人均可支配收入，包含城镇和农村居民。"),
    "universities": ("普通高等学校", "所", "教育", "college2024", "教育部 2024 年 6 月 20 日名单中本省普通高校数，按名单分省汇总。"),
    "bachelorSchools": ("本科院校", "所", "教育", "college2024", "教育部名单中办学层次为本科的普通高校数。"),
    "vocationalSchools": ("专科院校", "所", "教育", "college2024", "教育部名单中办学层次为专科的普通高校数。"),
    "museums": ("备案博物馆", "家", "文化", "museum2019", "按 2019 年国家文物局名录逐馆计数。新疆含生产建设兵团，馆名与等级均为当年记录。"),
    "freeMuseums": ("免费开放博物馆", "家", "文化", "museum2019", "2019 年名录明确标记免费开放的馆数。"),
    "museumVisitors": ("博物馆接待观众", "万人次", "文化", "museum2019", "2019 年各馆已报参观人次合计，同一人可多次参观。"),
    "museumExhibitions": ("博物馆陈列展览", "个", "文化", "museum2019", "2019 年各馆已报陈列展览数合计。"),
    "museumActivities": ("博物馆教育活动", "次", "文化", "museum2019", "2019 年各馆已报教育活动次数合计。"),
    "museumCollections": ("博物馆藏品", "件/套", "文化", "museum2019", "2019 年各馆已报藏品件数、套数合计。"),
    "coalOutput": ("原煤年产量", "亿吨", "矿产", "energyOutput2024", "2024 年原煤生产量，采用年鉴表 9-19 全年数据。空白按原表保留。"),
    "gasOutput": ("天然气年产量", "亿立方米", "矿产", "energyOutput2024", "2024 年天然气生产量，采用年鉴表 9-19 全年数据。"),
    "saltOutput": ("原盐年产量", "万吨", "矿产", "saltOutput2024", "2024 年规模以上工业企业的原盐产量。"),
    "ironOutput": ("铁矿石原矿年产量", "万吨", "矿产", "ironOutput2024", "2024 年规模以上工业铁矿石原矿生产量，采用 12 月表的本年累计列。"),
    "outsideHukouResidents": ("外省户籍在本省居住人数", "人", "人口流动", "migration2020", "2020 年 11 月 1 日普查时点，现住本省、户籍在另一省级地区的人数。"),
    "awayHukouResidents": ("本省户籍在外省居住人数", "人", "人口流动", "migration2020", "2020 年 11 月 1 日普查时点，户籍在本省、现住另一省级地区的人数。"),
    "fiveYearInSample": ("五年前居外省、现居本省", "样本人数", "人口流动", "residence2020", "2020 年长表抽取约 10% 的户，统计五年前常住另一内地省份、普查时现居本省的样本人数。省份抽样比可有差异。"),
    "fiveYearOutSample": ("五年前居本省、现居外省", "样本人数", "人口流动", "residence2020", "在 2020 年普查长表样本中，五年前常住本省、普查时已在另一内地省份居住的人数。数据按原始样本计数。"),
}

def read_rows(file):
    with (HERE / file).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream, delimiter="\t"))

def read_museums(codes, provinces):
    museums = defaultdict(list)
    totals = defaultdict(Counter)
    numeric = {"collection": "藏品", "precious": "珍贵文物", "exhibits": "展览",
               "activities": "教育活动", "visits": "参观万人次"}
    indicators = {"museumCollections": "collection", "museumExhibitions": "exhibits",
                  "museumActivities": "activities", "museumVisitors": "visits"}
    for index, row in enumerate(read_rows("museum-roster-2019.tsv"), start=1):
        assert int(row["序号"]) == index
        province = codes["新疆" if row["省级目录"] == "新疆兵团" else row["省级目录"]]
        museum = {"id": index, "name": row["名称"], "type": row["性质"], "grade": row["等级"],
                  "free": {"是": True, "否": False, "": None}[row["免费"]]}
        for key, column in numeric.items():
            value = row[column]
            museum[key] = (float(value) if key == "visits" else int(value)) if value else None
        museums[province].append(museum)
        for region in (province, "000000"):
            totals[region]["museums"] += 1
            totals[region]["freeMuseums"] += museum["free"] is True
            for indicator, key in indicators.items():
                if museum[key] is not None:
                    totals[region][indicator] += museum[key]
    national = totals["000000"]
    assert national["museums"] == 5535 and national["freeMuseums"] == 4929
    assert round(national["museumVisitors"] / 10000, 2) == 12.27
    assert round(national["museumExhibitions"] / 10000, 2) == 2.86
    assert round(national["museumActivities"] / 10000, 2) == 33.46
    for region, values in totals.items():
        values["museumVisitors"] = round(values["museumVisitors"], 2)
        provinces[region].update(values)
    for items in museums.values():
        items.sort(key=lambda museum: museum["visits"] if museum["visits"] is not None else -1, reverse=True)
    return museums

def add_mineral_reserves(codes, provinces, metrics):
    rows = read_rows("mineral-reserves-2022.tsv")
    assert len(rows) == 20
    for row in rows:
        key, name = row.pop("key"), row.pop("矿种")
        unit, page = row.pop("原表计量单位"), row.pop("PDF页")
        assert len(row) == 32 and "全国" in row and key not in metrics
        for region, value in row.items():
            if value:
                provinces[codes[region]][key] = float(value)
        coverage = sum(bool(value) for region, value in row.items() if region != "全国")
        petroleum = key in ("oilReserve", "gasReserve")
        if petroleum:
            basis = "油气剩余探明技术可采储量。全国值采用原表全国行。"
        else:
            basis = "证实储量与可信储量之和。"
            subtotal = sum(float(value) for region, value in row.items() if region != "全国" and value)
            assert abs(subtotal - float(row["全国"])) <= 0.1, key
        metrics[key] = {"name": name + "储量", "unit": unit, "topic": "矿产", "sourceId": "minerals2022",
                        "year": 2022, "description": f"2022 年末保有量。{basis}详见原表 PDF 第 {page} 页，"
                        f"{coverage} 个省级地区列有数值。空白保留为缺测，0 为原表列示数值。"}

def read_migration(codes, provinces):
    migration = {region: {"inbound": [], "outbound": []} for region in provinces if region != "000000"}
    routes = set()
    for row in read_rows("interprovincial-migration-2020.tsv"):
        origin, destination = codes[row["来源省"]], codes[row["现住地"]]
        values = {key: int(row[col]) for key, col in (("total", "户籍异省人数"), ("male", "户籍异省男"),
                                                       ("female", "户籍异省女"), ("fiveYearSample", "五年前常住来源省样本人数"))}
        assert values["total"] == values["male"] + values["female"]
        assert origin != destination and (origin, destination) not in routes
        routes.add((origin, destination))
        migration[origin]["outbound"].append({"provinceId": destination, **values})
        migration[destination]["inbound"].append({"provinceId": origin, **values})
    assert len(routes) == 31 * 30
    for region, directions in migration.items():
        for direction, metric, sample_metric in (("inbound", "outsideHukouResidents", "fiveYearInSample"),
                                                 ("outbound", "awayHukouResidents", "fiveYearOutSample")):
            entries = directions[direction]
            assert len(entries) == 30
            entries.sort(key=lambda entry: entry["total"], reverse=True)
            provinces[region][metric] = sum(entry["total"] for entry in entries)
            provinces[region][sample_metric] = sum(entry["fiveYearSample"] for entry in entries)
    for key, total in (("outsideHukouResidents", 124837153), ("awayHukouResidents", 124837153),
                       ("fiveYearInSample", 5083191), ("fiveYearOutSample", 5083191)):
        provinces["000000"][key] = sum(row[key] for code, row in provinces.items() if code != "000000")
        assert provinces["000000"][key] == total
    return migration

def build():
    administrative = json.loads((HERE / "statistical-observations.json").read_text())["provinces"]
    codes = {r["name"]: r["id"] for r in administrative}
    provinces = {}
    for row in read_rows("theme-observations.tsv"):
        region = codes[row.pop("地区")]
        assert region not in provinces
        provinces[region] = {key: float(value) for key, value in row.items() if value != ""}
    assert len(provinces) == 32
    output_rows = read_rows("mineral-output-2024.tsv")
    assert {codes[row["地区"]] for row in output_rows} == set(provinces)
    for row in output_rows:
        provinces[codes[row.pop("地区")]].update({key: float(value) for key, value in row.items() if value})
    colleges = defaultdict(lambda: {"bachelor": 0, "vocational": 0, "items": []})
    school_counts = Counter()
    identifiers = set()
    for row in read_rows("university-roster-2024.tsv"):
        name, code, city, level = (row[k] for k in ["学校", "标识码", "所在地", "层次"])
        assert len(code) == 10 and code.isdigit() and code not in identifiers
        identifiers.add(code)
        province = next(k for k in codes if row["省级目录"].startswith(k))
        key, schools = {"本科": ("bachelor", "bachelorSchools"), "专科": ("vocational", "vocationalSchools")}[level]
        for region in ("000000", codes[province]):
            school_counts[region, "universities"] += 1
            school_counts[region, schools] += 1
        colleges[city][key] += 1
        colleges[city]["items"].append({"id": code, "name": name, "level": level, "provinceId": codes[province]})
        # Two cities host schools listed in a different province's education directory.
        colleges[city]["provinceId"] = {"天津市": codes["天津"], "咸阳市": codes["陕西"]}.get(city, codes[province])
    assert len(identifiers) == 2868 and school_counts["000000", "bachelorSchools"] == 1308
    for region, values in provinces.items():
        for key in ("universities", "bachelorSchools", "vocationalSchools"):
            values[key] = school_counts[region, key]
        assert values["universities"] == values["bachelorSchools"] + values["vocationalSchools"]
        assert abs(values["grainYield"] * values["grainArea"] / 10000 - values["grainOutput"]) < 1
    museums = read_museums(codes, provinces)
    migration = read_migration(codes, provinces)
    national = provinces["000000"]
    coverage = {"coalOutput": 23, "gasOutput": 28, "saltOutput": 21, "ironOutput": 27,
                "floodAffected": 30, "floodLoss": 30, "droughtAffected": 16, "droughtLoss": 16}
    for key in METRICS:
        assert sum(key in p for code, p in provinces.items() if code != "000000") == coverage.get(key, 31), key
    for key, tolerance in {"grainOutput": 0.8, "researchSpend": 1.6, "floodLoss": 0.3, "droughtAffected": 1,
                           "coalOutput": 0.02, "gasOutput": 0.01, "saltOutput": 0.01, "ironOutput": 0.01}.items():
        assert abs(sum(row.get(key, 0) for code, row in provinces.items() if code != "000000") - national[key]) < tolerance, key
    metrics = {key: {"name": n, "unit": u, "topic": t, "sourceId": s, "year": SOURCE[s][2], "description": d}
               for key, (n, u, t, s, d) in METRICS.items()}
    add_mineral_reserves(codes, provinces, metrics)
    provinces.pop("000000")
    sources = [{"id": k, "title": v[0], "url": v[1], "year": v[2]} for k, v in SOURCE.items()]
    events = read_rows("disaster-events-2024.tsv")
    for event in events:
        event["regions"] = [codes[name] for name in event["regions"].split("、")]
        event["loss"] = float(event["loss"])
        event["sourceId"] = "events2024"
    assert len(events) == 10
    return {"metrics": metrics, "provinces": provinces, "national": national,
            "sources": sources, "colleges": colleges, "museums": museums, "events": events, "migration": migration}

if __name__ == "__main__":
    data = build()
    output = HERE.parent / "dist" / "data" / "themes.js"
    output.write_text("window.CIV_THEMES=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"{len(data['metrics'])} metrics, {len(data['provinces'])} provinces, "
          f"{len(data['colleges'])} college localities, {data['national']['museums']} museums.")
