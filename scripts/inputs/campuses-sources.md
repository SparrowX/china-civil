# 第二轮双一流高校

`campuses-roster-2022.tsv` 按三部门 2022 年附件一逐校提取正式校名、顺序与建设学科。与教育部公布的 147 所核对一致。使用 2022 年口径；上海体育学院同时提供其 2024 年高校名录中的新名上海体育大学。北京大学和清华大学的学科按文件中“自主确定建设学科并自行公布”的说明单列。[教育部通知](https://www.moe.gov.cn/srcsite/A22/s7065/202202/t20220211_598710.html) · [正式附件一](https://www.moe.gov.cn/srcsite/A22/s7065/202202/W020220214318455516037.pdf) · [教育部公布的总数](https://www.moe.gov.cn/jyb_xwfb/xw_zt/moe_357/2024/2024_zt12/wd/gkwd_zlhz/202406/t20240603_1133731.html)

`campuses-coordinates.tsv` 为 144 所学校各保留一个校区或学校代表点，另有 3 个城市级参考点。Wikidata 的 P625 地点数据采用 CC0；部分学校的中文名与 Q 编号参考 [SunPath 高校地点索引](https://github.com/Usolllll/SunPath/blob/f25d39a08927a032e34bc37818cf3de8f0617e94/backend/app/data/university_locations.json)。同时参考学校维基条目的具名校园坐标，以及 [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright) 的校园面在 Mapcarta 公布的代表点（ODbL 1.0）。每条 `coordinateUrl` 保存具体取值条目，复核时可辨别同名学校、多个校区及坐标精度。

高校归属与学校标识码使用项目内 2024 年教育部高校名录。河北工业大学在该名录的河北省部分，所示校区在天津。四川农业大学采用成都温江校区，其名录登记地在雅安。第二轮名单中的 3 所军校只提供学校所在城市的代表点，坐标与本项目地级市底图一致。学校类型及学科可在名录查询。

在 `chinaciv` 目录运行 `python3 scripts/build_campuses.py`。脚本读取这两份 TSV、已有高校名录及 `dist/data/places.js`，生成 `dist/data/campuses.js` 并验证唯一编号、精度、范围、名单总数和旧地标关联。原地图已有的 11 校保留相同的 `id`、坐标及坐标出处，另加 `existingPlaceId`，统计和空间显示可以按同一学校编号归并。所有地点按每校一个代表位置显示。
