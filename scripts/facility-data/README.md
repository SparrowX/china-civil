# 民用设施数据

在项目根目录运行 `python3 scripts/build_facilities.py`。只读取本目录的四个 CSV，以 UTF-8 写入 `dist/data/facilities.js`。校验包含唯一编号、全部航线端点、地理范围和下列总量。

| 输入 | 覆盖及单位 | 资料 |
| --- | --- | --- |
| power-plants.csv | WRI 原表 `country=CHN` 全部 4,235 条。装机以 MW 计，保留主燃料、英文原名、原编号、数据提供方及已知投运年。装机合计 1,415,067.38 MW，仅代表目录收录对象。 | [WRI Global Power Plant Database v1.3.0](https://datasets.wri.org/datasets/global-power-plant-database)；[CSV](https://github.com/wri/global-power-plant-database/blob/master/output_database/global_power_plant_database.csv)，Git blob `338ee0c1d5956c857a563dbca8212967cd174772` |
| airport-traffic.csv | 民航局 2024 年 263 个机场生产记录，按官方资料依次录入旅客吞吐量（人次）、货邮（吨）、起降（架次）。逐行旅客合计 1,459,517,710，起降合计 12,400,484，与全国总量一致。逐行货邮因小数舍入与全国总量差 0.13 吨。三沙永兴保留原数值，地点缺项。 | [民航局公报及排名表](https://www.caac.gov.cn/XXGK/XXGK/TJSJ/202503/t20250314_226932.html)，[原表 PDF 对读](https://a.tydcdn.com/2025/04/949388b503c413e31c49fb15579294c926b2ef40.pdf) |
| port-traffic.csv | 交通运输部 2024 全年表全部具名港口及直辖市单列分项，沿海 24 条、内河 41 条。货物和外贸货物以万吨计，集装箱以万 TEU 计。在港分组代表点查看该港全统计范围；省合计及全国合计单独列在原表中。 | [交通运输部原表，第 1、2 页](https://xxgk.mot.gov.cn/jigou/zhghs/202503/P020250326508512684765.pdf) |
| air-routes-2014.csv | 2014 年 6 月历史民航航线。两个端点均须在 2024 机场清单中有 IATA 代码，零经停、非代码共享。将两个方向合并，保留各对机场的运营航司代码。合计 1,357 对。代码随同名机场迁建时可能沿用，路线端点使用本地图的参考位置。 | [OpenFlights 资料说明](https://openflights.org/data)，[routes.dat](https://github.com/jpatokal/openflights/blob/master/data/routes.dat)，Git blob `26032bb63c61252961c31bcbd9dd64578f131d2f` |

机场名称与 IATA 使用 [TMC Dataset](https://github.com/Timeon1/TMC_Dataset) 对读，位置优先关联 [OurAirports](https://ourairports.com/data/)（公有领域，`oa:` 编号，airports.csv blob `f7904792bb07241512f68e473e35f3fbd39d0791`），其次使用 [airportsdata](https://github.com/mborsetti/airportsdata)（`airportsdata:`，blob `4e1d0ef92bc1e61fae4e60639bf902e48c7895e0`）。宁蒗和池州用 TMC 航站楼代表坐标。港口位置使用 [UNECE UN/LOCODE](https://unece.org/trade/cefact/unlocode-code-list-country-and-territory) 的港区或城市参考点，营口、柳州、徐州用 [GeoNames](https://www.geonames.org/)，佳木斯及宜宾用 [UNGEGN](https://ungegn.un.org/dashboard/)。每行 `coordinateId` 保存位置来源和标识。港口空格表示无该项数据或为零；省略号表示数量低于报告精度。此处均留空。

可从上述全球原文件重新生成相应 CSV，并重建前端文件：

```sh
python3 scripts/build_facilities.py --wri-csv /path/to/global_power_plant_database.csv --routes-dat /path/to/routes.dat
```

WRI（Global Energy Observatory、Google、KTH、WRI 及其他贡献者）原数据采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，这里筛选中国记录、选择字段并翻译主燃料。2021 表示名录版本，各条容量的测量时期可能不同。OpenFlights 和 Airline Route Mapper 航线数据库及本项目的机场对摘录依 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 和 [Database Contents License](https://opendatacommons.org/licenses/dbcl/1-0/) 提供。仓库中的航线 CSV 为机器可读提取表。GeoNames 地点依 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。

TMC Dataset © 2024 YanWei；airportsdata © 2020– Mike Borsetti，内含 © 2014 mwgg 数据。两者使用 MIT 许可。

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
