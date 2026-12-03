"""Build the atlas point layer with Python 3, without network access.

Run: python3 scripts/build_places.py
The frozen heritage inputs contain facts from each WHC property's Maps and
listing pages. Entries are dated at first inscription. Map component names
and links are retained so a serial site's representative point can be audited.
"""
import csv
import json
from pathlib import Path

BASE = Path(__file__).resolve().parent
WORLD_HERITAGE = "https://whc.unesco.org/en/list/"
C9 = "https://www.um.edu.mo/news-and-press-releases/press-release/detail/57344/"
WIKI = "https://en.wikipedia.org/wiki/"
MIXED = {437, 547, 779, 911}
NATURAL = {1638, 1388, 1335, 1559, 638, 1509, 637, 1606, 1292, 1540, 1213, 1248, 1083, 640, 1414}

sources = [
    dict(id="whc", name="联合国教科文组织世界遗产中心",
         url="https://whc.unesco.org/en/statesparties/cn/",
         note="截至 2026 年 11 月 27 日，中国名录的 61 项遗产全部收录。年份为首次列入年份；每项按官方地理数据选取一个代表点，系列遗产的其他组成部分可从条目地图查看。"),
    dict(id="c9", name="九校联盟创始成员名录（澳门大学）", url=C9,
         note="学院收录 2009 年共同发起九校联盟的九所高校，另选武汉大学和华中科技大学供探索武汉。每校仅绘一处校园代表点。"),
    dict(id="whu", name="武汉大学校史", url="https://www.whu.edu.cn/xxgk/bnxs.htm",
         note="武汉大学前身自强学堂的创办时间与校园沿革。"),
    dict(id="hust", name="华中科技大学校史", url="https://www.hust.edu.cn/xxgk/lsyg.htm",
         note="华中科技大学现名三校合并组建时间及前身沿革。"),
    dict(id="energy", name="国家能源局", url="https://www.nea.gov.cn/2012-11/05/c_131951482.htm",
         note="选取三峡、白鹤滩两座水电站。装机容量以国家能源局工程公告为准；各条目列出相应链接。"),
    dict(id="astro", name="《天文学报》与中国科学院", url="https://www.pmo.cas.cn/xscbw/twxb/xbll/2003_2018/2016_56/2016_57_6/201612/P020161205704772070494.pdf",
         note="FAST 的口径、用途和工程竣工时间。"),
    dict(id="port", name="上海市人民政府", url="https://www.shanghai.gov.cn/nw9822/20200906/0001-9822_185604.html",
         note="洋山深水港区的一期工程及开港时间。"),
    dict(id="bridge", name="国家发展和改革委员会", url="https://www.ndrc.gov.cn/fggz/zcssfz/dffz/201811/t20181128_1148002_ext.html",
         note="港珠澳大桥通车年份及连接的城市。"),
    dict(id="rail", name="国家统计局 · 交通运输发展回顾", url="https://www.stats.gov.cn/zt_18555/ztfx/shfzhgxlbg/202303/t20230301_1920353.html",
         note="青藏铁路全线通车年份及唐古拉站海拔。"),
    dict(id="airport", name="中国民用航空局", url="https://www.caac.gov.cn/ZTZL/RDZT/DCMH70N/DSJ/201910/t20191030_199187.html",
         note="北京大兴国际机场的投运时间与区位。"),
    dict(id="coords", name="校园与民用工程代表点", url="https://www.wikidata.org/wiki/Property:P625",
         note="校园及工程的坐标来自对应的公开地名条目，在每笔记录的 coordinateUrl 中给出。坐标仅用于地图定位。"),
]
source_by_id = {s["id"]: s for s in sources}


