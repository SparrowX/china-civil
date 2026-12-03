"""Build the second-round Double First-Class university and discipline directory."""
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts"
INPUT = SCRIPT / "inputs"
SOURCES = [
    {"id":"moe-dfc-2022", "name":"教育部、财政部、国家发展改革委 · 第二轮双一流建设高校及建设学科名单",
     "url":"https://www.moe.gov.cn/srcsite/A22/s7065/202202/t20220211_598710.html",
     "note":"使用 2022 年附件一全部 147 所高校的原名、学科和排列顺序。建设学科表示该轮公布的范围。清华大学、北京大学在附件中列为自主确定。每校最多展示一个位置。"},
    {"id":"campus-wikidata", "name":"Wikidata · 学校地点 P625",
     "url":"https://www.wikidata.org/wiki/Property:P625", "note":"CC0；逐校条目链接保存在坐标来源。校园地点为一处代表坐标。"},
    {"id":"campus-wikipedia", "name":"维基百科及维基共享资源 · 校园代表坐标",
     "url":"https://zh.wikipedia.org/", "note":"各校记录链接至取值条目，多校区学校可有不同代表位置。"},
    {"id":"campus-osm", "name":"OpenStreetMap 贡献者 / Mapcarta · 校园范围代表点",
     "url":"https://www.openstreetmap.org/copyright", "note":"© OpenStreetMap contributors，ODbL 1.0；使用具名校园范围的公开代表点，详情链接可核实 OSM 编号。"},
    {"id":"campus-city", "name":"学校所在地及项目城市参考点",
     "url":"https://yz.chsi.com.cn/sch/", "note":"仅按学校所在地列出城市代表坐标，不计入校园所在格。各校原始链接随记录提供。"},
]
SPECIAL = {
    "国防科技大学": ("湖南省","长沙市"),
    "海军军医大学": ("上海市","上海市"),
    "空军军医大学": ("陕西省","西安市"),
}
PLACE_NOTE = {
    "四川农业大学":"成都温江校区代表点。",
    "广州医科大学":"越秀校区代表点。",
    "西南石油大学":"成都校区代表点。",
    "成都中医药大学":"十二桥校区代表点。",
    "中国矿业大学":"徐州校区代表点；中国矿业大学（北京）在名录另列。",
}
PROVINCE_CODES = dict(zip(
    "北京 天津 河北 山西 内蒙古 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆".split(),
    "11 12 13 14 15 21 22 23 31 32 33 34 35 36 37 41 42 43 44 45 46 50 51 52 53 54 61 62 63 64 65".split()))


def tsv(path):
    with path.open(encoding="utf-8", newline="") as src:
        return list(csv.DictReader(src, delimiter="\t"))


def source_for(url, precision):
    if precision == "city":
        return "campus-city"
    if "wikidata.org" in url:
        return "campus-wikidata"
    if "mapcarta.com" in url:
        return "campus-osm"
    return "campus-wikipedia"


def build():
    roster = tsv(INPUT / "campuses-roster-2022.tsv")
    locations = {r["校名"]:r for r in tsv(INPUT / "campuses-coordinates.tsv")}
    schools = {r["学校"]:r for r in tsv(SCRIPT / "university-roster-2024.tsv")}
    places_text = (ROOT / "dist" / "data" / "places.js").read_text(encoding="utf-8")
    places = json.loads(places_text.split("window.CIV_PLACES",1)[1].split("=",1)[1].strip().rstrip(";"))
    landmarks = {r["name"]:r for r in places["items"] if r["type"] == "university"}
    items = []
    for r in roster:
        name = r["校名"]
        current_name = "上海体育大学" if name == "上海体育学院" else name
        location = locations[name]
        if name in SPECIAL:
            province,city = SPECIAL[name]
            ident = "campus-dfc-2022-" + r["序号"]
        else:
            school = schools[current_name]
            ident = "campus-" + school["标识码"]
            province,city = school["省级目录"],school["所在地"]
        province_code = next(code for p,code in PROVINCE_CODES.items() if province.startswith(p))
        precision = location["精度"]
        if precision == "city":
            coordinate_note = f"仅提供{city}城市参考坐标。"
        else:
            coordinate_note = PLACE_NOTE.get(name, "公开学校地理条目中的校园代表位置，每所高校展示一处。")
        url = location["坐标来源"]
        row = {"id":ident, "name":name, "type":"campus", "category":"第二轮双一流建设高校",
               "year":2022, "provinceId":("12" if name == "河北工业大学" else province_code)+"0000",
               "location": "四川 · 成都温江校区" if name == "四川农业大学" else city,
               "lat":float(location["纬度"]), "lon":float(location["经度"]), "sourceId":"moe-dfc-2022",
               "coordinatePrecision":precision, "coordinateNote":coordinate_note}
        if name == "河北工业大学":
            row["note"] = "教育部高校名录在河北省目录下列出，所示校园位于天津市。"
        if current_name != name:
            row["currentName"] = current_name
            row["note"] = "2022 年公布时为上海体育学院，现名上海体育大学。"
        if name in landmarks:
            original = landmarks[name]
            row.update(id=original["id"], existingPlaceId=original["id"], lon=original["lon"],
                       lat=original["lat"], location=original["location"],
                       coordinateNote=original["location"]+"，与原高校地标共用一个位置。")
            url = original["coordinateUrl"]
        row.update(coordinateUrl=url, sources=[source_for(url,precision)])
        if r["建设学科"].startswith("（自主"):
            row.update(subjects=[], subjectNote="自主确定建设学科并自行公布")
        else:
            row["subjects"] = r["建设学科"].split("、")
        items.append(row)
    assert len(items) == len({r["name"] for r in items}) == len({r["id"] for r in items}) == 147
    assert set(locations) == {r["name"] for r in items}
    assert sum("existingPlaceId" in r for r in items) == 11
    assert sum(r["coordinatePrecision"] == "campus" for r in items) == 144
    assert sum(len(r["subjects"]) for r in items) == 433
    assert all(s == s.strip() and s for r in items for s in r["subjects"])
    assert all(73 < r["lon"] < 136 and 17 < r["lat"] < 54 for r in items)
    payload = {"items":items,"sources":SOURCES}
    dest = ROOT / "dist" / "data" / "campuses.js"
    dest.write_text("window.CIV_CAMPUSES="+json.dumps(payload, ensure_ascii=False, separators=(",",":"))+";\n", encoding="utf-8")
    print("147 universities, 144 campus reference positions, 3 city references, 11 shared landmarks")


if __name__ == "__main__":
    build()
