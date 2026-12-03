# 六边格和城市方格的经济、建筑与作物数据

| 数据 | 年份与口径 | 地图处理 |
| --- | --- | --- |
| IFPRI，MapSPAM v2r2 | 2020 年；5 角分；全部生产方式。产量为吨，收获面积为公顷，单产为公斤/公顷 | 依据原像元在等积投影内与六边格相交的面积按比例累计作物产量。取原始单产栅格，以相交部分的收获面积为权重求均值。|
| Ye, Yang，全球 500 米年度 GDP 栅格 | 2023 年，2015 年不变美元。研究者依据夜光、耕地、LandScan 人口和世界银行 GDP 建模 | 将原始像元 GDP 按像元中心计入 25 公里六边格和 5 公里方格，各自求和并换算为亿美元。|
| 欧洲委员会联合研究中心，GHS-BUILT-S R2023A | 2020 年，原生 30 角秒 GeoTIFF。以非住宅用途为主的建筑占地，单位平方米 | 将原像元按中心划入 25 公里六边格和 5 公里方格，加总并换算为平方公里。|

作物资料包含稻谷、小麦、玉米、大豆、马铃薯、油菜籽、籽棉、带壳花生及甘蔗。稻麦玉米合计仅在本格三种作物均有原始记录时生成。单产只采用原像元中面积大于零且单产有效的记录，直接使用公布的每公顷产量可以避免小面积四舍五入放大误差。农业像元边缘用等积投影后四个角围成的多边形近似。

这些图层展示研究者建模和遥感分类的结果。GDP 使用独立的多源模型，地图保留原模型的空间差异和价格基期。作物层可用于比较同一省内农业区的作物构成。城市建筑层描述以非住宅为主的建筑占地，办公、商业或工业等活动的实际岗位数量仍由就业统计提供。

边界格包含完整六边形，可能跨越国界或海岸。5 公里方格只收录原像元中心落在地图六边形范围内的部分，与现有城市人口网格同投影、同原点、同格距。无有效原始值的格子留空。源值为零时保留零。图内汇总的覆盖面可能与行政统计出版物有差异。

## 来源和署名

- IFPRI，*Global Spatially-Disaggregated Crop Production Statistics Data for 2020 Version 2.0 Release 2*。获取 CGIAR 的 GeoTIFF 版，产量、面积、单产及派生图层依 CC BY-SA 4.0 使用。[原数据](https://doi.org/10.7910/DVN/SWPENT) · [CGIAR 数据字典与访问说明](https://cgiar-climate-data-hub.github.io/catalog/spam2020/) · [许可](https://creativecommons.org/licenses/by-sa/4.0/)
- Ye, Yang，*Global 500 m Annual GDP Gridded Dataset (1992–2024)*，Zenodo 记录 23201003 的 2023 年图幅，CC BY 4.0。[数据和建模说明](https://doi.org/10.5281/zenodo.23201003) · [许可](https://creativecommons.org/licenses/by/4.0/)
- Pesaresi, M. 和 Politis, P.，*GHS-BUILT-S R2023A*，欧洲委员会联合研究中心。© 欧洲联盟，CC BY 4.0。[数据集](https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA) · [产品说明](https://human-settlement.emergency.copernicus.eu/ghs_buS2023.php) · [许可](https://creativecommons.org/licenses/by/4.0/)

## 复现

在项目根目录运行：

```sh
python3 scripts/build_spatial_output.py --cache /path/to/raster-cache
```

需要 Python 3.11 或更新版本，以及 numpy、rasterio、pyproj、shapely 2。脚本内记录五个完整源文件的下载 URL 及校验值，读取地图现有的六边形与城市网格几何。构建时核对原生栅格形状、地理范围、交叠面积、原像元总量，以及 5 公里与 25 公里两种汇总的总量。浏览器读取两个生成文件即可离线使用。
