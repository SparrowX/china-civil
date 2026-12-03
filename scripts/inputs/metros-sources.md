# 2015 年模型功能都市区和 2020 年长表就业估算

**范围与定义。** 欧盟联合研究中心与 OECD 以 2015 年城市核心为起点，利用到核心的出行时间、核心面积、当地人口及国家人均 GDP 推算腹地。GHS-FUA R2019A 的通勤范围是模型输出，腹地人口是居住人数。GHS 核心和腹地可跨行政区。图鉴有中国大陆代码 CHN 的全部 1,539 条、HKG 3 条、MAC 2 条及 TWN 11 条，保留原始分组。模型有 21 条仅含城市核心。圈内人口、核心人口和腹地人口分别四舍五入到人，显示中可能相差 1 人。[JRC 数据和方法](https://human-settlement.emergency.copernicus.eu/ghs_fua.php) · [DOI 10.2905/347F0337-F2DA-4592-87B3-E25975EC2C95](https://doi.org/10.2905/347F0337-F2DA-4592-87B3-E25975EC2C95)

**输入与坐标。** `metros-ghsl-2015.json.gz` 从原版全球 GeoPackage 按上述四种代码选取属性和完整几何。由原始 1 公里投影栅格矢量化的边界转换为 WGS84，并保留洞和多部件。定位点取最大部件内的点。按未变换边界逐条验证面积，合计 392,596 平方公里；按未取整原数逐条验证核心与腹地人数之和。源 ZIP 的 SHA-256 是 `d54de59b82b8c4d64a710f90ccd554975a3be92233f14115ac154094c3549979`，内含 GeoPackage 的 SHA-256 是 `9934364827132232df67e8984768fb30865a846f5a786db999d49fc37fb7698d`。© European Union, 2019，作者为 M. Schiavina、A. Moreno-Monroy、L. Maffenini 和 P. Veneri。[JRC 原始下载](https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/GHS_FUA_UCDB2015_GLOBE_R2019A/V1-0/GHS_FUA_UCDB2015_GLOBE_R2019A_54009_1K_V1_0.zip) · [同字节 ZIP 镜像](https://github.com/asrenninger/amenity-complexity/tree/main/data)

**查找名称。** 原始名称保存在 `en`，其中部分源名即为中文。中文索引另收录两类匹配：已有中英文常用地名，以及同省七普行政区名称的拼音与源名相符、代表点相距不超过 65 公里的地名。后者按最近同名地点确定；无法确认的保留原名。在 `metros-labels.tsv` 中保存每条索引及匹配方式。另附距圈内代表点 80 公里内最近的同省七普县级地点 `nearbyId` 和 `nearbyName` 作为搜索参考。它只描述邻近地点，不能据此判断完整圈界的行政归属。原表会把多个不同都市区记录命名为广州等同一个核心城市名，需按 `eFUA_ID` 区分。

**就业估算。** 从已固定 SHA-256 的全部 25 幅 2020 年 GHS-POP R2023A 一公里栅格开始，依原像元中心汇总到项目的阿尔伯斯等积五公里方格。保留国界和都市区界之外的跨界原始格，在中国七普县级面板范围内计算完整分母。每格人口取整后，以该格中心与七普真实县界、2015 年 GHS-FUA 界执行点面叠加。格中心在多个县或多个圈内时，不将重叠格重复分配。就业采用七普长表受访者的常住地分布，反映估算的样本结构。原表、居民网格和边界时期分别为 2020、2020 和 2015 年。[县级普查资料及面板](https://github.com/leiii/census/tree/0ba0f1efae092f4aa6569ef38e53b3bb4d2f0087/data/census) · [GHS-POP 数据](https://human-settlement.emergency.copernicus.eu/ghs_pop2023.php)

对每个可识别的县（或县组），使用 `该县落入本圈的有效格网人口 / 该县内全部有效格网人口` 分配该县各行业和职业的七普长表抽样人数。对于组合县界，要求全部成员唯一匹配且常住人口合计与面板相差小于 1%；无法核对的部分不计入。一个统计编号出现在多份独立边界时也不重复使用。县内非负类别已报项合计等于该县长表公布总数时，余下空白类别的份额可确定为零。检查每一县或县组的权重和不超过 1。对每个有支持的圈计算完整 20 个行业和 7 个职业，并验证两套合计相同。

长表样本的区位商等于本圈该类的估算样本占比除以全国七普同表占比，全国分母为 65,631,786 名长表就业样本。覆盖率为本圈全部 2020 年有效格网人口中能分配到可核对县组的比例。它是空间支持覆盖率，没有校正县内产业或职业的实际分布，也不代表模型精确度。无格中心、无可用县级长表或位于港澳台的圈保留空值。5 公里中心落点法会遗漏面积较小或边界狭长的都市区；估计和真实调查分列保存。结果从未取整估计计算，展示精度为千分之一样本。

**复现。** 在 `chinaciv` 目录运行前两条命令可用随附的源摘录和权重重建。后两条命令分别检验并更新官方边界选集、从原始县界和人口栅格重算空间权重。空间重算另需 Python 3.10+、NumPy 2、Shapely 2.1、PyProj 3.7 和 Rasterio 1.4；离线重建就业取数另需 Node。权重文件按每个县组保留完整分母和各圈人口分子，可直接审计。

```sh
python3 scripts/build_metros.py
python3 scripts/build_metro_jobs.py
python3 scripts/build_metros.py --source-zip /path/to/GHS_FUA_UCDB2015_GLOBE_R2019A_54009_1K_V1_0.zip
python3 scripts/build_metro_jobs.py --refresh-cache /path/to/pinned-ghsl-tiles-and-county-panel
```
