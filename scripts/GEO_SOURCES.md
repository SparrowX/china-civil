# 地形数据与六边形网格

运行 `python3 scripts/build_geo.py` 会下载并校验 5 份输入，生成 `dist/data/geo.js`。已下载的数据可以通过 `--cache 路径` 重用。上游版本固定到 Git 提交，并校验每份文件的 SHA-256。浏览地图时使用打包的地形数据。

| 输入 | 版本与用途 |
| --- | --- |
| [阿里云 DataV.GeoAtlas](https://datav.aliyun.com/portal/school/atlas/area_selector) | [2026-10-13 归档](https://github.com/vicanso/charts-rs/blob/c2a7670c72e99d0c340708de4e16b4ac4d94ca7e/asset/geo/china/100000_full.json)。34 份省级区域几何。程序单独绘制海域标绘，避免将其算入陆地。 |
| [NOAA 高程网格，oce 的 topoWorld 数据说明](https://search.r-project.org/CRAN/refmans/oce/html/topoWorld.html) | [2019-05-18 数据快照](https://github.com/dankelley/oce/blob/0f964553a2dd90ca79d6d024df63f4dd9422eae8/data/topoWorld.rda)。全球 0.5° 网格，海拔单位为米。 |
| [Natural Earth 自然地理矢量图](https://www.naturalearthdata.com/downloads/50m-physical-vectors/) | [1:50,000,000 数据归档](https://github.com/nvkelso/natural-earth-vector/tree/ca96624a56bd078437bca8184e78163e5039ad19/geojson)。本图选取东亚及邻区的陆地面、湖泊面和河流中心线。 |

## 一格代表什么

网格使用球面 Albers 等积圆锥投影，中央经线为东经 105°，原点纬度为北纬 35°，两条标准纬线分别为北纬 25° 和 47°。六边形相邻中心间距为 25 个投影公里，面积约 541 平方公里。各格归属采用完整原始多边形与格中心判定。边界显示时再作简化。

程序在格中心的经纬度对高程做双线性插值。阴影取西北和东南两个邻近位置的高差。东部沿海网格的插值输入剔除负海深；缺少有效陆地样本时返回空值。西部内陆洼地保留负海拔。源数据精度和海岸简化会影响海岛、山峰、谷地和城市附近的数值。一个格中心的估算高程与城中心的实测海拔可能相差很大。

程序共生成 17,598 个格中心落在省级区域面内的地块；其中 22 个格的高程为空。34 份省级区域轮廓中有 33 份包含至少一个格中心，澳门只保留矢量轮廓。几何范围、海域标绘和统计数据覆盖分别由各自的数据源决定。