def build_heritage():
    points = json.loads((BASE / "heritage_points.json").read_text(encoding="utf-8"))["rows"]
    with (BASE / "heritage_labels.tsv").open(encoding="utf-8") as handle:
        labels = {row[0]: row[1:] for row in csv.reader(handle, delimiter="\t")}
    if set(labels) != {r[0] for r in points}:
        raise ValueError("Heritage snapshot and labels differ.")
    items = []
    for ident, year, lon, lat, component in points:
        name, icon, location, description = labels[ident]
        number = int(ident)
        category = "文化与自然双重遗产" if number in MIXED else "自然遗产" if number in NATURAL else "文化遗产"
        link = WORLD_HERITAGE + ident + "/"
        items.append(dict(id="whc-" + ident, name=name, type="wonder", icon=icon, location=location,
                          category=category, description=description, lon=lon, lat=lat, year=year,
                          yearLabel="首次列入", sourceId="whc", source="联合国教科文组织世界遗产中心",
                          url=link, coordinateUrl=link + "maps/", component=component))
    return items


def build_universities():
    # Name, representative campus, WGS84 lon/lat, coordinate reference and brief.
    c9 = [
        ("pku", "北京大学", "北京 · 燕园", 116.30139, 39.99000, WIKI+"Peking_University", "燕园位于北京海淀，未名湖与博雅塔是这片校园的地标。"),
        ("thu", "清华大学", "北京 · 海淀", 116.32, 40.00, WIKI+"Tsinghua_University", "清华园与近代学堂建筑位于北京海淀，从这里可以探索首都的高校分布。"),
        ("fdu", "复旦大学", "上海 · 邯郸校区", 121.49917, 31.29889, "https://commons.wikimedia.org/wiki/Institution:Fudan_University", "邯郸校区位于上海杨浦，连接五角场周边的大学与街区。"),
        ("sjtu", "上海交通大学", "上海 · 徐汇校区", 121.42972, 31.20083, WIKI+"Shanghai_Jiao_Tong_University", "徐家汇的老校园可追溯到 1896 年创办的南洋公学。"),
        ("nju", "南京大学", "江苏 · 南京鼓楼校区", 118.775, 32.05611, WIKI+"Nanjing_University", "地图标出南京老城的鼓楼校区，学校在仙林等地也设有校区。"),
        ("zju", "浙江大学", "浙江 · 杭州玉泉校区", 120.12083, 30.26361, WIKI+"Zhejiang_University", "玉泉校区靠近西湖，地图以这一处校园作为浙江大学的代表点。"),
        ("ustc", "中国科学技术大学", "安徽 · 合肥", 117.25889, 31.84167, "https://www.wikidata.org/wiki/Q1074103", "中国科学院创办的大学，其合肥校园是这座城市的科研地标。"),
        ("xjtu", "西安交通大学", "陕西 · 西安兴庆校区", 108.97917, 34.24722, WIKI+"Xi%27an_Jiaotong_University", "兴庆校区位于西安城东，记录了交通大学西迁、在西北开办高等教育的历史。"),
        ("hit", "哈尔滨工业大学", "黑龙江 · 哈尔滨", 126.63056, 45.74694, "https://www.wikidata.org/wiki/Q632558", "这里标出哈尔滨本部，展示东北地区较早形成的高等工科教育中心。"),
    ]
    items = []
    for ident, name, location, lon, lat, coord_url, description in c9:
        items.append(dict(id="uni-"+ident, name=name, type="university", icon="university",
                          category="九校联盟", location=location, lon=lon, lat=lat,
                          description=description, year=2009, yearLabel="共同发起九校联盟",
                          source="澳门大学 · 创始成员名录", sourceId="c9", url=C9, coordinateUrl=coord_url))
    for ident, name, location, lon, lat, year, label, desc, page in [
        ("whu", "武汉大学", "湖北 · 武汉珞珈山", 114.36111, 30.54083, 1893, "前身创办",
         "武汉大学的校史始于自强学堂，1932 年师生迁入面向东湖的珞珈山校舍。", "Wuhan_University"),
        ("hust", "华中科技大学", "湖北 · 武汉主校区", 114.41000, 30.51000, 2000, "三校合并组建",
         "华中理工大学、同济医科大学和武汉城市建设学院合并，使工程、医学与城市建设教育汇入一校。", "Huazhong_University_of_Science_and_Technology")
    ]:
        s = source_by_id[ident]
        items.append(dict(id="uni-"+ident, name=name, type="university", icon="university",
                          category="武汉高校", location=location, lon=lon, lat=lat,
                          description=desc, year=year, yearLabel=label, sourceId=ident,
                          source=s["name"], url=s["url"], coordinateUrl=WIKI+page))
    return items


