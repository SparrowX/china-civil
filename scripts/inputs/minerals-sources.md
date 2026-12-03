# 矿产历史记录

本层选取美国地质调查局 Mineral Resources Data System 中 `country=China` 且有公开坐标、主要或次要矿种的历史采矿、勘探与矿产发现记录。USGS 于 2011 年停止系统更新，原报告年代不一。当时的勘采状态单独保留，缺失状态置空。矿产报告按各自的 `dep_id` 计数，同一矿区可能有多份历史报告。中国的覆盖范围取决于 USGS 收录的原始文献。原表省名按当期英文拼法保存在提取表中。坐标有较大精度差异，记录点代表原报告位置。

原数据为美国联邦政府作品。可下载 [USGS MRDS 全球 CSV](https://mrdata.usgs.gov/mrds/mrds-csv.zip)，或查阅 [USGS 地图服务说明](https://energy.usgs.gov/arcgis/rest/services/Hosted/Mineral_Resource_Data_System/FeatureServer/0)。每条导出记录都带原报告链接。已固定的提取表取自 [MRDS 公有领域数据镜像](https://github.com/shanemiller500/2025-ShaneMiller.ninja/tree/8320374055ed5da5ec9c969f66964033cd4c949f/public/atlas/mines)，镜像按两度方格组织，将原表经纬度保留至小数点后四位，合并展示 `commod1` 和 `commod2`。

从中国地理范围内、国家字段为 China 的 1,053 份报告中，筛除加工厂、缺少主要或次要矿种的报告及矿名或矿种涉及煤、油气、铀、钍的报告，保留 619 份。个别矿床按历史文献有重复或不同地点报告，可用 USGS 编号分别追溯。原表按国家字段单列的其他地域没有并入。

```sh
python3 scripts/build_minerals.py
# 可选，使用 USGS 原始全球 CSV 重做筛选。
python3 scripts/build_minerals.py --mrds-csv /path/to/mrds.csv
```

脚本输出 `window.CIV_MINERALS.items`。每条含编号、矿名、坐标、勘采类别、原报告状态、矿种及一手来源链接。矿种名称由原字段翻译，原文保留在输入 CSV。英文记录名的大小写格式可能因镜像统一处理与原表略有不同。
