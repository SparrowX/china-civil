# 六边形地表、气候与地震数据

运行 `python3 scripts/build_surface.py` 生成 `dist/data/surface.js`（需要 NumPy 和 Pillow）。输出行与 `dist/data/geo.js` 的六边形顺序一致。原始响应可用 `--cache /path/to/cache` 重用，浏览时完全离线。

| 数据 | 原始口径与格点处理 |
| --- | --- |
| [NASA MODIS MCD12Q1 v6.1](https://doi.org/10.5067/MODIS/MCD12Q1.061)，2024 | 全球 500 米 IGBP 分类。用 GIBS 获取 0.005° 分类栅格，按[官方色表](https://gibs.earthdata.nasa.gov/colormaps/v1.3/output/MODIS_IGBP_Land_Cover_Type.html)解出类别。以 1 公里间距在等面积六边形内取 541 个样点，比例取有效样点数作分母。整格含边界外的地表或海水；水体为有效类别。|
| [特拉华大学 UDel v5.01 / NOAA PSL](https://psl.noaa.gov/data/gridded/data.UDel_AirT_Precip.html)，1981–2010 | 0.5° 陆地气候格。利用全部 12 个逐月常值，按月份天数加权计算年平均气温（°C），把月降水量累加并从 cm 换算为 mm。按格内有效陆地样点汇总。相邻六边形可能继承同一原始气候格；落在海域且没有有效陆地源格时记为缺测。仓库内 CSV 保留查询区域内的年度汇总值。|
| [USGS ComCat](https://earthquake.usgs.gov/data/comcat/)，2000–2024 | 只取 UTC 时间窗内、类别为 earthquake、目录首选震级 M≥4.5 的事件。逐个震中按 Albers 投影定位到规则六边形，排除图外格。输出次数及最大震级；无事件的格显示 0 次，最大震级为空。布台和编目会影响计数，不能把震中次数解释为震灾损失或未来风险。|

IGBP 严格森林合并五类森林；开闭灌丛合并为灌丛；两类稀树草地合并。草地、湿地、纯耕地、建设用地、耕地与自然植被镶嵌、常年冰雪、裸地及水体分别保留。面积占比是基于栅格分类及系统抽样的估计值。输出附带已解码栅格、气候快照及 USGS 回应的 SHA-256，便于识别数据修订。
