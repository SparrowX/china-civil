# 六普分县出生与死亡

数据取自国务院人口普查办公室、国家统计局人口和就业统计司编《中国2010年人口普查分县资料》。董磊等整理的同版工作簿第一张表中，BN、BO、BP 分别为出生率、死亡率和自然增长率，单位均为每千人口。提取以六位代码及表中地名为索引，保留所有 2,857 个县级单位、333 个地级单位和 31 个省级单位的三项公布值。编表者在项目中提供 MIT 许可，副本见 `../census.LICENSE`。原表使用如下固定版本。

- [分县工作簿与固定版本](https://github.com/leiii/census/blob/0ba0f1efae092f4aa6569ef38e53b3bb4d2f0087/data/census/census_county_2010_v1.xlsx)
- [整理项目的许可](https://github.com/leiii/census/blob/0ba0f1efae092f4aa6569ef38e53b3bb4d2f0087/LICENSE)
- [国家统计局《第六次全国人口普查表填写说明》](https://www.stats.gov.cn/sj/pcsj/rkpc/6rp/html/fu09.htm)

户登记事件期从 2009 年 11 月 1 日至 2010 年 10 月 31 日。粗死亡率涵盖全年龄，受人口年龄构成影响。指标沿用分县原表公布的千分率与精度。年龄别死亡率、每千活产婴儿死亡率和预期寿命有各自的分母或生命表要求。

按层级、代码和名称三项精确核对，2,481 个历史县级单位可以链接到七普名册。相同名称和代码的单位也可能调整过边界。其他历史行仅在其自身区划下展示。

在 `chinaciv` 内运行 `python3 scripts/build_county_health.py`，使用随项目保存的五列摘录离线重建。指定 `--source-xlsx /path/to/census_county_2010_v1.xlsx` 可以从固定版工作簿重提摘录。程序检验工作簿 SHA-256、区划层级与数量、代码唯一性以及三列的加减关系。

工作簿 SHA-256 为 `fccd3f094d1c8b7e404c8453add123826c53bc44cb85c65f6406d8e61f3f5d0b`。

## 五岁以下儿童死亡率原表页码

Wang 等在《柳叶刀》补充表 1 公布了中国 2,851 个县级区划按 2012 年区划代码索引的 1996—2012 年逐年五岁以下儿童死亡率及 95% 不确定区间。分母为每千活产，估计使用妇幼卫生年报等资料，经漏报校正和时空模型平滑。作者将县域历史沿革统一到 2,732 个分析单元，因此部分区县共享研究估计。地图按原表六位代码生成到对应 PDF 物理页的链接，保留全部 2,851 个代码。附表使用当时的区划，行政代码在不同年份的指代和边界可能变化。

网页中保存的每条索引只有行政代码与 PDF 物理页码，联网打开出版社原件可读估计值和区间。出版社提供的原表位于 PDF 第 13—100 页。东城区（110101）在第 16 页，仙游县（350322）在第 20 页，诸暨市（330681）在第 100 页。文内页码与 PDF 阅读器的物理页码不同。

- [Wang 等原文与方法](https://doi.org/10.1016/S0140-6736(15)00554-1)
- [期刊补充表 PDF](https://ars.els-cdn.com/content/image/1-s2.0-S0140673615005541-mmc1.pdf)
- [IHME 数据使用条件](https://www.ihmeclientservices.org/noncommercial.html)

可用 `python3 scripts/build_county_health.py --under5-pdf /path/to/mmc1.pdf` 重建页码索引。脚本支持 Poppler 的 pdftotext，也支持 macOS 自带的 Swift 和 PDFKit。它按行检查六位代码后紧跟 17 个年度估计，核实全部代码唯一。固定 PDF 的 SHA-256 为 `67bc6dabc643288291a9c266baace69c6b3ee7c779d1f21365b0ee74a40dc115`。