def build_engineering():
    records = [
        ("three-gorges", "三峡水电站", "dam", "水电工程", "湖北 · 宜昌", 111.00706, 30.82575,
         2012, "水电机组全部投产", "总装机容量 2,250 万千瓦。长江在湖北宜昌穿出三峡，水能在此转化为电能。", "energy", None,
         "https://www.environmentandsociety.org/regions/china/hubei/yichangshi/three-gorges-dam"),
        ("baihetan", "白鹤滩水电站", "dam", "水电工程", "四川宁南 · 云南巧家", 102.90242, 27.22372,
         2022, "水电机组全部投产", "金沙江在川滇交界处切出深谷。这里的 16 台水电机组合计装机 1,600 万千瓦。", "energy",
         "https://www.nea.gov.cn/2022-12/30/c_1310687320.htm", "https://mapcarta.com/W911699276"),
        ("fast", "中国天眼 FAST", "telescope", "射电天文", "贵州 · 平塘", 106.8567, 25.6531,
         2016, "工程竣工", "500 米口径的反射面嵌在喀斯特洼地里，接收来自深空的微弱无线电信号。", "astro", None,
         WIKI+"Five-hundred-meter_Aperture_Spherical_Telescope"),
        ("yangshan", "洋山深水港", "port", "集装箱港区", "浙江嵊泗 · 上海港洋山港区", 122.067, 30.617,
         2005, "一期港区开港", "上海港的深水集装箱码头建在浙江嵊泗海域，远洋航线从这些岛屿间进出。", "port", None,
         WIKI+"Yangshan_Port"),
        ("hzmb", "港珠澳大桥", "bridge", "跨海交通", "香港 · 珠海 · 澳门", 113.90835, 22.29372,
         2018, "大桥开通", "桥梁、海底隧道与人工岛跨越珠江口，连通香港、珠海和澳门。", "bridge", None,
         "https://mapcarta.com/37441066"),
        ("tanggula", "唐古拉站", "station", "高原铁路", "青藏铁路 · 唐古拉山", 91.64933, 33.00518,
         2006, "青藏铁路全线通车", "唐古拉站海拔 5,068 米，位于青藏铁路穿越高原腹地的路段。", "rail", None,
         "https://mapcarta.com/N7296275995"),
        ("daxing", "北京大兴国际机场", "airport", "民航机场", "北京大兴 · 河北廊坊", 116.41056, 39.50917,
         2019, "机场投运", "这座民用航空枢纽设在北京南部与廊坊相邻的平原，服务京津冀地区。", "airport", None,
         WIKI+"Beijing_Daxing_International_Airport"),
    ]
    items = []
    for ident, name, icon, category, location, lon, lat, year, label, desc, source_id, url, coordinate_url in records:
        s = source_by_id[source_id]
        items.append(dict(id="eng-"+ident, name=name, type="infrastructure", icon=icon,
                          category=category, location=location, lon=lon, lat=lat, year=year,
                          yearLabel=label, description=desc, sourceId=source_id, source=s["name"],
                          url=url or s["url"], coordinateUrl=coordinate_url))
    return items


if __name__ == "__main__":
    items = build_heritage() + build_universities() + build_engineering()
    assert len({r["id"] for r in items}) == len(items) == 79
    assert all(72 < r["lon"] < 136 and 17 < r["lat"] < 54 for r in items)
    assert all(r["sourceId"] in source_by_id for r in items)
    payload = {"items": items, "sources": sources, "asOf": "2026-11-27"}
    dest = BASE.parent / "dist" / "data" / "places.js"
    dest.write_text("// Generated by scripts/build_places.py\nwindow.CIV_PLACES = " +
                    json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")
