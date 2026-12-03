"""Build provincial aggregates from two printed tables and Purdue OSAC's Province layer."""
import csv
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE_DIR = "https://www.china-zentrum.de/fileadmin/PDF-Dateien/E-Journal_RCTC/"
REGISTER_SOURCE = "registered-temples-2016"
ATLAS_SOURCE = "economic-census-religious-sites-2004"
OSAC_SOURCE = "osac-province-2019"
OSAC_BASE = "https://services1.arcgis.com/mLNdQKiKsj5Z5YMN/arcgis/rest/services/Province/FeatureServer/0"
SOURCES = [
    dict(id=OSAC_SOURCE, year=2019, title="普渡大学 OSAC · 省级图层五类场所统计（2019 版）",
         url=OSAC_BASE + "/query?where=1%3D1&outFields=Prov_CH,Buddhism,Daoism,Islam,Protestant,Catholicis&returnGeometry=false&f=pjson",
         note="该省级图层最近编辑于 2019 年 1 月。五类场所原列在 31 省共计 72,655 条，低于项目说明中 2004 年经普原始数据的 72,887 条。"),
    dict(id="osac-overview", year=2019, title="普渡大学 · Online Spiritual Atlas of China（OSAC）数据说明",
         url="https://globaleast.org/osage/index.html", note="省级汇总取自普渡大学公开图层 Province。OSAC 数据集 DOI 10.4231/7NWA-KH10。"),
    dict(id=REGISTER_SOURCE, year=2016, title="国家宗教事务局登记名录 · Wenzel-Teuber 2016 表 1（第 27 页）",
         url=SOURCE_DIR + "RCTC_2016-2.20-43_Wenzel-Teuber_2015_Statistical_Update_on_Religions_and_Churches_in_the_Peoples_Republic_of_China.pdf#page=8",
         note="2016 年 3 月 17 日查询登记名录的省级汇总。全国合计与新华社 2015 年 12 月报道核对。"),
    dict(id="registered-temples-total", year=2015, title="新华社 · 国家宗教局公布 31 个省区市佛道教场所总数",
         url="https://www.xinhuanet.com/politics/2015-12/18/c_1117511289.htm",
         note="新华社援引国家宗教局，确认了 33,652 处佛教场所和 8,269 处道教场所。"),
    dict(id=ATLAS_SOURCE, year=2004, title="《中国宗教地图集》省级图 · Wenzel-Teuber 2019 表 2（第 27 页）",
         url=SOURCE_DIR + "RCTC_2019-3_Wenzel-Teuber.pdf#page=6",
         note="杨凤岗团队清理了 2004 年经济普查中的登记场所记录，北京、天津、海南另有补录。Wenzel-Teuber 从 2018 年出版的地图集各省图整理构成比。")
]
COUNTS = {
    "registeredBuddhistDaoist": ("佛道教登记场所合计", 41921),
    "registeredBuddhist": ("佛教登记场所", 33652),
    "registeredDaoist": ("道教登记场所", 8269),
    "registeredHanBuddhist": ("汉传佛教登记场所", 28087),
    "registeredTibetanBuddhist": ("藏传佛教登记场所", 3860),
    "registeredTheravadaBuddhist": ("南传佛教登记场所", 1705),
    "registeredQuanzhen": ("全真派登记场所", 3945),
    "registeredZhengyi": ("正一派登记场所", 4324),
}
SHARES = {
    "siteShareBuddhist2004": "佛教",
    "siteShareDaoist2004": "道教",
    "siteShareMuslim2004": "伊斯兰教",
    "siteShareProtestant2004": "基督教新教",
    "siteShareCatholic2004": "天主教",
}
OSAC = {
    "Buddhism": ("osacBuddhist", "佛教", 16588),
    "Daoism": ("osacDaoist", "道教", 4907),
    "Islam": ("osacMuslim", "伊斯兰教", 34305),
    "Protestant": ("osacProtestant", "基督教新教", 14447),
    "Catholicis": ("osacCatholic", "天主教", 2408),
}
COUNT_NOTE = "国家宗教事务局截至 2016 年 3 月 17 日公开登记的佛道教场所，单位为处。登记政策和覆盖率因地区而异。这组记录无法估计信徒人数或人口比例。"
SHARE_NOTE = "分母为纸本地图集收录的本省五类登记场所。底表取自 2004 年经济普查，北京、天津和海南经研究团队补录。纸本构成与在线省级图层计数的纳入范围有差异。低收入及未登记场所可能漏收，场所比例不能推算居民信仰。"
OSAC_NOTE = "普渡大学 OSAC 在线图集省级图层在 2019 年 1 月更新，底表以 2004 年经济普查为主。31 省五类计 72,655 处，仅包括图层收录的场所，登记覆盖因地而异。纸本地图集所用补录范围与此处有别。数量不能用于估算信徒人数。"


def main():
    metrics = {"osacTotal": dict(name="在线图集收录场所（五类合计）", unit="处", year=2019,
                                  sourceId=OSAC_SOURCE, topic="宗教场所", nationalLabel="31 省图层合计", description=OSAC_NOTE)}
    for key, tradition, _ in OSAC.values():
        metrics[key] = dict(name="在线图集收录" + tradition + "场所", unit="处", year=2019,
                            sourceId=OSAC_SOURCE, topic="宗教场所", nationalLabel="31 省图层合计", description=OSAC_NOTE)
    metrics.update({
        key: dict(name=name, unit="处", year=2016, sourceId=REGISTER_SOURCE,
                  topic="宗教场所", description=COUNT_NOTE)
        for key, (name, _) in COUNTS.items()
    })
    for key, tradition in SHARES.items():
        metrics[key] = dict(name="纸本图集" + tradition + "场所占比", unit="%", year=2004,
                            sourceId=ATLAS_SOURCE, topic="宗教场所", description=SHARE_NOTE)
    provinces = {}
    with (HERE / "belief-venues.tsv").open(encoding="utf-8") as table:
        for raw in csv.DictReader(table, delimiter="\t"):
            code = raw.pop("provinceId")
            assert len(code) == 6 and code not in provinces
            row = {key: int(raw[key]) for key in COUNTS}
            row.update({key: float(raw[key]) if raw[key] else None for key in SHARES})
            assert sum(row[key] for key in ("registeredHanBuddhist", "registeredTibetanBuddhist", "registeredTheravadaBuddhist")) == row["registeredBuddhist"]
            assert row["registeredQuanzhen"] + row["registeredZhengyi"] == row["registeredDaoist"]
            assert row["registeredBuddhist"] + row["registeredDaoist"] == row["registeredBuddhistDaoist"]
            assert abs(sum(row[key] for key in SHARES if row[key] is not None) - 100) < 0.26
            provinces[code] = row
    assert len(provinces) == 31
    national = {key: total for key, (_, total) in COUNTS.items()}
    with (HERE / "belief-osac-provinces.tsv").open(encoding="utf-8") as table:
        visited = set()
        for raw in csv.DictReader(table, delimiter="\t"):
            code = raw["provinceId"]
            assert code not in visited and code in provinces
            counts = {key: int(raw[col]) for col, (key, _, _) in OSAC.items()}
            provinces[code].update(counts, osacTotal=sum(counts.values()))
            visited.add(code)
        assert visited == set(provinces)
    national.update({key: total for key, _, total in OSAC.values()}, osacTotal=72655)
    for key, value in national.items():
        assert sum(row[key] for row in provinces.values()) == value
    payload = dict(provinces=provinces, metrics=metrics, sources=SOURCES, national=national)
    target = HERE.parent / "dist" / "data" / "belief.js"
    with target.open("w", encoding="utf-8") as out:
        out.write("window.CIV_BELIEF=")
        json.dump(payload, out, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        out.write(";\n")


if __name__ == "__main__":
    main()
