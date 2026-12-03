(() => {
  "use strict";

  const viewNames = { province: "省级地区", city: "城市公报", economy: "城市经济", countyLedger: "县域经济", countyEconomy: "县级市经济 · 2018", prefecture: "地级普查", county: "区县普查",metro:"模型都市区",observedMetro:"通勤都市区",commute:"城市通勤",research:"高校科研",parkVisits:"公园客流",grid:"地块",place: "地标", facility: "民用设施" };
  const placeTypes = { wonder: "世界遗产", university: "大学", infrastructure: "基础设施" };
  const metrics = {
    pop: { name: "常住人口", unit: "万人", read: row => numeric(row.pop) },
    gdp: { name: "地区生产总值", short: "GDP", unit: "亿元", read: row => numeric(row.gdp) },
    perCapita: {
      name: "GDP / 年末人口", short: "GDP / 年末人口", unit: "万元/人",
      read(row) {
        const gdp = numeric(row.gdp), pop = numeric(row.pop);
        if (pop === null || pop <= 0 || gdp === null) return null;
        if (row.gdpYear && row.popYear && String(row.gdpYear) !== String(row.popYear)) return null;
        return gdp / pop;
      }
    },
    officialPerCapita: { name: "人均 GDP（公报）", unit: "元/人", read: row => numeric(row.gdpPerCapita) },
    urbanization: { name: "城镇化率", unit: "%", read: row => numeric(row.urbanization) },
    primaryShare: { name: "第一产业占比", unit: "%", read: row => numeric(row.shares?.[0]) },
    secondaryShare: { name: "第二产业占比", unit: "%", read: row => numeric(row.shares?.[1]) },
    tertiaryShare: { name: "第三产业占比", unit: "%", read: row => numeric(row.shares?.[2]) },
    primaryValue: { name: "第一产业增加值", unit: "亿元", read: row => numeric(row.sectorValues?.[0]) },
    secondaryValue: { name: "第二产业增加值", unit: "亿元", read: row => numeric(row.sectorValues?.[1]) },
    tertiaryValue: { name: "第三产业增加值", unit: "亿元", read: row => numeric(row.sectorValues?.[2]) },
    disposableIncome: { name: "人均可支配收入", unit: "元", read: row => numeric(row.disposableIncome) }
  };
  const icons = {
    search: '<circle cx="10" cy="10" r="6"/><path d="m14.5 14.5 5 5"/>',
    locate: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
    scatter: '<path d="M4 3v17h17"/><circle cx="8" cy="13.5" r="1.2"/><circle cx="12" cy="9" r="1.2"/><circle cx="16" cy="11" r="1.2"/><circle cx="19" cy="5" r="1.2"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.1M3 12h.1M3 18h.1" stroke-width="3"/>',
    external: '<path d="M13 4h7v7m0-7L10 14M10 5H4v15h15v-6"/>',
    down: '<path d="m7 10 5 5 5-5"/>'
  };
  const svgNS = "http://www.w3.org/2000/svg";
  const activeViews = new WeakMap();
  const formatNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
  const censusFields = {
    pop: ["2020 年常住人口","万人"], pop2010: ["2010 年常住人口","万人"], growth: ["十年人口增幅","%"],
    children: ["0—14 岁人口占比","%"], workingAge: ["15—59 岁人口占比","%"],
    senior: ["60 岁及以上人口占比","%"], senior65: ["65 岁及以上人口占比","%"],
    householdSize: ["平均家庭户规模","人/户"], sexRatio: ["性别比（女性为 100）",""], urbanization: ["城镇化率","%"],
    college: ["大专及以上人口占比","%"], migration:["户籍登记地在省外的人口占比","%"]
  };
  const facilityFields = {
    capacityMW: ["装机容量","MW"], passengers: ["旅客吞吐量","人次"], cargoTonnes: ["货邮吞吐量","吨"],
    movements: ["起降架次","架次"], commissioned:["投运年份","年"], foreignWanTonnes:["港口外贸货物吞吐量","万吨"], cargoWanTonnes: ["货物吞吐量","万吨"], containersWanTEU: ["集装箱吞吐量","万 TEU"],areaKm2:["公园面积","平方公里"]
  };
  const facilityTypes = { power: "电厂", airport: "民用机场", port: "港口", mine:"矿产地",park:"国家公园",campus:"高校" };
  let gridTable;
  function gridRows() {
    if(gridTable)return gridTable;
    const geo=window.CIV_GEO, atlas=window.CivAtlas;
    if(!geo?.cells || !atlas?.lenses)return [];
    gridTable=geo.cells.map(([x,y,provinceId],i)=>{
      const [lon,lat]=geo.unproject(x,y);
      const county=atlas.cellCounty?.[i], prefecture=atlas.cellPref?.[i];
      const placename=county?.name || prefecture?.name || atlas.row("province",provinceId)?.name || "";
      return {id:String(i),provinceId,prefectureId:prefecture?.id,location:placename,lon,lat,
        name:placename+" "+lon.toFixed(2)+"°E "+lat.toFixed(2)+"°N"};
    });
    return gridTable;
  }
  function parkBatch(row) {
    const scope=row.comparisonGroup || row.comparableGroup || row.scope || "";
    return [row.year,scope].filter(Boolean).join(" · ") || "原表未注明口径";
  }
  function commuteYears(){
    const data=window.CIV_COMMUTING;
    return (data?.years || (data?.year?[data.year]:[])).map(String).sort((a,b)=>b-a);
  }
  function commuteRows(year){
    const data=window.CIV_COMMUTING, metrics=Object.keys(data?.metrics || {});
    return recordSet("commute").map(row=>{
      const values=row.history?.[year] || (Number(year)===Number(row.year)?row:{});
      const snapshot={...row,year:Number(year),sources:[],sourceId:data.yearSources?.[year] || row.sourceId};
      for(const key of metrics)snapshot[key]=values[key]??null;
      return snapshot;
    });
  }

  function recordSet(type) {
    const atlas = window.CivAtlas;
    if(type==="grid")return gridRows();
    if (atlas?.rows) return atlas.rows(type) || [];
    return ({ province: window.CIV_STATS?.provinces, city: window.CIV_STATS?.cities,
      place: window.CIV_PLACES?.items, county: window.CIV_CENSUS?.counties,
      prefecture: window.CIV_CENSUS?.prefectures,countyLedger:window.CIV_COUNTY_ECONOMICS?.rows,
      metro:window.CIV_METROS?.rows,commute:window.CIV_COMMUTING?.rows,research:window.CIV_RANKINGS?.research,parkVisits:window.CIV_RANKINGS?.parks })[type] || [];
  }
  function fieldMetrics(fields) {
    return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, {
      ...(Array.isArray(value) ? {name: value[0], unit: value[1]} : {...value, name: value.name || value.label}), read: row => numeric(row[key])
    }]));
  }
  function countyLedgerMetrics(crossCensus=false) {
    const ledger=window.CIV_COUNTY_ECONOMICS;
    if(!ledger)return {};
    const fields={};
    for(const [key,metric] of Object.entries(ledger.metrics)) {
      const name=metric.name || metric.label;
      const description=key==="registeredPopulation" ? "2022 年末户籍人口，原表以整数万人发布。七普人口列为 2020 年常住人口，两者统计对象和年份不同。" : "2022 年县域年鉴公布值，缺报保留空值。跨表对照按可对应的县级行政区匹配。";
      if(crossCensus){
        fields["countyEcon_"+key]={...metric,name:ledger.year+" 年"+name,year:ledger.year,group:"县域经济",sourceId:"county-ledger-2022",description,
          read:row=>numeric(window.CivAtlas?.countyEconomicFor?.(row)?.[key])};
      }else{
        fields[key]={...metric,name,year:ledger.year,sourceId:"county-ledger-2022",description,read:row=>numeric(row[key])};
      }
    }
    return fields;
  }
  function gridDefinitions() {
    const atlas=window.CivAtlas;
    const output=window.CIV_SPATIAL_OUTPUT?.layers || [];
    const published=new Map(output.map(m=>[m.key,m]));
    const sourceGroups={
      "ghsl-pop":["population"],"census-panel":["censusPopulation"],
      "surface-land":["built","forest","crop","grass","water"],"surface-climate":["temp","rain"],
      "surface-earthquakes":["quakeMax","quakeCount"],"caac-2024":["airportPax","airportDistanceKm"],
      "mot-ports-2024":["portCargo","portDistanceKm"],"wri-gppd":["plantMW"],"ne-roads":["roadKm"],"ne-railroads":["railKm"]
    };
    const sourceIds=new Map(Object.entries(sourceGroups).flatMap(([id,keys])=>keys.map(key=>[key,id])));
    const locationSources={airportDistanceKm:["ourairports","airportsdata"],portDistanceKm:["unlocode","port-gazetteers"]};
    const fields={};
    for(const key of new Set([...published.keys(),"airportDistanceKm","portDistanceKm",...sourceIds.keys()])){
      const m=published.get(key) || {}, lens=atlas?.lenses[key];
      if(!lens?.field && !m.values)continue;
      fields[key]={name:m.name || lens.name,unit:m.unit || lens.unit,year:m.year,description:m.note || lens.note,
        sourceId:m.sourceId || sourceIds.get(key),sources:locationSources[key] || [],read:row=>numeric((m.values || lens.field)[Number(row.id)])};
    }
    return fields;
  }
  const livelihoodFieldCache = new WeakMap();
  function housing2010Fields(level) {
    const data=window.CIV_HOUSING_STOCK;
    if(!data)return {};
    const fields={};
    for(const [key,m] of Object.entries(data.metrics)){
      fields["housing2010_"+key]={...m,name:"2010 年"+(m.name || m.label),group:"六普住房",year:2010,
        description:[m.note,"按同层级、同代码、同名称连接后续地区。历史行政边界仍可能调整。"].filter(Boolean).join(" "),
        sourceId:m.sourceId || "census-housing-2010",read:row=>numeric(window.CivAtlas.historicalRow(data,level,row.id)?.[key])};
    }
    return fields;
  }
  function countyHealthFields(level) {
    const data=window.CIV_COUNTY_HEALTH;
    if(!data)return {};
    return Object.fromEntries(Object.entries(data.metrics).map(([key,m])=>["health_"+key,{
      ...m,name:m.year+" 年"+m.name,group:"出生与死亡",sources:data.sources,
      description:m.note+" 与七普地区按同层级、同代码、同名称匹配。",
      read:row=>numeric(window.CivAtlas.historicalRow(data,level,row.id)?.[key])
    }]));
  }
  function metroJobFields(observed=false) {
    const data=observed?window.CIV_CENSUS:window.CIV_METRO_JOBS;
    if(!data)return {};
    const record=observed?r=>r:r=>data.byId[r.id];
    const note=observed?"按已匹配的成员县加总 2020 年七普就业长表样本。行业与职业分别使用本组获覆盖县的就业样本总数作分母，区位商以全国同口径份额为基准。":"基于 2020 年七普长表，以县内 GHS-POP 常住人口格网分配至都会区。行业与职业分别使用覆盖范围内的长表就业样本总量为分母。区位商以全国同类长表就业占比为基准。";
    const fields={}, common={year:2020,sourceId:observed?"census-panel":data.source?.id || data.sources?.[0]?.id,description:note,group:observed?"成员县长表就业":"普查就业估计"};
    for(const [kind,names] of [["industry",data.industryNames],["occupation",data.occupationNames]]){
      (names || []).forEach((name,i)=>{
        const count=r=>numeric(record(r)?.[kind+"Jobs"]?.[i]);
        const share=r=>{const n=count(r),d=numeric(record(r)?.[kind+"Total"]);return n!==null && d>0 ? 100*n/d : null;};
        fields[kind+"Count"+i]={...common,name:name+(observed?"样本人数":"样本人数估计"),unit:"人",read:count};
        fields[kind+"Share"+i]={...common,name:name+"就业样本占比",unit:"%",read:share};
        fields[kind+"LQ"+i]={...common,name:name+"就业区位商",unit:"倍",read(r){
          if(!observed)return numeric(record(r)?.[kind+"LQ"]?.[i]);
          const pct=share(r),nat=data.national[kind+"Jobs"]?.[i],total=data.national[kind+"Total"];
          return pct!==null && nat>0 && total>0 ? pct*total/(100*nat) : null;
        }};
      });
    }
    const coverage=observed?[["industryCountyCount","有行业就业样本的成员县","个"],["occupationCountyCount","有职业就业样本的成员县","个"]]:[["coveragePct","就业估计的人口覆盖率","%"]];
    for(const [key,name,unit] of [["industryTotal","行业长表就业样本","人"],["occupationTotal","职业长表就业样本","人"],...coverage]){
      fields[key]={...common,name,unit,read:r=>numeric(record(r)?.[key])};
    }
    return fields;
  }
  let countyCommuteIndex, zoneIndex, surveyCountyIndex;
  function countyCommuteField(){
    const data=window.CIV_COMMUTING;
    if(!data?.counties?.length)return {};
    if(!countyCommuteIndex)countyCommuteIndex=new Map(data.counties.filter(r=>r.censusId).map(r=>[String(r.censusId),r]));
    const fields={withinCountyShare:{name:"2017 年住本县且在本县就业的比重",unit:"%",year:2017,group:"县乡通勤",sourceId:"commuting-2017-local",
      description:"分母为在本县居住且由百度职住数据识别到居住地和工作地的样本，分子为其中在本县工作者。",read:row=>numeric(countyCommuteIndex.get(String(row.id))?.withinCountyShare)}};
    if(data.zones?.length){
      if(!zoneIndex)zoneIndex=new Map(data.zones.map(r=>[String(r.id),r]));
      for(const [key,name,unit] of [["countyCount","成员县数","个"],["population","总人口","人"],["areaKm2","面积","km²"],["density","人口密度","人/km²"]]){
        fields["zone_"+key]={name:"所属调查通勤区"+name,unit,year:2017,group:"县乡通勤",sourceId:data.zones[0].sourceId,
          description:"按研究的 2017 年通勤联系分组，同组各县显示同一组的整体值。县级表逐行展示所属区域，不能跨成员县相加。",
          read:row=>numeric(zoneIndex.get(String(countyCommuteIndex.get(String(row.id))?.zoneId))?.[key])};
      }
    }
    if(data.surveyCounties?.length){
      if(!surveyCountyIndex)surveyCountyIndex=new Map(data.surveyCounties.filter(r=>r.censusId).map(r=>[String(r.censusId),r]));
      const common={year:2015,group:"2015 通勤调查",sourceId:data.surveySourceId,description:"按调查有效样本计算。该表未附个体权重，样本人数和方式占比均为未加权统计。"};
      for(const [key,m] of Object.entries(data.surveyMetrics || {})){
        fields["commuteSurvey_"+key]={...common,...m,name:"2015 年"+(m.name || m.label),description:[m.description,common.description].filter(Boolean).join(" "),read:r=>numeric(surveyCountyIndex.get(String(r.id))?.[key])};
      }
      (data.surveyModeNames || []).forEach((name,i)=>{
        fields["commuteSurvey_mode"+i]={...common,name:"2015 年"+name+"通勤样本占比",unit:"%",read:r=>numeric(surveyCountyIndex.get(String(r.id))?.modeShares?.[i])};
      });
    }
    return fields;
  }
  function livelihoodFields(type) {
    const data=window.CIV_LIVELIHOOD;
    if(!data)return {};
    let byType=livelihoodFieldCache.get(data);
    if(!byType){byType=new Map();livelihoodFieldCache.set(data,byType);}
    if(byType.has(type))return byType.get(type);
    const isCounty=type==="county", rows=isCounty?data.rows:data.prefectures;
    const defs=(!isCounty&&data.prefectureMetrics) || data.metrics || {};
    const index=new Map((rows || []).map(row=>[String(row.censusId || row.id),row]));
    const fields={};
    for(const [key,meta] of Object.entries(defs)){
      if(!(rows || []).some(row=>numeric(row[key])!==null))continue;
      fields["livelihood_"+key]={...meta,group:"住房与民生",name:meta.name || meta.label,sourceId:meta.sourceId || meta.sources?.[0],
        recordSources:row=>livelihoodSource(index.get(String(row.id)),key),
        read:row=>numeric(index.get(String(row.id))?.[key])};
    }
    byType.set(type,fields);return fields;
  }
  function livelihoodSource(row,key){
    const url=row?.metricUrls?.[key], src=row?.metricSources?.[key];
    return url?[{url,title:(window.CIV_LIVELIHOOD.sources || []).find(s=>s.id===src)?.title || src || "地区统计原文"}]:[src].flat().filter(Boolean);
  }
  function industryNames(data,year,row){
    const names=row?.sectorNamesByYear?.[year] || data.sectorNamesByRowYear?.[row?.id]?.[year] || row?.sectorNames;
    return (Array.isArray(names)?names:names?.[year]) || data.sectorNamesByYear?.[year] || data.sectorNames;
  }
  function industrySources(data,year){
    const source=data.sourcesByYear?.[year] || data.sources;
    return Array.isArray(source)?source:[source];
  }
  function cityIndustryFields(level){
    const data=window.CIV_CITY_INDUSTRIES;
    if(!data?.years?.length)return {};
    const fields={};
    const observedYears=data.years.filter(y=>data.rows.some(r=>r.level===level && r.values[y]));
    const preferred=observedYears.length?Math.max(...observedYears):Math.max(...data.years);
    const ordered=[preferred,...[...data.years].sort((a,b)=>b-a).filter(y=>y!==preferred)];
    const selectRow=r=>{
      const record=data.linked[r.id];
      if(level==="province" && !["province","municipality"].includes(record?.level))return null;
      if(level==="prefecture" && !["prefecture","municipality"].includes(record?.level))return null;
      return record;
    };
    for(const year of ordered)industryNames(data,year).forEach((name,i)=>{
      fields["cityIndustry_"+year+"_"+i]={name:year+" 年"+name+"增加值",unit:data.unit,year,group:"地区行业增加值",sources:industrySources(data,year),
        description:data.methodology,read:r=>numeric(selectRow(r)?.values[year]?.[i])};
    });
    return fields;
  }
  function unemploymentFields(){
    const data=window.CIV_REGISTERED_UNEMPLOYMENT;
    if(!data)return {};
    const fields={};
    for(const year of data.years)for(const [key,m] of Object.entries(data.metrics)){
      const name=m.name || m.label, record=r=>window.CivAtlas.registeredByPref.get(r.id)?.observations.find(o=>o.year===year);
      fields["registeredUnemployment_"+key+"_"+year]={name:year+" 年"+name,unit:m.unit || "人",year,group:"城镇登记失业人员",description:m.description || data.methodology,
        recordSources:r=>[record(r)?.sourceId].filter(Boolean),read:r=>numeric(record(r)?.[key])};
    }
    return fields;
  }
  function definitions(type) {
    if(type==="grid")return gridDefinitions();
    if(type==="observedMetro"){
      const data=window.CIV_COMMUTING;
      const fields=fieldMetrics(data?.zoneMetrics || {population:["通勤区人口","人"],countyCount:["成员县数","个"],areaKm2:["面积","km²"],density:["人口密度","人/km²"]});
      for(const f of Object.values(fields)){f.year=f.year || 2017;f.sourceId=f.sourceId || data?.zones?.[0]?.sourceId;f.description=f.description || data?.zoneMethodology;}
      for(const [key,label] of Object.entries({gdp:'成员县地区生产总值',primaryValue:'成员县第一产业增加值',secondaryValue:'成员县第二产业增加值',tertiaryValue:'成员县第三产业增加值'})){
        fields[key]={name:label,read:r=>numeric(r[key]),group:'县域经济',unit:'亿元',year:2022,sourceId:'county-ledger-2022',description:'按研究成员县汇总的 2022 年当年人民币。仅完整覆盖全部成员县的都市区参与比较，部分县的小计可在档案中查阅。'};
      }
      return {...fields,...metroJobFields(true)};
    }
    if(["metro","commute","research","parkVisits"].includes(type)) {
      const data=({metro:window.CIV_METROS,commute:window.CIV_COMMUTING,research:window.CIV_RANKINGS,parkVisits:window.CIV_RANKINGS})[type];
      const fields=fieldMetrics(["research","parkVisits"].includes(type) ? data?.metrics?.[type] || {} : data?.metrics || {});
      for(const m of Object.values(fields)){
        if(!m.year && data?.year)m.year=data.year;
        if(!m.sourceId && data?.sources?.length===1)m.sourceId=data.sources[0].id;
      }
      if(type==="metro"){
        const g=window.CIV_METRO_GDP;
        Object.assign(fields,metroJobFields(),fieldMetrics({
          modelGdp2023:{name:"2023 年都市区模型 GDP",unit:g.unit,year:g.year,sources:g.sourceIds,description:g.methodology},
          gdpPixelCoverage:{name:"模型 GDP 有效像元覆盖率",unit:"%",year:g.year,sources:g.sourceIds,description:g.methodology}
        }));
        const allocation=window.CIV_METRO_INDUSTRIES;
        if(allocation){
          const meta={group:'都市区行业增加值估算',year:allocation.year,sources:allocation.sources,description:allocation.methodology};
          fields.metroIndustryCoverage={...meta,name:'行业增加值估算覆盖率',unit:'%',read:r=>numeric(allocation.byId[r.id]?.coveragePct)};
          allocation.sectorNames.forEach((name,i)=>{
            fields['metroIndustryVA'+i]={...meta,name:allocation.year+' 年'+name+'增加值估算',unit:allocation.unit,read:r=>numeric(allocation.byId[r.id]?.values?.[i])};
          });
        }
        const pop=window.CIV_METRO_POP_HISTORY;
        if(pop){
          const common={group:'同界常住人口',sourceId:pop.sourceId,description:pop.methodology};
          pop.years.forEach((year,i)=>{
            fields['metroPop'+year]={...common,name:year+' 年常住人口'+(pop.projectionYears.includes(year)?'预测':'估计'),unit:'人',year,read:r=>numeric(r.metroPopulationHistory?.[i])};
          });
          fields.metroPopChangePct={...common,name:'2000–2020 年同界人口变化',unit:'%',year:'2000–2020',read:r=>numeric(r.metroPopChangePct)};
        }
      }
      return fields;
    }
    if (type === "county" || type === "prefecture") {
      const fields={...fieldMetrics(censusFields),...livelihoodFields(type),...housing2010Fields(type),...countyHealthFields(type)};
      fields.groupedMedianAge={name:"年龄中位数 · 分组估计",unit:"岁",year:2020,sourceId:"census-panel",
        description:"七普各年龄组人数与总人口核对后，在累计人数达到一半的年龄组内按均匀分布插值。",read:row=>numeric(row.groupedMedianAge)};
      if(type==="county")Object.assign(fields,countyLedgerMetrics(true),countyCommuteField());
      if(type==="prefecture")Object.assign(fields,cityIndustryFields(type),unemploymentFields());
      for (const [kind,names] of [["industry",window.CIV_CENSUS?.industryNames],["occupation",window.CIV_CENSUS?.occupationNames]]) {
        (names || []).forEach((name,i)=>{
          fields[kind+i]={
            name:name+"就业占比", unit:"%", year:2020, sourceId:"census-panel",
            description:"分母取第七次人口普查长表公布的本地区行业或职业就业样本总数，分子取该分类样本数。",
            read(row) {
              const counts=row[kind+"Jobs"];
              const total=numeric(row[kind+"Total"]), n=numeric(counts?.[i]);
              return total>0 && n!==null ? n*100/total : null;
            }
          };
        });
      }
      for (const [i,field] of (window.CIV_CENSUS?.rawFields || []).entries()) {
        fields["raw"+i]={...field,group:"普查原表",year:2020,sourceId:"census-panel",read:row=>numeric(row.raw?.[i])};
      }
      return fields;
    }
    if (type === "facility") {
      const fields=fieldMetrics(facilityFields);
      fields.cargoTonnes.read=row=>row.type==="airport"?numeric(row.cargoTonnes):null;
      return fields;
    }
    if (type === "countyEconomy") {
      return fieldMetrics(window.CIV_ECONOMY?.countyMetrics || {});
    }
    if (type === "countyLedger") return countyLedgerMetrics();
    if (type === "economy") {
      const data=window.CIV_ECONOMY || {};
      const all = {...fieldMetrics({gdp:["地区生产总值","亿元"],totalJobs:["就业人数（来源口径）","人"]})};
      for(const [key,def] of Object.entries(data.metrics || {})){
        all[key]={...def,name:def.label || def.name,read:row=>numeric(row[key])};
      }
      for (const [key,name] of Object.entries({food:"农林牧渔就业",production:"工业与建筑业就业",science:"科技与信息服务就业",culture:"文化就业"})) {
        all[key]={name,unit:"人",read:row=>numeric(row.jobs?.[key])};
      }
      for (const [i,sector] of (data.sectors || []).entries()) {
        all["sector_"+sector.id]={name:sector.label,unit:"人",read:row=>numeric(row.sectorJobs?.[i])};
        all["lq_"+sector.id]={
          name:sector.label+"就业集中度",unit:"倍",year:data.year,sourceId:"national-jobs-2018",
          description:"本地该行业城镇单位就业占比除以全国同口径占比。1 倍代表与全国持平。",
          read(row){const n=numeric(row.sectorJobs?.[i]), base=data.benchmark?.sectorJobs[i];return n!==null && row.totalJobs>0 && base>0 ? n/row.totalJobs/(base/data.benchmark.totalJobs) : null;}
        };
      }
      return all;
    }
    if (type === "province") return {...metrics,...fieldMetrics(window.CIV_THEMES?.metrics || {}),...housing2010Fields(type),...countyHealthFields(type),...cityIndustryFields(type)};
    return metrics;
  }
  function dataSources() {
    return window.CivAtlas?.sources || [...(window.CIV_STATS?.sources || []), ...(window.CIV_PLACES?.sources || []), ...(window.CIV_CENSUS?.sources || []), ...(window.CIV_THEMES?.sources || []),...(window.CIV_COUNTY_ECONOMICS?.sources || [])];
  }
  function dataNote(type) {
    if(type==="metro")return "都会区按原资料的功能区域界定，可跨越行政区边界。核心与外围的人口等指标使用同一版模型范围。";
    if(type==="observedMetro")return window.CIV_COMMUTING?.zoneMethodology || "研究依据 2017 年县乡间通勤联系划定区域，以人口和密度阈值识别都市区。每个都市区在本表只出现一次。";
    if(type==="commute")return "比较报告研究范围内被识别的通勤者。中心城区、距离阈值、出行方式和研究年份以每项指标口径为准。";
    if(type==="research")return "金额、人员和项目数分别使用资料公布的单位、年份与机构范围。科技经费与研发经费按原表科目展示。";
    if(type==="parkVisits")return "客流按同年、同一统计范围比较。人次按入园记录累计，一名访客可以产生多次记录。";
    if(type==="grid")return "每行对应地图上的一个地块，格心间距约 25 公里。栅格汇总、样点估计和设施直线距离分别按指标口径展示。";
    if (["county","prefecture"].includes(type)) return "十年增幅采用两期可比的行政区面板。面板人口与七普年鉴修订值可能有差异。长表行业和职业人数为抽样数。空值表示该指标缺报。";
    if (type === "facility") return "本表收录交通能源设施、矿产地、国家公园和高校。装机、起降和吞吐量按来源年份比较。矿产地状态采用历史目录记载。";
    if (type === "economy") return "2018 年全市行政范围。行业就业为年末城镇单位就业，不含私营单位、个体和广大农业从业者。就业集中度为本地行业占比除以全国同口径占比。";
    if (type === "countyEconomy") return "2018 年县级市统计，与上级市存在行政包含关系。县级市数据单独比较。";
    if (type === "countyLedger") {
      const rows=window.CIV_COUNTY_ECONOMICS.rows, matched=rows.filter(r=>r.censusId).length;
      return "2022 年县域年鉴共收录 "+format(rows.length)+" 个有 GDP 的县级地区，其中 "+format(matched)+" 个能与 2020 年七普区县逐一匹配。生产总值和三次产业增加值以亿元计，户籍人口以整数万人计。市辖区合计行与占位零值已剔除。";
    }
    return "GDP / 年末人口按表中两项折算。公报人均 GDP 采用来源公布值。";
  }

  function numeric(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }
  function format(value) {
    if(value===null)return "—";
    if(value>=99.995&&value<100)return smallAmount.format(value);
    return formatNumber.format(value);
  }
  const smallAmount=new Intl.NumberFormat("zh-CN",{maximumFractionDigits:8});
  function monetaryAmount(value){
    if(value===null)return "—";
    return Math.abs(value)>0 && Math.abs(value)<0.01?smallAmount.format(value):format(value);
  }
  function html(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }
  function icon(name) {
    return '<svg aria-hidden="true" class="cx-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
  }
  function webURL(value) {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch { return ""; }
  }
  function searchable(value) { return String(value ?? "").normalize("NFKC").trim().toLowerCase(); }
  function sourceLinks(record, sourceList) {
    const refs = [
      ...(Array.isArray(record.sources) ? record.sources : record.sources ? [record.sources] : []),
      record.sourceId, record.source, record.sourceUrl, record.url
    ].filter(Boolean);
    const seen = new Set();
    const result = [];
    for (const ref of refs) {
      const found = typeof ref === "object" ? ref : sourceList.find(s => s.id === ref || s.url === ref || s.title === ref || s.name === ref);
      const url = webURL(found?.url || (typeof ref === "string" ? ref : ""));
      if (!url || seen.has(url)) continue;
      seen.add(url);
      result.push({ url, name: found?.title || found?.name || record.source || "数据来源" });
    }
    return result;
  }
  function sourceMarkup(row, sources) {
    const links = sourceLinks(row, sources);
    return links.map(link => '<a target="_blank" rel="noopener noreferrer" class="cx-source-link" href="' +
      html(link.url) + '" title="' + html(link.name) + '" aria-label="' + html([row.name,link.name].filter(Boolean).join("，")) + '">' +
      icon("external") + '</a>').join("") || '<span class="cx-muted">—</span>';
  }
  function getYears(row) {
    return [...new Set([row.gdpYear || row.year, row.popYear || row.year].filter(Boolean).map(String))].join(" / ");
  }
  function getTickScale(values, target) {
    const min = Math.min(0, ...values), max = Math.max(0, ...values);
    if (min === max) return { ticks: [0, 1], start: 0, end: 1 };
    const rawStep = (max-min) / target;
    const power = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= rawStep) || 10 * power;
    const first = Math.floor(min / step), last = Math.ceil(max / step);
    return { start: first*step, end: last*step, ticks: Array.from({ length: last-first+1 }, (_, i) => (first+i)*step) };
  }
  function shortTick(value) {
    if (value >= 10000) return formatNumber.format(value / 10000) + "万";
    return formatNumber.format(value);
  }
  function svgEl(tag, attrs, content) {
    const el = document.createElementNS(svgNS, tag);
    Object.entries(attrs || {}).forEach(([key, value]) => el.setAttribute(key, value));
    if (content !== undefined) el.textContent = content;
    return el;
  }

  window.openCivExplorer = function openCivExplorer(host, options = {}) {
    if (!host || typeof host.querySelector !== "function") return;
    activeViews.get(host)?.();
    const controller = new AbortController();
    let observer, resizeTask = 0;
    const close = () => {
      controller.abort();
      observer?.disconnect();
      cancelAnimationFrame(resizeTask);
    };
    activeViews.set(host, close);
    const provinceNames = new Map([...(window.CIV_GEO?.provinces || []).map(row=>[String(row.code),row.name]),...recordSet("province").map(row => [String(row.id), row.name])]);
    const prefectureNames = new Map(recordSet("prefecture").map(row => [String(row.id), row.name]));
    const sources = dataSources();
    const views = Object.keys(viewNames).filter(type => recordSet(type).length);
    let fields = {}, fieldKeys = [], rows = [];
    const pageSize = 60;
    const state = {
      type: Object.hasOwn(viewNames, options.type) ? options.type : "province",
      query: "", metricQuery:"", thresholdKey:"", minimum:"", maximum:"", category: "", facet:"", region: "", page: 0, x: "pop", y: "gdp", sort: "gdp", desc: true
    };
    host.innerHTML = '<section class="cx-explorer" aria-label="中国数据图鉴">' +
      '<header class="cx-head"><div><h1>数据图鉴</h1></div>' +
      '<nav class="cx-tabs" aria-label="数据类型">' + views.map(key =>
        '<button type="button" data-cx-type="' + key + '">' + viewNames[key] + '</button>').join("") + '</nav></header>' +
      '<div class="cx-tools"><label class="cx-search">' + icon("search") +
      '<input type="search" aria-label="检索当前图鉴" autocomplete="off" placeholder="搜索地区名称"></label>' +
      '<label class="cx-category" hidden><span>类别</span><select aria-label="类别"></select></label>' +
      '<label class="cx-category cx-facet" hidden><span>细分</span><select aria-label="分类筛选"></select></label>' +
      '<label class="cx-category cx-region" hidden><span>省份</span><select aria-label="省份"></select></label>' +
      '<span class="cx-count" role="status"></span></div><details class="cx-limits"><summary>按指标数值筛选</summary><div><label>指标<select aria-label="数值筛选指标"></select></label><label>最小值<input type="number" step="any" aria-label="最小值"></label><label>最大值<input type="number" step="any" aria-label="最大值"></label><button type="button" data-clear-limits>清除条件</button></div></details><div class="cx-results"></div></section>';
    const root = host.querySelector(".cx-explorer");
    const results = root.querySelector(".cx-results");
    const count = root.querySelector(".cx-count");
    const search = root.querySelector("input");
    const category = root.querySelector(".cx-category");
    const categorySelect = category.querySelector("select");
    const facet=root.querySelector(".cx-facet"), facetSelect=facet.querySelector("select");
    const region = root.querySelector(".cx-region"), regionSelect = region.querySelector("select");
    const listen = (el, event, handler) => el.addEventListener(event, handler, { signal: controller.signal });

    const placeGroup = row => state.type==="parkVisits" ? parkBatch(row) : state.type==="commute"?String(row.year):facilityTypes[row.type] || placeTypes[row.type] || row.category || "其他";
    const location = row => [...new Set([provinceNames.get(String(row.provinceId)), prefectureNames.get(String(row.prefectureId)), row.location,row.nearbyName?"邻近"+row.nearbyName:""].filter(Boolean))].join(" · ");
    function facetOptions(){
      const field=state.category===facilityTypes.power ? "fuel" : state.category===facilityTypes.mine ? "category" : state.category===facilityTypes.port ? "area" : null;
      const values=field ? [...new Set(rows.filter(r=>placeGroup(r)===state.category).map(r=>r[field]).filter(Boolean))].sort() : [];
      facet.hidden=!values.length;
      facetSelect.dataset.field=field || "";
      facetSelect.innerHTML='<option value="">全部</option>'+values.map(v=>'<option value="'+html(v)+'">'+html(v)+'</option>').join("");
      state.facet="";
    }
    const limits=root.querySelector(".cx-limits"), limitKey=limits.querySelector("select"), [minimum,maximum]=limits.querySelectorAll("input");
    function syncLimits(){
      limits.hidden=!fieldKeys.length;
      if(!fieldKeys.includes(state.thresholdKey)){state.thresholdKey=state.y||fieldKeys[0];state.minimum=state.maximum="";}
      limitKey.innerHTML=fieldKeys.map(k=>'<option value="'+html(k)+'">'+html([fields[k].name,fields[k].unit].filter(Boolean).join(' · '))+'</option>').join("");
      limitKey.value=state.thresholdKey||"";minimum.value=state.minimum;maximum.value=state.maximum;
      limits.open=state.minimum!==""||state.maximum!=="";
    }
    function updateLimits(){
      state.thresholdKey=limitKey.value;state.minimum=minimum.value;state.maximum=maximum.value;state.page=0;refresh();
    }
    listen(limitKey,"change",()=>{minimum.value=maximum.value="";updateLimits()});
    listen(minimum,"input",updateLimits);listen(maximum,"input",updateLimits);
    listen(limits.querySelector("[data-clear-limits]"),"click",()=>{minimum.value=maximum.value="";updateLimits()});
    function matches(row) {
      if(state.minimum!==""||state.maximum!==""){
        const value=fields[state.thresholdKey]?.read(row);
        if(!Number.isFinite(value)||(state.minimum!==""&&value<Number(state.minimum))||(state.maximum!==""&&value>Number(state.maximum)))return false;
      }
      const query = searchable(state.query);
      if (state.category && placeGroup(row) !== state.category) return false;
      if (state.facet && row[facetSelect.dataset.field] !== state.facet) return false;
      if (state.region && String(row.provinceId) !== state.region) return false;
      if (!query) return true;
      return [row.name, row.en, row.id, location(row), row.aliases?.join?.(" "),row.specialty?.label || row.specialty, row.district, row.category, row.fuel, row.iata, row.area, row.commodity, row.status, row.description,row.subjects?.join(" ")]
        .some(token => searchable(token).includes(query));
    }
    function getSorted(rows) {
      const direction = state.desc ? -1 : 1;
      const key = state.sort;
      return [...rows].sort((a, b) => {
        if (key === "name") return a.name.localeCompare(b.name, "zh-CN") * direction;
        const left = fields[key] ? fields[key].read(a) : numeric(a.year);
        const right = fields[key] ? fields[key].read(b) : numeric(b.year);
        if (left === null && right !== null) return 1;
        if (left !== null && right === null) return -1;
        return (left - right) * direction || a.name.localeCompare(b.name, "zh-CN");
      });
    }
    function pickRow(id) {
      const row = rows.find(item => String(item.id) === String(id));
      if (row) options.onPick?.(state.type==="grid"?"hex":state.type, row.id);
    }
    function tableHeader(key, label, sub = "") {
      const active = key === state.sort;
      const sortLabel = active ? (state.desc ? "descending" : "ascending") : "none";
      return '<th scope="col" aria-sort="' + sortLabel + '"><button type="button" data-cx-sort="' + key +
        '" title="按' + html(label) + '排序">' + html(label) + '<span aria-hidden="true" class="cx-sort-icon">' +
        (active ? (state.desc ? "▼" : "▲") : "↕") + '</span></button>' +
        (sub ? '<small>' + html(sub) + '</small>' : "") + '</th>';
    }
    const visibleMetrics = () => [...new Set(["gdp", "pop", state.x, state.y])].filter(k => fieldKeys.includes(k));
    function geoTable(rows) {
      const tableMetrics = visibleMetrics();
      const themeSources=tableMetrics.flatMap(key=>[fields[key].sourceId,...(fields[key].sources || [])]).filter(Boolean);
      const economic=["economy","countyEconomy"].includes(state.type);
      if(economic)themeSources.push("urban-yearbook-2019","urban-tables-2019");
      const precision={group:"合并区域代表点",prefecture:"地级代表点"};
      function rowSources(row){return sourceMarkup({...row,sources:[...(row.sources || []),...themeSources,...tableMetrics.flatMap(k=>fields[k].recordSources?.(row)||[])]},sources);}
      return '<section class="cx-card cx-table-card"><div class="cx-card-title">' + icon("list") +
        '<h2>' + (state.type === "facility" ? "设施指标" : "地区指标") + '</h2><small>点击名称可在地图上查看</small></div><div class="cx-table-scroll"><table><thead><tr>' +
        tableHeader("name", "地区") + tableMetrics.map(key => {
          const metric = fields[key];
          return tableHeader(key, metric.short || metric.name, [metric.unit, metric.period || metric.year].filter(Boolean).join(" · "));
        }).join("") + '<th scope="col">'+(state.type==="province"?"公报年份":"记录年份")+'</th><th scope="col">来源</th></tr></thead><tbody>' +
        rows.map(row => '<tr data-cx-row="' + html(row.id) + '"><th scope="row"><button type="button" data-cx-pick="' + html(row.id) +
          '" class="cx-name" title="在地图上查看' + html(row.name) + '">' + html(row.name) + '</button>' +
          (location(row) || state.type === "facility" || precision[row.locationPrecision] ? '<small>' + html([location(row),state.type === "facility" ? placeGroup(row) : "", row.fuel,row.iata,row.type==="port" ? row.area : "",precision[row.locationPrecision],state.type==="countyLedger"&&!row.censusId?"未匹配七普区县":""].filter(Boolean).join(" · ")) + '</small>' : "") +
          '</th>' + tableMetrics.map(key => '<td>' + format(fields[key].read(row)) + '</td>').join("") +
          '<td class="cx-year">' + html(getYears(row) || (economic ? window.CIV_ECONOMY.year : ["county","prefecture"].includes(state.type) ? "2020" : [...new Set(tableMetrics.map(k=>fields[k].year).filter(Boolean))].join(" / ") || "—")) + '</td><td class="cx-sources">' + rowSources(row) + '</td></tr>').join("") +
        '</tbody></table></div><p class="cx-note">' + html(dataNote(state.type)) + '</p></section>';
    }
    function placeTable(rows) {
      const mine=state.category===facilityTypes.mine;
      const campuses=state.category===facilityTypes.campus;
      return '<section class="cx-card cx-place-card"><div class="cx-card-title">' + icon("list") +
        '<h2>'+html(state.type==="place" ? "地标名录" : state.category+"名录")+'</h2><small>点击名称可在地图上查看</small></div><div class="cx-table-scroll"><table><thead><tr>' + tableHeader("name", "名称") +
        '<th scope="col">'+(campuses?"建设学科":"类别")+'</th><th scope="col">'+(mine?"矿种":"所在地")+'</th>' + (mine?'<th scope="col">原表状态</th>':tableHeader("year", "年份")) + '<th scope="col">来源</th></tr></thead><tbody>' +
        rows.map(row => '<tr data-cx-row="' + html(row.id) + '"><th scope="row"><button type="button" class="cx-name" data-cx-pick="' + html(row.id) +
          '" title="在地图上查看' + html(row.name) + '">' + html(row.name) + '</button>' + (row.description ? '<small>' + html(row.description) + '</small>' : '') +
          '</th><td>' + html(campuses?(row.subjects?.join("、") || row.subjectNote || "—"):(row.category || placeGroup(row))) + '</td><td>' + html((mine?row.commodity:location(row)) || "—") + (campuses&&row.coordinatePrecision==="city"?'<small>所在城市代表点</small>':'') + '</td><td>' + html((mine?row.status:row.year) || "—") +
          (row.yearLabel ? '<small>' + html(row.yearLabel) + '</small>' : '') + '</td><td class="cx-sources">' +
          sourceMarkup(row, sources) + '</td></tr>').join("") + '</tbody></table></div>'+(mine?'<p class="cx-note">分类和勘采状态采用历史目录记载，无法据此推断当前储量或产量。</p>':'')+'</section>';
    }
    function axisOptions(axis) {
      const term=searchable(state.metricQuery);
      return fieldKeys.filter(key=>state[axis]===key || searchable(fields[key].name).includes(term)).map(key =>
        '<option value="' + html(key) + '"' + (state[axis] === key ? " selected" : "") +
          '>' + html((fields[key].group ? fields[key].group+" · " : "")+(fields[key].short || fields[key].name)) + '</option>').join("");
    }
    function axisControl(axis) {
      return '<label class="cx-axis"><span>' + (axis === "x" ? "横轴" : "纵轴") + '</span><select data-cx-axis="' + axis + '">' +
        axisOptions(axis) + '</select></label>';
    }
    function chartCard() {
      return '<section class="cx-card cx-chart-card"><div class="cx-card-title">' + icon("scatter") +
        '<h2>指标关系</h2></div><div class="cx-axis-controls">' +
        (fieldKeys.length>35 ? '<label class="cx-search cx-filter-metrics">'+icon("search")+'<input type="search" data-cx-filter-metrics aria-label="筛选指标名称" placeholder="筛选 '+fieldKeys.length+' 个指标" value="'+html(state.metricQuery)+'"></label>':'') +
        axisControl("x") + axisControl("y") +
        '</div><div class="cx-chart"></div><p class="cx-note cx-chart-note"></p>'+
        (state.type==="countyLedger"&&views.includes("county")?'<button type="button" class="cx-action" data-census-compare>对照 2020 年七普常住人口</button>':'')+'</section>';
    }
    function drawChart(rows) {
      const container = results.querySelector(".cx-chart");
      if (!container) return;
      const xMetric = fields[state.x], yMetric = fields[state.y];
      const points = rows.map(row => ({ row, x: xMetric.read(row), y: yMetric.read(row) })).filter(p => p.x !== null && p.y !== null);
      const note = results.querySelector(".cx-chart-note");
      note.textContent = '每个点代表一条' + viewNames[state.type] + '记录，点击可定位到地图。' +
        (points.length < rows.length ? '当前有 ' + (rows.length - points.length) + ' 条记录缺少所选指标。' : '') +
        [...new Set([xMetric.description,yMetric.description].filter(Boolean))].join(" ");
      if (!points.length) {
        container.innerHTML = '<div class="cx-plot-empty">没有同时包含这两个指标的记录。</div>';
        return;
      }
      const width = Math.max(220, Math.floor(container.getBoundingClientRect().width || 390));
      const height = Math.min(370, Math.max(265, Math.floor(width * 0.7)));
      const left = width < 360 ? 46 : 57, top = 36, bottom = height - 49, right = width - 20;
      const xs = getTickScale(points.map(p => p.x), width < 340 ? 3 : 5);
      const ys = getTickScale(points.map(p => p.y), 4);
      const px = value => left + (value-xs.start)/(xs.end-xs.start)*(right-left);
      const py = value => bottom - (value-ys.start)/(ys.end-ys.start)*(bottom-top);
      container.replaceChildren();
      const svg = svgEl("svg", { viewBox: '0 0 ' + width + ' ' + height, class: "cx-plot-svg", role: "group", "aria-label": yMetric.name + "与" + xMetric.name + "散点图" });
      const axes = svgEl("g", { "aria-hidden": "true" });
      xs.ticks.forEach(value => {
        const x = px(value);
        axes.append(svgEl("line", { x1: x, x2: x, y1: top, y2: bottom, class: "cx-guide" }),
          svgEl("text", { x, y: bottom + 16, "text-anchor": "middle" }, shortTick(value)));
      });
      ys.ticks.forEach(value => {
        const y = py(value);
        axes.append(svgEl("line", { x1: left, x2: right, y1: y, y2: y, class: "cx-guide" }),
          svgEl("text", { x: left - 7, y: y + 4, "text-anchor": "end" }, shortTick(value)));
      });
      const axisLabel = metric => (metric.short || metric.name) + ' ' + [metric.unit,metric.period || metric.year].filter(Boolean).join(" · ");
      const xLabel = axisLabel(xMetric), yLabel = axisLabel(yMetric);
      axes.append(svgEl("path", { d: 'M ' + left + ' ' + top + ' V ' + bottom + ' H ' + right, class: "cx-axis-line" }),
        svgEl("text", { x: left, y: 17, class: "cx-axis-title" }, yLabel),
        svgEl("text", { x: right, y: height - 6, "text-anchor": "end", class: "cx-axis-title" }, xLabel));
      svg.append(axes);
      const tooltip = document.createElement("div");
      tooltip.className = "cx-tooltip";
      tooltip.hidden = true;
      const dots=points.map(p=>({...p,sx:px(p.x),sy:py(p.y)}));
      function show(p) {
        tooltip.innerHTML='<strong>'+html(p.row.name)+'</strong>'+[["x",xMetric],["y",yMetric]].map(([axis,m])=>'<span>'+html(m.name)+'　'+format(p[axis])+' '+html(m.unit)+'</span>').join("");
        tooltip.hidden=false;
        tooltip.style.left=Math.max(2,Math.min(p.sx+9,width-tooltip.offsetWidth-3))+"px";
        tooltip.style.top=(p.sy>=tooltip.offsetHeight+8 ? p.sy-tooltip.offsetHeight-6 : p.sy+8)+"px";
      }
      function hide() { tooltip.hidden=true; }
      // Draw dense county and facility series as one SVG shape. The table keeps
      // every observation keyboard accessible without thousands of tab stops.
      if(dots.length>300) {
        const path=dots.map(p=>'M'+p.sx.toFixed(1)+' '+p.sy.toFixed(1)+'h.01').join("");
        svg.append(svgEl("path",{d:path,fill:"none",stroke:"#507465","stroke-opacity":".65","stroke-width":4,"stroke-linecap":"round"}));
        const overlay=svgEl("rect",{x:left,y:top,width:right-left,height:bottom-top,fill:"transparent"});
        svg.append(overlay);
        function nearest(event) {
          const rect=svg.getBoundingClientRect();
          const x=(event.clientX-rect.left)*width/rect.width,y=(event.clientY-rect.top)*height/rect.height;
          let closest=null,min=64;
          for(const p of dots) {const distance=(p.sx-x)**2+(p.sy-y)**2;if(distance<min){closest=p;min=distance;}}
          return closest;
        }
        overlay.addEventListener("pointermove",e=>{const p=nearest(e);overlay.style.cursor=p?"pointer":"";if(p)show(p);else hide()});
        overlay.addEventListener("pointerleave",hide);
        overlay.addEventListener("click",e=>{const p=nearest(e);if(p)pickRow(p.row.id)});
      } else {
        for (const p of dots) {
          const dot=svgEl("g",{class:"cx-dot",tabindex:0,role:"button","data-cx-pick":p.row.id,
            "aria-label":p.row.name+"，"+xMetric.name+format(p.x)+xMetric.unit+"，"+yMetric.name+format(p.y)+yMetric.unit});
          dot.append(svgEl("circle",{cx:p.sx,cy:p.sy,r:8,class:"cx-dot-hit"}),svgEl("circle",{cx:p.sx,cy:p.sy,r:4.3,class:"cx-dot-mark"}));
          for(const ev of ["pointerenter","focus"])dot.addEventListener(ev,()=>show(p));
          for(const ev of ["pointerleave","blur"])dot.addEventListener(ev,hide);
          svg.append(dot);
        }
      }
      const widest=dots.reduce((a,b)=>a.x>=b.x?a:b), tallest=dots.reduce((a,b)=>a.y>=b.y?a:b);
      const labels=[...new Set([widest,tallest])].map(p=>{
        const end=p.sx>width-80;
        return svgEl("text",{x:p.sx+(end?-7:7),y:p.sy-7,"text-anchor":end?"end":"start",class:"cx-dot-label"},p.row.name);
      });
      svg.append(...labels);
      container.append(svg, tooltip);
    }
    function refresh() {
      observer?.disconnect();
      cancelAnimationFrame(resizeTask);
      const matched = getSorted(rows.filter(matches));
      const pageCount = Math.ceil(matched.length / pageSize);
      state.page = Math.max(0, Math.min(state.page, pageCount-1));
      const pageRows = matched.slice(state.page*pageSize, (state.page+1)*pageSize);
      count.textContent = matched.length + ' / ' + rows.length + ' 条记录';
      root.querySelectorAll("[data-cx-type]").forEach(el => el.setAttribute("aria-pressed", String(el.dataset.cxType === state.type)));
      if (!matched.length) {
        results.innerHTML = '<p class="cx-empty">没有匹配的记录。可更换搜索词或筛选条件。</p>';
        return;
      }
      if (state.type === "place" || !fieldKeys.length) {
        results.innerHTML = placeTable(pageRows);
      } else {
        const hasChart = fieldKeys.length > 1;
        results.innerHTML = '<div class="' + (hasChart ? 'cx-grid' : '') + '">' + (hasChart ? chartCard() : '') + geoTable(pageRows) + '</div>';
        if (hasChart) drawChart(matched);
      }
      if (pageCount > 1) {
        const card = results.querySelector(".cx-table-card, .cx-place-card");
        card.insertAdjacentHTML("beforeend", '<nav class="cx-pager" aria-label="表格分页"><button type="button" data-page="-1" '+(state.page===0?'disabled':'')+'>上一页</button><span>第 '+(state.page+1)+' / '+pageCount+' 页</span><button type="button" data-page="1" '+(state.page===pageCount-1?'disabled':'')+'>下一页</button></nav>');
      }
      if (window.ResizeObserver && results.querySelector(".cx-chart")) {
        let lastWidth = results.querySelector(".cx-chart").clientWidth;
        observer = new ResizeObserver(entries => {
          const nextWidth = Math.round(entries[0].contentRect.width);
          if (!nextWidth || nextWidth === lastWidth) return;
          lastWidth = nextWidth;
          cancelAnimationFrame(resizeTask);
          resizeTask = requestAnimationFrame(() => {
            if (results.clientWidth) drawChart(matched);
          });
        });
        observer.observe(results.querySelector(".cx-chart"));
      }
    }
    function chooseFields(preferred) {
      const eligible=state.category ? rows.filter(r=>placeGroup(r)===state.category) : rows;
      fieldKeys = Object.keys(fields).filter(key => eligible.some(row => fields[key].read(row) !== null));
      const dataPriorities={metro:["population","modelGdp2023"],observedMetro:["population","areaKm2"],commute:["commuteMinutes","commuteDistance"],research:["scienceSpend","rdFte"],parkVisits:["visits"],grid:["spatialGDP","population"],countyLedger:["registeredPopulation"]};
      const priority=["pop","gdp",...(dataPriorities[state.type] || []),"population","passengers","cargoTonnes",...fieldKeys].filter(k=>fieldKeys.includes(k));
      state.y = fieldKeys.includes(preferred) ? preferred : fieldKeys.includes("gdp") ? "gdp" :
        (state.type==="facility" && fieldKeys.includes("passengers") ? "passengers" : priority[0]);
      state.x = priority.find(k=>k!==state.y && eligible.some(row=>fields[k].read(row)!==null && fields[state.y].read(row)!==null)) || fieldKeys.find(k=>k!==state.y) || state.y;
      state.sort = state.y || "name";
      state.desc = state.sort !== "name";
    }
    function switchView(type, initial = {}) {
      state.type = type;
      state.query = typeof initial.query === "string" ? initial.query : "";
      state.metricQuery = typeof initial.metricQuery === "string" ? initial.metricQuery : "";
      state.page = Number.isInteger(initial.page) ? initial.page : 0;
      state.thresholdKey=initial.thresholdKey||"";state.minimum=initial.minimum??"";state.maximum=initial.maximum??"";
      state.region = "";
      search.value = state.query;
      rows = recordSet(type); fields = definitions(type);
      search.placeholder = "搜索" + viewNames[type] + "名称、所在地或代码";
      category.hidden = !["place","facility","parkVisits","commute"].includes(type);
      const categories=type==="commute"?commuteYears():category.hidden ? [] : [...new Set(rows.map(placeGroup))];
      if(type==="parkVisits")categories.sort((a,b)=>rows.filter(r=>parkBatch(r)===b).length-rows.filter(r=>parkBatch(r)===a).length);
      const needsGroup=type==="parkVisits" || type==="commute";
      category.querySelector("span").textContent=type==="parkVisits"?"可比组":type==="commute"?"观测年":"类别";
      categorySelect.innerHTML = (needsGroup ? "" : '<option value="">全部类别</option>') + categories.map(c =>
        '<option value="' + html(c) + '">' + html(c) + '</option>').join("");
      state.category = categories.includes(initial.category)?initial.category:(needsGroup?categories[0]:""); categorySelect.value = state.category;
      if(type==="commute")applyCommuteYear();
      facetOptions();
      if(initial.facet && [...facetSelect.options].some(option=>option.value===initial.facet)){
        state.facet=initial.facet;
        facetSelect.value=state.facet;
      }
      chooseFields(initial.metric ?? initial.y);
      if(fieldKeys.includes(initial.x))state.x=initial.x;
      if(["name","year",...visibleMetrics()].includes(initial.sort)){
        state.sort=initial.sort;
        state.desc=initial.desc===true;
      }
      const regions = [...new Set(rows.map(r=>String(r.provinceId || "")).filter(id => provinceNames.has(id)))].sort();
      region.hidden = regions.length < 2;
      regionSelect.innerHTML = '<option value="">全部省份</option>' + regions.map(id=>'<option value="'+html(id)+'">'+html(provinceNames.get(id))+'</option>').join("");
      if(regions.includes(initial.region)){state.region=initial.region;regionSelect.value=initial.region;}
      syncLimits();
      refresh();
    }
    listen(root, "click", event => {
      if(event.target.closest("[data-census-compare]")){switchView("county",{metric:"countyEcon_"+state.y,region:state.region});return;}
      const value = event.target.closest("[data-cx-type],[data-cx-sort],[data-cx-pick],[data-page]");
      if (value?.hasAttribute("data-page")) {
        const step=value.dataset.page;
        state.page+=Number(step);
        refresh();
        const next=results.querySelector('[data-page="'+step+'"]:enabled') || results.querySelector("[data-page]:enabled");
        next?.focus({preventScroll:true});
        return;
      }
      if (value?.hasAttribute("data-cx-type")) {
        if (value.dataset.cxType !== state.type) switchView(value.dataset.cxType);
      } else if (value?.hasAttribute("data-cx-sort")) {
        const key = value.dataset.cxSort;
        state.desc = state.sort === key ? !state.desc : key !== "name"; state.sort = key; state.page=0; refresh();
        results.querySelector('[data-cx-sort="' + key + '"]')?.focus({ preventScroll: true });
      } else if (value?.hasAttribute("data-cx-pick")) pickRow(value.dataset.cxPick);
    });
    listen(root, "keydown", event => {
      if (event.target.matches(".cx-dot") && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault(); pickRow(event.target.dataset.cxPick);
      }
    });
    listen(search, "input", () => { state.query = search.value; state.page=0; refresh(); });
    function applyCommuteYear(){
      rows=commuteRows(state.category);
      for(const field of Object.values(fields)){field.year=Number(state.category);field.sourceId=window.CIV_COMMUTING.yearSources?.[state.category];}
    }
    listen(results,"input",e=>{
      if (!e.target.hasAttribute("data-cx-filter-metrics")) return;
      state.metricQuery=e.target.value;
      results.querySelectorAll("[data-cx-axis]").forEach(el=>el.innerHTML=axisOptions(el.dataset.cxAxis));
    });
    listen(root, "change", event => {
      if (event.target === categorySelect) {
        state.category=categorySelect.value;state.page=0;
        if(state.type==="commute")applyCommuteYear();
        facetOptions();chooseFields(state.type==="commute"?state.y:undefined);syncLimits();refresh();return;
      }
      if (event.target === facetSelect) {state.facet=facetSelect.value;state.page=0;refresh();return;}
      if (event.target === regionSelect) { state.region = regionSelect.value; state.page=0; refresh(); return; }
      const axis = event.target.dataset.cxAxis;
      if (!axis || !fieldKeys.includes(event.target.value)) return;
      const other = axis === "x" ? "y" : "x";
      if (state[other] === event.target.value) state[other] = state[axis];
      state[axis] = event.target.value;
      if (state.sort !== "name" && !visibleMetrics().includes(state.sort)) {
        state.sort = state.y;
        state.desc = true;
      }
      refresh(); results.querySelector('[data-cx-axis="' + axis + '"]')?.focus({ preventScroll: true });
    });
    switchView(views.includes(state.type) ? state.type : views[0] || "province", options);
    return Object.assign(close,{
      browse(type,metric,category){if(views.includes(type))switchView(type,{metric,category});},
      capture(){return {...state};},
      restore(snapshot){
        if(snapshot && views.includes(snapshot.type) && Object.keys(state).some(key=>state[key]!==snapshot[key])){
          switchView(snapshot.type,snapshot);
        }
      }
    });
  };
  const advisorTopics = [
    {id:"people",name:"人口",topics:["人口流动"],series:{county:["pop","growth","groupedMedianAge","senior65","children","householdSize","sexRatio"],prefecture:["pop","growth","groupedMedianAge","urbanization"],province:["pop","urbanization"]}},
    {id:"economy",name:"经济",series:{city:["gdp","perCapita","disposableIncome"],province:["gdp","officialPerCapita"],economy:["gdp"],countyLedger:["gdp","primaryValue","secondaryValue","tertiaryValue"],countyEconomy:["gdp"]}},
    {id:"industry",name:"产业",series:{economy:["lq_manufacturing","lq_information","lq_finance","production","science","culture","totalJobs"],city:["secondaryShare","tertiaryShare"],province:["secondaryValue","tertiaryValue"],countyLedger:["secondaryValue","tertiaryValue"]}},
    {id:"food",name:"农业",topics:["农业"],series:{economy:["food"],province:["primaryValue","primaryShare"],countyLedger:["primaryValue"]}},
    {id:"energy",name:"能源",series:{facility:["capacityMW"],economy:["electricity"]}},
    {id:"trade",name:"交通与贸易",series:{facility:["passengers","cargoTonnes","movements","cargoWanTonnes","containersWanTEU"],economy:["roadFreight","waterFreight","airFreight"]}},
    {id:"research",name:"科教",topics:["科技","教育","科技教育"],series:{economy:["science","researchers","patents","collegeStudents"],county:["college"]}},
    {id:"health",name:"医疗民生",topics:["医疗","医疗保障","民生"],series:{city:["disposableIncome"],economy:["hospitalBeds","doctors","wage"]}},
    {id:"hazard",name:"防灾水文",topics:["水文","防灾"],series:{facility:["areaKm2"]}},
    {id:"culture",name:"文化",topics:["文化"],series:{economy:["museums","libraryBooks","culture"]}},
    {id:"minerals",name:"矿产",topics:["矿产"],series:{}},
    {id:"belief",name:"宗教场所",topics:["宗教场所"],series:{}},
    {id:"urban",name:"都会与通勤",series:{metro:"*",commute:"*"}},
    {id:"housing",name:"住房与民生",series:{}}
  ];
  const facilityCategories={capacityMW:"电厂",passengers:"民用机场",cargoTonnes:"民用机场",movements:"民用机场",cargoWanTonnes:"港口",containersWanTEU:"港口",areaKm2:"国家公园"};

  window.openCivAdvisors = function(host, options={}) {
    activeViews.get(host)?.();
    const controller=new AbortController();
    activeViews.set(host,()=>controller.abort());
    const listen=(el, type, cb)=>el.addEventListener(type,cb,{signal:controller.signal});
    const sources=dataSources(), themes=window.CIV_THEMES || {};
    const topicSeries = new Map();
    for (const topic of advisorTopics) {
      let sets={...topic.series};
      if(topic.id==="research")sets.research="*";
      if(topic.id==="culture")sets.parkVisits="*";
      if(topic.id==="trade")sets.grid=["airportDistanceKm","portDistanceKm","roadKm","railKm"];
      if(topic.id==="health"){
        const rates=Object.keys(countyHealthFields("county"));
        sets={county:rates,prefecture:rates,province:rates,...sets};
      }
      if(topic.id==="housing"){
        const housingKeys=(type,priority)=>[...new Set([...priority.map(k=>"livelihood_"+k),...Object.keys(livelihoodFields(type))])];
        sets={county:[...housingKeys("county",["marketAnnual2024","reportRentSqm2024","reportSaleSqm2024","incomeAll"]),...Object.keys(housing2010Fields("county"))],
          prefecture:housingKeys("prefecture",["usedMarketSqm","newMarketSqm","prefRentSqm2024","prefSaleSqm2024"])};
      }
      const outputs=window.CIV_SPATIAL_OUTPUT?.layers || [];
      if(topic.id==="food")sets.grid=outputs.filter(m=>!["spatialGDP","spatialNonres"].includes(m.key)).map(m=>m.key);
      if(topic.id==="housing")sets.grid=outputs.filter(m=>m.key==="spatialNonres").map(m=>m.key);
      if(topic.id==="urban"){sets.metro=Object.keys(window.CIV_METROS?.metrics || {});sets.observedMetro=Object.keys(window.CIV_COMMUTING?.zoneMetrics || {population:1,countyCount:1,areaKm2:1,density:1});sets.county=["withinCountyShare",...Object.keys(countyCommuteField()).filter(k=>k.startsWith("commuteSurvey_"))];}
      if(topic.id==="industry"){sets.metro=Object.keys(metroJobFields()).filter(k=>k.includes("LQ"));sets.observedMetro=Object.keys(metroJobFields(true)).filter(k=>k.includes("LQ"));}
      if(topic.id==="economy")sets.grid=outputs.filter(m=>m.key==="spatialGDP").map(m=>m.key);
      if (topic.topics) {
        const extra=Object.entries(themes.metrics || {}).filter(([,m])=>topic.topics.includes(m.topic)).map(([key])=>key);
        const {province=[],...other}=sets;
        const provincial=[...new Set([...extra,...province])];
        sets=topic.id==="people" ? {...other,province:provincial} : {province:provincial,...other};
      }
      const series=[];
      for(const [type,keys] of Object.entries(sets)) {
        const fields=definitions(type);
        const records=recordSet(type);
        for(const key of (keys==="*"?Object.keys(fields):keys)) {
          const metric=fields[key];
          if(!metric) continue;
          const category=type==="facility" ? facilityCategories[key] : "";
          const groups=type==="parkVisits" ? [...new Set(records.map(parkBatch))] : type==="commute"?commuteYears():[category];
          for(const group of groups){
            const rows=type==="parkVisits"?records.filter(r=>parkBatch(r)===group):type==="commute"?commuteRows(group):category ? records.filter(r=>facilityTypes[r.type]===category) : records;
            const observed=type==="commute"?{...metric,year:Number(group),sourceId:window.CIV_COMMUTING.yearSources?.[group]}:metric;
            let valid=0;
            const minRows=type==="parkVisits"?2:1;
            if(!rows.some(row=>metric.read(row)!==null && ++valid===minRows))continue;
            series.push({type,key,metric:observed,rows,total:rows.length,category:group});
          }
        }
      }
      if(series.length) topicSeries.set(topic.id,series);
    }
    const topics=advisorTopics.filter(t=>topicSeries.has(t.id));
    if (!topics.length) {host.textContent="当前数据包没有可比较的专题指标。";return;}
    host.innerHTML='<section class="cx-explorer cx-advisors"><header class="cx-head"><h1>专题顾问</h1><nav class="cx-tabs" aria-label="选择专题">'+topics.map(t=>'<button type="button" data-topic="'+t.id+'">'+html(t.name)+'</button>').join('')+'</nav></header><div class="cx-board"></div></section>';
    const root=host.querySelector(".cx-advisors"), board=root.querySelector(".cx-board");
    const pendingCatalogues=new WeakMap(), cataloguePages=new WeakMap();
    function startCatalogue(panel){
      const setup=pendingCatalogues.get(panel);
      if(setup){pendingCatalogues.delete(panel);setup();}
    }
    function onFirstOpen(panel,setup){
      pendingCatalogues.set(panel,setup);
      panel.ontoggle=()=>{if(panel.open)startCatalogue(panel)};
    }
    const rankPanels=document.createElement("div");
    rankPanels.className="cx-rank-panels";
    let topic=topics[0], idx=0, ascending=false, ranked=[];
    const selected=()=>{
      const series=topicSeries.get(topic.id)[idx];
      if(!series.values){
        series.values=series.rows.map(row=>({row,value:series.metric.read(row)})).filter(item=>item.value!==null);
        series.values.sort((a,b)=>b.value-a.value || a.row.name.localeCompare(b.row.name,"zh-CN") || String(a.row.id).localeCompare(String(b.row.id)));
      }
      return series;
    };
    const rail=window.CIV_RAIL || {};
    let railOrigin=rail.ids?.includes("420000") ? "420000" : rail.ids?.[0], railDirection="out", railIncludeLocal=false;
    function lensKey({type,key,category}) {
      const industry=/^cityIndustry_(\d{4})_(\d+)$/.exec(key);
      if(industry){
        const lens=(type==="province"?"provVA_":"cityVA_")+industry[2];
        return window.CivAtlas.lenses[lens]?.year===Number(industry[1])?lens:null;
      }
      const jobless=/^registeredUnemployment_(cityTotal|cityDistricts)_(\d{4})$/.exec(key);
      if(jobless){
        const lens="registered_"+jobless[1];
        return window.CivAtlas.lenses[lens]?.year===Number(jobless[2])?lens:null;
      }
      if(type==="province" && themes.metrics?.[key])return "theme_"+key;
      if(type==="grid")return key;
      if(type==="county" && key.startsWith("commuteSurvey_"))return "survey2015_"+key.slice("commuteSurvey_".length);
      if(type==="metro" || (type==="commute" && Number(category)===window.CIV_COMMUTING?.year))return type+"_"+key;
      if(type==="countyLedger")return "countyEcon_"+key;
      if(type==="county" && key!=="pop")return key;
      if(type==="facility" && key==="capacityMW")return "plantMW";
      if(type==="economy" && key==="gdp")return "gdp";
      return "";
    }

    function render(topicChanged = true) {
      const series=topicSeries.get(topic.id);
      const {type,key,metric,values,total,category}=selected();
      root.querySelectorAll("[data-topic]").forEach(btn=>btn.setAttribute("aria-pressed",String(btn.dataset.topic===topic.id)));
      ranked=ascending ? [...values].reverse().slice(0,12) : values.slice(0,12);
      const med=(values[Math.floor((values.length-1)/2)].value+values[Math.floor(values.length/2)].value)/2;
      const maximum=Math.max(...ranked.map(v=>Math.abs(v.value)));
      const years=[...new Set(values.map(v=>v.row.year || (["county","prefecture"].includes(type)?2020:null)).filter(Boolean))].sort((a,b)=>a-b);
      const year=metric.period || metric.year || (years.length>1 ? years[0]+'–'+years[years.length-1] : years[0]) || (type==="economy" ? window.CIV_ECONOMY?.year : "");
      const isCensus=type==="county" || type==="prefecture";
      const date=(key==="growth" && isCensus) ? "2010—2020" : key==="pop2010" && isCensus ? "2010" : year;
      const lens=lensKey(selected());
      const description=metric.description || (type==="facility"?"仅比较目录中有该项观测的设施。":dataNote(type));
      const refs=metric.sourceId ? [metric.sourceId] : [...new Set(values.slice(0,12).concat(ranked).flatMap(({row})=>[...(row.sources || []),row.sourceId,row.url].filter(Boolean)))];
      refs.push(...(metric.sources || []));
      if(metric.recordSources)refs.push(...ranked.flatMap(({row})=>metric.recordSources(row)));
      if(type==="economy")refs.push("urban-yearbook-2019","urban-tables-2019");
      const links=sourceLinks({sources:refs},sources);
      rankPanels.innerHTML='<section class="cx-card"><div class="cx-card-title">'+icon("list")+'<h2>'+html(metric.name)+'</h2></div>'+
        '<div class="cx-ad-controls"><label class="cx-axis">指标<select data-series>'+series.map((s,i)=>'<option value="'+i+'" '+(idx===i?'selected':'')+'>'+html([viewNames[s.type],["parkVisits","commute"].includes(s.type)?s.category:"",s.metric.name].filter(Boolean).join(" · "))+'</option>').join("")+'</select></label>'+
        '<label class="cx-axis">排序<select data-direction><option value="desc">从高到低</option><option value="asc" '+(ascending?'selected':'')+'>从低到高</option></select></label></div>'+
        '<ol class="cx-ad-ranks">'+ranked.map(({row,value},i)=>'<li><button type="button" data-rank="'+i+'" title="在地图上查看'+html(row.name)+'"><small>'+(i+1)+'</small><span>'+html(row.name)+'</span><span class="cx-bar" aria-hidden="true"><i class="'+(value<0?'negative':'')+'" style="width:'+(maximum?100*Math.abs(value)/maximum:0)+'%"></i></span><b>'+format(value)+' '+html(metric.unit)+'</b></button></li>').join("")+'</ol></section>'+
        '<section class="cx-card"><div class="cx-card-title">'+icon("scatter")+'<h2>统计口径</h2></div><dl class="cx-ad-meta">'+
        '<dt>范围</dt><dd>'+html(type==="commute"?viewNames[type]:category || viewNames[type])+'</dd><dt>有效记录</dt><dd>'+format(values.length)+' / '+format(total)+'</dd>'+
        (date?'<dt>年份</dt><dd>'+html(date)+'</dd>':'')+'<dt>中位数</dt><dd>'+format(med)+' '+html(metric.unit)+'</dd>'+
        (type==="province" && themes.national?.[key]!=null ? '<dt>'+html(metric.nationalLabel || '全国公布值')+'</dt><dd>'+format(themes.national[key])+' '+html(metric.unit)+'</dd>' : '')+
        '</dl><p class="cx-note">'+html(description)+'</p><div class="cx-ad-actions"><button class="cx-action" type="button" data-browse>比较全部记录</button>'+(type==="countyLedger"?'<button class="cx-action" type="button" data-ad-census>对照七普人口</button>':'')+((options.onLens && window.CivAtlas?.lenses?.[lens]) ? '<button class="cx-action" type="button" data-ad-lens>地图视角</button>':'')+'</div>'+
        (links.length ? '<div class="cx-advisor-source">'+links.slice(0,4).map(l=>'<a target="_blank" rel="noopener noreferrer" href="'+html(l.url)+'">'+html(l.name)+'</a>').join("")+'</div>':'')+'</section>';
      if(!topicChanged)return;
      board.replaceChildren(rankPanels);
      if(topic.id==="energy") fuelMix();
      if(topic.id==="people" && themes.migration) migrationFlows();
      if(topic.id==="housing" && window.CIV_LIVELIHOOD) livelihoodHistory();
      if(topic.id==="housing" && window.CIV_LIVELIHOOD?.rentBands) rentDistributions();
      if(["housing","health"].includes(topic.id) && window.CIV_HOUSING_STOCK?.rows?.length) historicHousing();
      if(topic.id==="health" && window.CIV_COUNTY_HEALTH?.under5Reference?.byCode) childMortalityReference();
      if(topic.id==="industry" && window.CIV_CITY_INDUSTRIES?.rows?.length) cityCatalogue("industry");
      if(topic.id==="health" && window.CIV_REGISTERED_UNEMPLOYMENT?.cities?.length) cityCatalogue("unemployment");
      if(topic.id==="urban" && window.CIV_COMMUTING?.counties?.length) localCommutes();
      if(topic.id==="culture" && themes.museums) museumCatalog();
      if(topic.id==="trade") {
        if(window.CIV_TRADE_VALUE)tradeValues();
        if(window.CIV_FREIGHT_MODES)freightModes();
        if(rail.matrix?.length)railFlows();
        if(window.CIV_FACILITIES?.routes?.length)airLinks();
      }
      if(topic.id==="research" && themes.colleges) schoolCatalog();
      if(topic.id==="hazard" && themes.events?.length) eventCatalog();
    }
    const regionNames=new Map(recordSet("province").map(row=>[String(row.id),row.name]));
    for(const [id,label] of [["710000","台湾"],["810000","香港"],["820000","澳门"]])if(!regionNames.has(id))regionNames.set(id,label);
    function provinceButton(id,name) {
      const label=html(name || regionNames.get(String(id)) || id || "—");
      return id?'<button type="button" class="cx-name" data-ad-province="'+html(id)+'">'+label+'</button>':label;
    }
    function cityCatalogue(kind){
      const industry=kind==="industry",data=industry?window.CIV_CITY_INDUSTRIES:window.CIV_REGISTERED_UNEMPLOYMENT;
      const rows=industry?data.rows:data.cities,years=[...data.years].sort((a,b)=>b-a);
      const choicesFor=(y,subset=rows)=>{
        if(!industry)return Object.entries(data.metrics).map(([key,m])=>[key,m.name || m.label]);
        const available=[...new Set(subset.filter(r=>r.values[y]).flatMap(r=>industryNames(data,y,r)))];
        return [["total","全部部门合计"],...available.map((label,i)=>[String(i),label])];
      };
      let choices=choicesFor(years[0]);
      const option=(value,label)=>'<option value="'+html(value)+'">'+html(label)+'</option>';
      const provinceIds=[...new Set(rows.map(r=>String(r.provinceId || "")).filter(Boolean))].sort();
      const title=industry?"地区分行业增加值":"各城市城镇登记失业人员";
      const studyYears=industry?years.filter(y=>rows.some(r=>r.level==="prefecture" && r.values[y])):[];
      const levelNames={studyCities:"城市原表 · 大陆全部研究地区",prefecture:"地级单位",researchRegion:"原表分区与合并地区",municipality:"直辖市全域",province:"省级地区（含直辖市）",economy:"港澳台经济体"};
      const levelKeys=industry?Object.keys(levelNames).filter(k=>k==="studyCities"?studyYears.length:rows.some(r=>r.level===k)):[];
      const levelSelect=industry?'<label class="cx-axis">比较范围<select data-city-level>'+levelKeys.map(k=>option(k,levelNames[k])).join("")+'</select></label>':"";
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog" data-city-catalogue="'+kind+'"><summary>'+title+' · '+format(rows.length)+' 个原表地区</summary><div class="cx-ad-controls">'+levelSelect+'<label class="cx-axis">年份<select data-city-year>'+years.map(y=>option(y,y)).join("")+'</select></label><label class="cx-axis">'+(industry?"行业":"统计范围")+'<select data-city-measure>'+choices.map(([k,v])=>option(k,v)).join("")+'</select></label><label class="cx-axis">省份<select data-city-province>'+option("","全部省份")+provinceIds.map(id=>option(id,regionNames.get(id)||id)).join("")+'</select></label><label class="cx-search">'+icon("search")+'<input type="search" placeholder="原地区名称或代码" aria-label="搜索'+title+'地区"></label></div><p class="cx-note"></p><div class="cx-table-scroll" data-city-ranking></div><nav class="cx-pager" aria-label="原表地区排行分页"></nav><h3>'+ (industry?"查看一个地区的全部行业":"查看一个城市的历年登记人数")+'</h3><label class="cx-axis">原表地区<select data-city-pick></select></label><div class="cx-table-scroll" data-city-detail></div></details>');
      const panel=board.lastElementChild,level=panel.querySelector("[data-city-level]"),year=panel.querySelector("[data-city-year]"),measure=panel.querySelector("[data-city-measure]"),province=panel.querySelector("[data-city-province]"),city=panel.querySelector("[data-city-pick]"),search=panel.querySelector("input");
      const source=(obs)=>sourceMarkup({sources:industry?data.sources:[obs?.sourceId].filter(Boolean)},data.sources);
      const linkedName=r=>{
        if(industry && ["province","municipality","economy"].includes(r.level))return provinceButton(r.provinceId,r.name);
        const id=industry?r.linkedId:r.censusId;
        return id && window.CivAtlas.row("prefecture",String(id))?'<button type="button" class="cx-name" data-ad-prefecture="'+html(id)+'">'+html(r.name)+'</button>':html(r.name);
      };
      const fmt=n=>(industry?monetaryAmount:format)(numeric(n));
      const inLevel=r=>!level || r.level===level.value || (level.value==="province" && r.level==="municipality") ||
        (level.value==="studyCities" && ["prefecture","municipality","researchRegion"].includes(r.level));
      let eligible=[];
      function detail(){
        const row=eligible[Number(city.value)],box=panel.querySelector("[data-city-detail]");
        if(!row){box.innerHTML="";return;}
        if(industry){
          const values=row.values[year.value],components=row.components?.[year.value];
          const names=industryNames(data,year.value,row),indices=names.map((_,i)=>i).sort((a,b)=>(numeric(values[b])??-Infinity)-(numeric(values[a])??-Infinity));
          const componentNames=data.componentNamesByYear?.[year.value] || data.componentNames;
          const headings=["增加值合计",...(components?componentNames:[])].map(name=>'<th>'+html(name)+'（'+html(data.unit)+'）</th>').join("");
          const linkNote=row.linkNote?'<p class="cx-note">'+html(row.linkNote)+' '+sourceMarkup({sources:[row.linkSource]},data.sources)+'</p>':"";
          box.innerHTML=linkNote+'<table><thead><tr><th>行业</th>'+headings+'</tr></thead><tbody>'+indices.map(i=>'<tr><th scope="row">'+html(names[i])+'</th><td>'+fmt(values[i])+'</td>'+(components?components.map(column=>'<td>'+fmt(column?.[i])+'</td>').join(""):'')+'</tr>').join("")+'</tbody></table>';
        }else{
          const observations=[...row.observations].sort((a,b)=>b.year-a.year);
          box.innerHTML='<table><thead><tr><th>年份</th>'+choices.map(([,label])=>'<th>'+html(label)+'（人）</th>').join("")+'<th>来源</th></tr></thead><tbody>'+observations.map(obs=>'<tr><th scope="row">'+html(obs.year)+'</th>'+choices.map(([key])=>'<td>'+fmt(obs[key])+'</td>').join("")+'<td>'+source(obs)+'</td></tr>').join("")+'</tbody></table>';
        }
      }
      function show(page=0){
        const selected=eligible[Number(city.value)]?.id,k=measure.value,y=year.value,term=searchable(search.value);
        const observations=new Map();
        eligible=rows.filter(r=>{
          if(!inLevel(r))return false;
          if(province.value && String(r.provinceId)!==province.value)return false;
          if(term && !searchable([r.name,r.id,regionNames.get(String(r.provinceId))].join(" ")).includes(term))return false;
          const obs=industry?r.values[y]:r.observations.find(o=>String(o.year)===y);
          if(!obs)return false;
          observations.set(r,obs);return true;
        });
        const ranked=eligible.map(row=>{
          const obs=observations.get(row),sector=industry && k!=="total"?industryNames(data,y,row).indexOf(choices[Number(k)+1][1]):-1;
          const value=industry?(k==="total"?row.totals[y]:obs[sector]):obs[k];
          return {row,obs,value:numeric(value)};
        }).filter(r=>r.value!==null).sort((a,b)=>b.value-a.value || a.row.name.localeCompare(b.row.name,"zh-CN"));
        const unit=industry?data.unit:"人",label=choices.find(([key])=>key===k)[1];
        const notes=industry?data.methodology:(data.methodology || "按城市年鉴公布的全市或市辖区范围展示城镇登记失业人数。各年覆盖城市和缺报项目见原表。");
        const refs=industry?industrySources(data,y):[...new Set(ranked.map(v=>v.obs.sourceId).filter(Boolean))];
        panel.querySelector(".cx-note").innerHTML=html(y+" 年，"+label+"有值 "+format(ranked.length)+" 个原表地区。 "+notes)+" "+sourceMarkup({sources:refs},data.sources);
        panel.querySelector("[data-city-ranking]").innerHTML=ranked.length?'<table><thead><tr><th>排名</th><th>原地区名称</th><th>省份</th><th>'+html(label)+'（'+html(unit)+'）</th></tr></thead><tbody>'+ranked.slice(page*60,(page+1)*60).map(({row,value},i)=>'<tr><td>'+format(page*60+i+1)+'</td><th scope="row">'+linkedName(row)+'</th><td>'+html(regionNames.get(String(row.provinceId))||row.provinceId||"—")+'</td><td>'+fmt(value)+'</td></tr>').join("")+'</tbody></table>':'<p class="cx-empty">当前条件下没有已公布数值的记录。</p>';
        catalogPager(panel,ranked.length,page,show);
        city.innerHTML=eligible.map((r,i)=>option(i,r.name+" · "+r.id)).join("");
        const keep=eligible.findIndex(r=>r.id===selected);
        if(keep>=0)city.value=String(keep);
        detail();
      }
      function selectYear(){
        const label=measure.selectedOptions[0]?.textContent;
        choices=choicesFor(year.value,rows.filter(inLevel));
        measure.innerHTML=choices.map(([k,v])=>option(k,v)).join("");
        const prior=choices.find(([,v])=>v===label);
        if(prior)measure.value=prior[0];
        show();
      }
      function selectLevel(){
        const previous=year.value,subset=rows.filter(r=>r.level===level.value);
        const available=level.value==="studyCities"?studyYears:years.filter(y=>subset.some(r=>r.values[y]));
        year.innerHTML=available.map(y=>option(y,y)).join("");
        if(available.map(String).includes(previous))year.value=previous;
        province.value="";selectYear();
      }
      if(level){level.onchange=selectLevel;selectLevel();}
      onFirstOpen(panel,show);year.onchange=selectYear;measure.onchange=province.onchange=()=>show();search.oninput=()=>show();city.onchange=detail;
    }
    function localCommutes(){
      const local=window.CIV_COMMUTING, counties=local.counties||[], towns=local.towns||[];
      const lookup=new Map(recordSet("county").map(r=>[String(r.id),r.name]));
      const countyIndex=new Map(counties.map(r=>[String(r.id),r])),townIndex=new Map(towns.map(r=>[String(r.id),r]));
      const surveyRows=local.surveyCounties || [], surveyIndex=new Map(surveyRows.map(r=>[String(r.id),r]));
      function countyOf(row){return row?.censusId&&lookup.has(String(row.censusId))?String(row.censusId):null;}
      function rowName(row,original){
        if(!row)return html(original || "—");
        const cid=countyOf(row), txt=html(row.name || original || row.id);
        return cid?'<button type="button" class="cx-name" data-local-county="'+html(cid)+'" title="定位到所属普查县">'+txt+'</button>':txt;
      }
      function areaLabel(row){return [regionNames.get(String(row.provinceId)),row.countyId?countyIndex.get(String(row.countyId))?.name:""].filter(Boolean).join(" · ");}
      if(surveyRows.length){
        board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>2015 年通勤调查 · 时长与出行方式</summary><div class="cx-ad-controls"><label class="cx-search">'+icon("search")+'<input type="search" placeholder="查找居住地或调查编码" aria-label="检索通勤调查地区"></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div><nav class="cx-pager" aria-label="调查地区分页"></nav><div class="cx-members"></div></details>');
        const cat=board.lastElementChild, search=cat.querySelector("input"), breakdown=cat.querySelector(".cx-members");
        function showModes(row){
          breakdown.dataset.record=row?.id ?? "";
          if(!row){breakdown.innerHTML="";return;}
          breakdown.innerHTML='<p><strong>'+html(row.name || row.id)+'</strong> · 通勤方式</p><div class="cx-table-scroll"><table><thead><tr><th scope="col">方式</th><th scope="col">样本人数</th><th scope="col">占有效方式样本</th></tr></thead><tbody>'+(local.surveyModeNames || []).map((n,i)=>'<tr><th scope="row">'+html(n)+'</th><td>'+format(numeric(row.modeCounts?.[i]))+'</td><td>'+format(numeric(row.modeShares?.[i]))+'%</td></tr>').join("")+'</tbody></table></div>';
        }
        function showSurvey(page=0){
          const term=searchable(search.value), rows=surveyRows.filter(r=>!term||searchable([r.id,r.name,regionNames.get(String(r.provinceId))].join(" ")).includes(term)).sort((a,b)=>b.surveyWorkers-a.surveyWorkers);
          cat.querySelector(".cx-note").innerHTML=html("表内为调查有效样本的时长和方式，未加个体权重。无法与普查县核对的原始调查单元保留代码。当前 "+format(rows.length)+" 个地区编码。")+sourceMarkup({sourceId:local.surveySourceId},sources);
          cat.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">居住地</th><th scope="col">有效通勤样本</th><th scope="col">平均时长（分钟）</th><th scope="col">中位时长（分钟）</th><th scope="col">45 分钟内（%）</th><th scope="col">明细</th></tr></thead><tbody>'+rows.slice(page*60,(page+1)*60).map(r=>'<tr><th scope="row">'+rowName(r)+'</th><td>'+format(numeric(r.surveyWorkers))+'</td><td>'+format(numeric(r.commuteMinutes))+'</td><td>'+format(numeric(r.medianMinutes))+'</td><td>'+format(numeric(r.within45Share))+'</td><td><button type="button" class="cx-name" data-survey-mode="'+html(r.id)+'">查看方式</button></td></tr>').join("")+'</tbody></table>';
          catalogPager(cat,rows.length,page,showSurvey);showModes(rows[page*60]);
        }
        cat.addEventListener("click",e=>{const b=e.target.closest("[data-survey-mode]");if(b)showModes(surveyIndex.get(b.dataset.surveyMode));});
        onFirstOpen(cat,showSurvey);search.oninput=()=>showSurvey();
      }
      if(local.zones?.length){
        const zones=local.zones,byId=new Map(zones.map(r=>[String(r.id),r]));
        board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>2017 年实测通勤联系划分的县域组合 · '+format(zones.length)+' 个</summary><div class="cx-ad-controls"><label class="cx-axis">范围<select data-job-zones><option value="metro">符合研究都市区标准</option><option value="multi">全部多县组</option><option value="all">全部已分组区域</option></select></label><label class="cx-search">'+icon("search")+'<input type="search" placeholder="搜索组名、县名或代码" aria-label="搜索县域通勤组"></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div><nav class="cx-pager" aria-label="县域通勤组分页"></nav><div class="cx-members"></div></details>');
        const el=board.lastElementChild,filter=el.querySelector("select"),query=el.querySelector("input"), members=el.querySelector(".cx-members");
        function showZone(r){
          members.dataset.record=r?.id ?? "";
          if(!r){members.innerHTML="";return;}
          members.innerHTML='<p><strong>'+html(r.name)+'</strong> · 成员县</p><div>'+r.countyIds.map(id=>rowName(countyIndex.get(String(id)),id)).join("、")+'</div>';
        }
        function showZones(page=0){
          const term=searchable(query.value);
          const rows=zones.filter(r=>(filter.value!=="metro" || r.isMetro) && (filter.value!=="multi" || r.countyCount>1) &&
            (!term || searchable([r.id,r.name,...r.countyIds.map(id=>[id,countyIndex.get(String(id))?.name].join(" "))].join(" ")).includes(term)))
            .sort((a,b)=>(numeric(b.population)??-1)-(numeric(a.population)??-1));
          el.querySelector(".cx-note").innerHTML=html((local.zoneMethodology || "研究以 10% 通勤联系阈值聚合地区，依据人口与密度筛选都市区。")+" 当前 "+format(rows.length)+" 个组合。")+sourceMarkup({sourceId:zones[0].sourceId},sources);
          el.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">通勤组</th><th scope="col">成员县</th><th scope="col">人口（人）</th><th scope="col">面积（km²）</th><th scope="col">人口密度（人/km²）</th></tr></thead><tbody>'+rows.slice(page*60,(page+1)*60).map(r=>'<tr><th scope="row"><button type="button" class="cx-name" data-zone-members="'+html(r.id)+'">'+html(r.name)+'</button></th><td>'+format(numeric(r.countyCount))+'</td><td>'+format(numeric(r.population))+'</td><td>'+format(numeric(r.areaKm2))+'</td><td>'+format(numeric(r.density))+'</td></tr>').join("")+'</tbody></table>';
          catalogPager(el,rows.length,page,showZones);showZone(rows[page*60]);
        }
        el.addEventListener("click",e=>{const b=e.target.closest("[data-zone-members]");if(b)showZone(byId.get(b.dataset.zoneMembers));});
        onFirstOpen(el,showZones);filter.onchange=()=>showZones();query.oninput=()=>showZones();
      }
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>2017 年县乡本地就业比重 · '+format(counties.length)+' 个县级、'+format(towns.length)+' 个乡镇级地区</summary><div class="cx-ad-controls"><label class="cx-axis">层级<select data-job-level><option value="county">县级</option>'+(towns.length?'<option value="town">乡镇级</option>':'')+'</select></label><label class="cx-search">'+icon("search")+'<input type="search" placeholder="搜索地区名称或代码" aria-label="检索县乡本地就业"></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div><nav class="cx-pager" aria-label="县乡就业分页"></nav></details>');
      const cat=board.lastElementChild,level=cat.querySelector("select"),query=cat.querySelector("input");
      function show(page=0){
        const isTown=level.value==="town", field=isTown?"withinTownShare":"withinCountyShare", term=searchable(query.value);
        const rows=(isTown?towns:counties).filter(r=>numeric(r[field])!==null && (!term||searchable([r.name,r.id,areaLabel(r)].join(" ")).includes(term))).sort((a,b)=>b[field]-a[field]);
        cat.querySelector(".cx-note").innerHTML=html("在本地区居住、且可识别居住地与工作地的百度样本中，在本地就业者所占比例。当前 "+format(rows.length)+" 条观测。")+sourceMarkup({sourceId:"commuting-2017-local"},sources);
        cat.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">调查地区</th><th scope="col">所在地区</th><th scope="col">本地就业比重</th></tr></thead><tbody>'+rows.slice(page*60,(page+1)*60).map(r=>'<tr><th scope="row">'+rowName(r)+'</th><td>'+html(areaLabel(r))+'</td><td>'+format(numeric(r[field]))+'%</td></tr>').join("")+'</tbody></table>';
        catalogPager(cat,rows.length,page,show);
      }
      onFirstOpen(cat,show);level.onchange=()=>show();query.oninput=()=>show();
      if(!local.countyFlows?.length && !local.townFlows?.length)return;
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>居住地至工作地样本 · 县与乡镇</summary><div class="cx-ad-controls"><label class="cx-axis">起讫资料<select data-job-flow>'+(local.townFlows?.length?'<option value="town">2017 百度 · 乡镇对</option>':'')+(local.countyFlows?.length?'<option value="county">2017 百度 · 县对</option>':'')+(local.surveyFlows?.length?'<option value="survey">2015 调查 · 县编码对</option>':'')+'</select></label><label class="cx-axis"><input type="checkbox" data-job-local>含同地记录</label><label class="cx-search">'+icon("search")+'<input type="search" placeholder="搜索任一端的地区或代码" aria-label="检索通勤起讫地"></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div><nav class="cx-pager" aria-label="通勤起讫分页"></nav></details>');
      const flows=board.lastElementChild,selector=flows.querySelector("select"),search=flows.querySelector("input[type=search]"),include=flows.querySelector("input[type=checkbox]");
      function showOD(page=0){
        const county=selector.value==="county", survey=selector.value==="survey", all=survey?local.surveyFlows:county?local.countyFlows:local.townFlows,index=survey?surveyIndex:county?countyIndex:townIndex;
        const countKey=survey?"sample":"commuters2017";
        const term=searchable(search.value);
        const rows=all.filter(r=>{
          if(!include.checked && String(r.from)===String(r.to))return false;
          if(!term)return true;
          const a=index.get(String(r.from)),b=index.get(String(r.to));
          return searchable([r.from,r.to,a?.name,b?.name,a&&areaLabel(a),b&&areaLabel(b)].join(" ")).includes(term);
        }).sort((a,b)=>(numeric(b[countKey])??-1)-(numeric(a[countKey])??-1));
        const note=survey?"2015 年按有居住地与工作地编码的原始调查样本汇总，未加权。":"2017 年百度样本与 2015 年调查对照列分别列示。";
        flows.querySelector(".cx-note").innerHTML=html("共有 "+format(all.length)+" 条"+(county||survey?"县":"乡镇")+"对样本，当前显示 "+format(rows.length)+" 条。方向为居住地至工作地。"+note)+sourceMarkup({sourceId:survey?local.surveySourceId:"commuting-2017-local"},sources);
        flows.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">居住地</th><th scope="col">工作地</th><th scope="col">'+(survey?"2015 年调查样本（人）":"2017 年百度样本（人）")+'</th>'+(county?'<th scope="col">2015 年调查样本</th><th scope="col">2015 年按原权重加权的调查样本</th>':'')+'</tr></thead><tbody>'+rows.slice(page*60,(page+1)*60).map(r=>'<tr><th scope="row">'+rowName(index.get(String(r.from)),r.from)+'</th><td>'+rowName(index.get(String(r.to)),r.to)+'</td><td>'+format(numeric(r[countKey]))+'</td>'+(county?'<td>'+format(numeric(r.survey2015))+'</td><td>'+format(numeric(r.surveyWeighted2015))+'</td>':'')+'</tr>').join("")+'</tbody></table>';
        catalogPager(flows,rows.length,page,showOD);
      }
      onFirstOpen(flows,showOD);selector.onchange=()=>showOD();include.onchange=()=>showOD();search.oninput=()=>showOD();
    }
    function livelihoodHistory(){
      const data=window.CIV_LIVELIHOOD, sets=[["county",data.rows||[],data.metrics||{}],["prefecture",data.prefectures||[],data.prefectureMetrics||{}]];
      const all=sets.flatMap(([type,rows,metrics])=>rows.filter(r=>Object.keys(r.history || {}).some(k=>r.history[k]?.length)).map(row=>({type,row,metrics})));
      if(!all.length)return;
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>住房与民生历史观测</summary><div class="cx-ad-controls"><label class="cx-search">'+icon("search")+'<input type="search" placeholder="查找地区或代码" aria-label="搜索民生历史地区"></label><label class="cx-axis">地区<select data-history-place></select></label><label class="cx-axis">指标<select data-history-metric></select></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div></details>');
      const cat=board.lastElementChild,input=cat.querySelector("input"),place=cat.querySelector("[data-history-place]"),indicator=cat.querySelector("[data-history-metric]");
      let regions=[];
      function choosePlaces(){
        const term=searchable(input.value);
        regions=all.filter(({row})=>searchable([row.name,row.id,regionNames.get(String(row.provinceId))].join(" ")).includes(term));
        place.innerHTML=regions.map(({row},i)=>'<option value="'+i+'">'+html([regionNames.get(String(row.provinceId)),row.name].filter(Boolean).join(" · "))+'</option>').join("");chooseMetric();
      }
      function chooseMetric(){
        const record=regions[Number(place.value)];
        const keys=Object.keys(record?.row.history || {}).filter(k=>record.row.history[k]?.length);
        indicator.innerHTML=keys.map(k=>'<option value="'+html(k)+'">'+html(record.metrics[k]?.name || record.metrics[k]?.label || k)+'</option>').join("");show();
      }
      function show(){
        const record=regions[Number(place.value)],key=indicator.value;
        const rows=(record?.row.history[key] || []).filter(v=>numeric(v[1])!==null).slice().sort((a,b)=>String(b[0]).localeCompare(String(a[0])));
        const metric=record?.metrics[key] || {};
        cat.querySelector(".cx-note").innerHTML=html(metric.description || (record?"各期观测沿用来源公布口径。":"没有匹配的地区。"))+sourceMarkup({sources:[...livelihoodSource(record?.row,key),metric.sourceId].filter(Boolean)},sources);
        cat.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">观测期</th><th scope="col">观测值（'+html(metric.unit || "原表单位")+'）</th></tr></thead><tbody>'+rows.map(([period,v])=>'<tr><th scope="row">'+html(period)+'</th><td>'+format(numeric(v))+'</td></tr>').join("")+'</tbody></table>';
      }
      onFirstOpen(cat,choosePlaces);input.oninput=choosePlaces;place.onchange=chooseMetric;indicator.onchange=show;
    }
    function rentDistributions(){
      const data=window.CIV_LIVELIHOOD, rows=data.rows.filter(r=>r.rentDistributions);
      if(!rows.length)return;
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>上海各区租房户实付月租分布</summary><div class="cx-ad-controls"><label class="cx-axis">区县<select data-rent-district>'+rows.map((r,i)=>'<option value="'+i+'">'+html(r.name)+'</option>').join("")+'</select></label><label class="cx-axis">普查年份<select data-rent-year></select></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div></details>');
      const panel=board.lastElementChild,district=panel.querySelector("[data-rent-district]"),year=panel.querySelector("[data-rent-year]");
      function show(){
        const row=rows[Number(district.value)],obs=row.rentDistributions[year.value],labels=data.rentBands[year.value].labels;
        const names=(obs.sourceNames || []).join("、"),median=labels[obs.medianBand];
        panel.querySelector(".cx-note").innerHTML=html("原表地区："+names+"。租房户长表样本 "+format(obs.households)+" 户，中位家庭所在月租档为"+median+"。各普查年份采用原表分档。")+sourceMarkup({sources:["livelihood-sh-rent-"+year.value]},data.sources);
        panel.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">实付月租档</th><th scope="col">家庭户数</th><th scope="col">样本占比</th></tr></thead><tbody>'+labels.map((label,i)=>'<tr><th scope="row">'+html(label)+'</th><td>'+format(numeric(obs.counts[i]))+'</td><td>'+format(obs.households>0?100*obs.counts[i]/obs.households:null)+' %</td></tr>').join("")+'</tbody></table>';
      }
      function selectDistrict(){
        const previous=year.value,years=Object.keys(rows[Number(district.value)].rentDistributions).sort((a,b)=>b-a);
        year.innerHTML=years.map(y=>'<option>'+html(y)+'</option>').join("");
        if(years.includes(previous))year.value=previous;
        show();
      }
      onFirstOpen(panel,selectDistrict);district.onchange=selectDistrict;year.onchange=show;
    }
    function historicHousing(){
      const data=window.CIV_HOUSING_STOCK, health=window.CIV_COUNTY_HEALTH;
      const names={county:"县级",prefecture:"地级",province:"省级"};
      const rateOptions=Object.entries(health?.metrics || {}).filter(([,m])=>m.year===2010);
      const options=(entries,prefix="")=>entries.map(([k,m])=>'<option value="'+html(prefix+k)+'">'+html(m.name || m.label)+'</option>').join("");
      const title=health?"2010 年原行政区住房与人口变动名录":"2010 年原行政区住房名录";
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>'+title+' · '+format(data.rows.length)+' 个地区</summary><div class="cx-ad-controls"><label class="cx-axis">层级<select data-housing-level>'+Object.entries(names).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join("")+'</select></label><label class="cx-axis">指标<select data-housing-indicator><optgroup label="住房">'+options(Object.entries(data.metrics))+'</optgroup>'+(rateOptions.length?'<optgroup label="人口变动">'+options(rateOptions,"health_")+'</optgroup>':'')+'</select></label><label class="cx-search">'+icon("search")+'<input type="search" aria-label="检索2010年原行政区" placeholder="地区名称、省份或代码"></label><label class="cx-axis"><input type="checkbox" data-housing-unlinked>仅看未匹配七普地区</label></div><p class="cx-note"></p><div class="cx-table-scroll"></div><nav class="cx-pager" aria-label="2010年原行政区分页"></nav></details>');
      const el=board.lastElementChild,level=el.querySelector("[data-housing-level]"),metric=el.querySelector("[data-housing-indicator]"),query=el.querySelector("input[type=search]"),unlinked=el.querySelector("[data-housing-unlinked]");
      if(topic.id==="health" && health?.metrics.crudeDeath2010)metric.value="health_crudeDeath2010";
      function show(page=0){
        const isRate=metric.value.startsWith("health_"), source=isRate?health:data;
        const k=isRate?metric.value.slice(7):metric.value,m=source.metrics[k],term=searchable(query.value);
        const death=level.value==="county" && !isRate ? health?.metrics.crudeDeath2010 : null;
        const rows=source.rows.filter(r=>r.level===level.value && (!unlinked.checked || !r.linked2020Id) && (!term || searchable([r.name,r.id,regionNames.get(String(r.provinceId))].join(" ")).includes(term)))
          .sort((a,b)=>(numeric(b[k])??-Infinity)-(numeric(a[k])??-Infinity));
        const notes=["按 2010 年原代码和名称检索。可匹配的地区提供七普地图入口。当前 "+format(rows.length)+" 条。",m.period,m.note,death?.period,death?.note].filter(Boolean);
        el.querySelector(".cx-note").innerHTML=html(notes.join(" "))+sourceMarkup({sources:[...source.sources,...(death?health.sources:[])]},sources);
        el.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">原地区名称</th><th scope="col">2010 代码</th><th scope="col">省份</th><th scope="col">'+html(m.name || m.label)+'（'+html(m.unit)+'）</th>'+(death?'<th scope="col">'+html(death.name)+'（'+html(death.unit)+'）</th>':'')+'<th scope="col">七普匹配</th></tr></thead><tbody>'+rows.slice(page*60,(page+1)*60).map(r=>'<tr><th scope="row">'+html(r.name)+'</th><td>'+html(r.id)+'</td><td>'+html(regionNames.get(String(r.provinceId)) || r.provinceId)+'</td><td>'+format(numeric(r[k]))+'</td>'+(death?'<td>'+format(numeric(health.byId[r.id]?.crudeDeath2010))+'</td>':'')+'<td>'+(r.linked2020Id?'<button type="button" class="cx-name" data-old-housing="'+html(r.linked2020Id)+'" data-level="'+html(r.level)+'">查看地区</button>':'未匹配')+'</td></tr>').join("")+'</tbody></table>';
        catalogPager(el,rows.length,page,show);
      }
      onFirstOpen(el,show);level.onchange=()=>show();metric.onchange=()=>show();query.oninput=()=>show();unlinked.onchange=()=>show();
    }
    function childMortalityReference(){
      const ref=window.CIV_COUNTY_HEALTH.under5Reference,entries=Object.entries(ref.byCode);
      const base=webURL(ref.url);
      if(!base)return;
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>县级五岁以下儿童死亡率原表 · '+format(entries.length)+' 个历史代码</summary><div class="cx-ad-controls"><label class="cx-search">'+icon("search")+'<input type="search" inputmode="numeric" maxlength="6" aria-label="查找2012年县级代码" placeholder="输入2012年县级代码"></label></div><p class="cx-note">'+html(ref.note)+'</p><div class="cx-table-scroll"></div><nav class="cx-pager" aria-label="县级代码分页"></nav></details>');
      const panel=board.lastElementChild,query=panel.querySelector("input");
      function show(page=0){
        const term=query.value.trim(),matches=entries.filter(([code])=>code.startsWith(term));
        panel.querySelector(".cx-table-scroll").innerHTML=matches.length?'<table><thead><tr><th>2012 年县级代码</th><th>论文附表</th></tr></thead><tbody>'+matches.slice(page*60,(page+1)*60).map(([code,number])=>'<tr><th scope="row">'+html(code)+'</th><td><a target="_blank" rel="noopener noreferrer" href="'+html(base+"#page="+number)+'">联网查看第 '+html(number)+' 页</a></td></tr>').join("")+'</tbody></table>':'<p class="cx-empty">没有匹配的历史行政代码。</p>';
        catalogPager(panel,matches.length,page,show);
      }
      onFirstOpen(panel,show);query.oninput=()=>show();
    }
    function freightModes(){
      const data=window.CIV_FREIGHT_MODES;
      const years=Object.keys(data.annual || {}).sort((a,b)=>b-a);
      const metrics=Object.entries(data.metrics || {});
      if(years.length && metrics.length){
        board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>分省分运输方式货运量与周转量</summary><div class="cx-ad-controls"><label class="cx-axis">年份<select data-freight-year>'+years.map(y=>'<option>'+html(y)+'</option>').join("")+'</select></label><label class="cx-axis">指标<select data-freight-metric>'+metrics.map(([k,m])=>'<option value="'+html(k)+'">'+html(m.name || m.label)+'</option>').join("")+'</select></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div></details>');
        const cat=board.lastElementChild, year=cat.querySelector("[data-freight-year]"), metric=cat.querySelector("[data-freight-metric]");
        function showAnnual(){
          const group=data.annual[year.value], key=metric.value, m=data.metrics[key],unit=m.unit||"";
          const rows=Object.entries(group).filter(([id,row])=>id!=="000000" && numeric(row[key])!==null).sort((a,b)=>b[1][key]-a[1][key]);
          const national=numeric(group["000000"]?.[key]);
          const ref=data.annualSources?.[year.value]?.[m.type] || m.sourceId;
          cat.querySelector(".cx-note").innerHTML=html([year.value+" 年",m.name || m.label,rows.length+" 个省级地区有值",national===null?"":"全国 "+format(national)+" "+unit,data.annualNote].filter(Boolean).join(" · "))+" "+sourceMarkup({sources:ref?[ref]:[]},sources);
          cat.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">省级地区</th><th scope="col">'+html(m.name || m.label)+'（'+html(unit)+'）</th></tr></thead><tbody>'+rows.map(([id,row])=>'<tr><th scope="row">'+provinceButton(id)+'</th><td>'+format(row[key])+'</td></tr>').join("")+'</tbody></table>';
        }
        year.onchange=showAnnual;metric.onchange=showAnnual;showAnnual();
      }
      const all=data.routes || [];
      if(!all.length)return;
      const modes=[...new Set(all.map(r=>r.mode))], modesById=data.modes || {};
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>跨地区货运调查流向 · '+format(all.length)+' 条记录</summary><div class="cx-ad-controls"><label class="cx-axis">调查<select data-freight-mode>'+modes.map(k=>'<option value="'+html(k)+'">'+html(modesById[k]?.name || k)+'</option>').join("")+'</select></label><label class="cx-axis">观察期<select data-freight-period></select></label><label class="cx-search">'+icon("search")+'<input type="search" aria-label="检索货运起讫地" placeholder="查找发出或到达地区"></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div><nav class="cx-pager" aria-label="货运流向分页"></nav></details>');
      const cat=board.lastElementChild, mode=cat.querySelector("[data-freight-mode]"), period=cat.querySelector("[data-freight-period]"), query=cat.querySelector("input");
      const groupKey=r=>[r.period || r.year,r.unit].filter(Boolean).join(" · ");
      function updatePeriods(){
        const labels=[...new Set(all.filter(r=>r.mode===mode.value).map(groupKey))].sort((a,b)=>b.localeCompare(a,"zh-CN",{numeric:true}));
        period.innerHTML=labels.map(y=>'<option value="'+html(y)+'">'+html(y)+'</option>').join("");
      }
      function showRoutes(page=0){
        const term=searchable(query.value), rows=all.filter(r=>r.mode===mode.value && groupKey(r)===period.value && numeric(r.value)!==null &&
          searchable([r.originName,r.destinationName,regionNames.get(String(r.origin)),regionNames.get(String(r.destination))].join(" ")).includes(term)).sort((a,b)=>b.value-a.value);
        const defs=modesById[mode.value] || {};
        const refs=[...new Set(rows.map(r=>r.sourceId).filter(Boolean))];
        const bidirectional=rows.some(r=>r.directed===false);
        cat.querySelector(".cx-note").innerHTML=html([defs.description,bidirectional?"↔ 表示往返两向合计。":"",data.routeNote,rows.length+" 条符合筛选条件"].filter(Boolean).join(" · "))+" "+sourceMarkup({sources:refs},sources);
        cat.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">'+(bidirectional?"调查地点 A":"发出地")+'</th><th scope="col">'+(bidirectional?"调查地点 B":"到达地")+'</th><th scope="col">观测值</th><th scope="col">调查范围</th></tr></thead><tbody>'+rows.slice(page*60,(page+1)*60).map(r=>'<tr><th scope="row">'+provinceButton(r.origin,r.originName)+'</th><td>'+(r.directed===false?"↔ ":"→ ")+provinceButton(r.destination,r.destinationName)+'</td><td>'+format(numeric(r.value))+" "+html(r.unit)+'</td><td>'+html(r.note || r.period || r.year)+'</td></tr>').join("")+'</tbody></table>';
        catalogPager(cat,rows.length,page,showRoutes);
      }
      mode.onchange=()=>{updatePeriods();showRoutes()};period.onchange=()=>showRoutes();query.oninput=()=>showRoutes();updatePeriods();showRoutes();
    }
    function tradeValues(){
      const data=window.CIV_TRADE_VALUE,years=Object.keys(data.years || {}).sort((a,b)=>b-a),sectors=data.sectors||[];
      if(!years.length)return;
      const sectorNames=new Map(sectors.map(s=>[String(s.id),s.name]));
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>省际商品交易估值与全国前 40 条双向走廊</summary><div class="cx-ad-controls"><label class="cx-axis">年份<select data-trade-year>'+years.map(y=>'<option>'+html(y)+'</option>').join("")+'</select></label><label class="cx-axis">用途<select data-trade-use><option value="total">全部用途</option><option value="intermediate">中间投入</option><option value="final">最终使用</option></select></label><label class="cx-axis">供给部门<select data-trade-sector><option value="">全部 '+sectors.length+' 个商品部门</option>'+sectors.map((s,i)=>'<option value="'+i+'">'+html(s.name)+'</option>').join("")+'</select></label></div><p class="cx-note"></p><h3>全国双向交易额前 40</h3><div class="cx-table-scroll" data-trade-pairs></div><h3>按省查看流向</h3><div class="cx-ad-controls"><label class="cx-axis">省份<select data-trade-area></select></label><label class="cx-axis">方向<select data-trade-direction><option value="out">本省供给其他省份</option><option value="in">本省使用其他省份的供给</option></select></label></div><div class="cx-table-scroll" data-trade-flows></div></details>');
      const el=board.lastElementChild,year=el.querySelector("[data-trade-year]"),use=el.querySelector("[data-trade-use]"),sector=el.querySelector("[data-trade-sector]"),area=el.querySelector("[data-trade-area]"),direction=el.querySelector("[data-trade-direction]");
      const unit=data.unit || "亿元";
      function show(){
        const model=data.years[year.value], part=use.value, index=sector.value===""?null:Number(sector.value);
        const flows=model.flows || [], ids=[...new Set(flows.flatMap(r=>[String(r.origin),String(r.destination)]))].sort();
        const last=area.value;area.innerHTML=ids.map(id=>'<option value="'+html(id)+'">'+html(regionNames.get(id)||id)+'</option>').join("");area.value=ids.includes(last)?last:ids.includes("440000")?"440000":ids[0];
        const observations=flows.map(r=>{
          const s=index===null?null:r.sectors?.[index],intermediate=numeric(index===null?r.intermediate:s?.[0]),final=numeric(index===null?r.final:s?.[1]);
          const total=index===null?numeric(r.total):(intermediate===null || final===null?null:intermediate+final);
          return {...r,value:({total,intermediate,final})[part]};
        }).filter(r=>r.value!==null);
        const pairKey=(a,b)=>[String(a),String(b)].sort().join("/");
        const corridors=new Map((model.corridors || []).map(c=>[pairKey(c.a,c.b),c]));
        const sums=new Map();
        for(const r of observations){
          const key=pairKey(r.origin,r.destination),p=sums.get(key) || {a:r.origin,b:r.destination,value:0,observations:0};
          p.value+=r.value;p.observations++;sums.set(key,p);
        }
        const ranked=[...sums.entries()].filter(([,p])=>p.observations>=2).sort((a,b)=>b[1].value-a[1].value).slice(0,40);
        const note=data.methodology || data.note || "依据多区域投入产出表估算省际供给与使用金额，双向走廊取两个方向之和。交易额以货币计，无法直接换算为运输吨数。";
        el.querySelector(".cx-note").innerHTML=html(note)+" "+sourceMarkup({sources:model.sources || data.sources || []},data.sources || sources);
        const showTop=index===null && part==="total";
        el.querySelector("[data-trade-pairs]").innerHTML='<table><thead><tr><th scope="col">省级地区 A</th><th scope="col">省级地区 B</th><th scope="col">双向合计（'+html(unit)+'）</th>'+(showTop?'<th scope="col">主要交易部门</th>':'')+'</tr></thead><tbody>'+ranked.map(([k,p])=>{
          const top=corridors.get(k)?.top || [];
          const names=top.slice(0,3).map(s=>[sectorNames.get(String(s.id))||s.id,monetaryAmount(numeric(s.value))+" "+unit].join(" ")).join("、");
          return '<tr><th scope="row">'+provinceButton(p.a)+'</th><td>'+provinceButton(p.b)+'</td><td>'+monetaryAmount(p.value)+'</td>'+(showTop?'<td>'+html(names || "—")+'</td>':'')+'</tr>';
        }).join("")+'</tbody></table>';
        const outgoing=direction.value==="out", regional=observations.filter(r=>String(outgoing?r.origin:r.destination)===area.value).sort((a,b)=>b.value-a.value);
        el.querySelector("[data-trade-flows]").innerHTML='<table><thead><tr><th scope="col">'+(outgoing?"使用地区":"供给地区")+'</th><th scope="col">单向估值（'+html(unit)+'）</th></tr></thead><tbody>'+regional.map(r=>'<tr><th scope="row">'+provinceButton(outgoing?r.destination:r.origin)+'</th><td>'+monetaryAmount(r.value)+'</td></tr>').join("")+'</tbody></table>';
      }
      for(const select of [year,use,sector,area,direction])select.onchange=show;
      onFirstOpen(el,show);show();
    }
    let migrationProvince="440000", migrationDirection="inbound", migrationBasis="household";
    function migrationFlows() {
      const keys=Object.keys(themes.migration);
      if(!keys.length)return;
      if(!keys.includes(migrationProvince))migrationProvince=keys[0];
      board.insertAdjacentHTML("beforeend",'<section class="cx-card cx-extra-panel"><div class="cx-card-title">'+icon("list")+'<h2>跨省人口联系</h2></div><div class="cx-ad-controls"><label class="cx-axis">省份<select data-migration-place>'+keys.map(id=>'<option value="'+html(id)+'">'+html(regionNames.get(id)||id)+'</option>').join('')+'</select></label><label class="cx-axis">口径<select data-migration-basis><option value="household">2020 户籍地与现住地</option><option value="fiveYear">2015 与 2020 常住地（长表样本）</option></select></label><label class="cx-axis">查看<select data-migration-direction></select></label></div><p class="cx-note"></p><div class="cx-table-scroll"></div></section>');
      const card=board.lastElementChild, area=card.querySelector("[data-migration-place]"), direction=card.querySelector("[data-migration-direction]"), basis=card.querySelector("[data-migration-basis]");
      area.value=migrationProvince;basis.value=migrationBasis;
      function setDirections() {
        const five=basis.value==="fiveYear";
        direction.innerHTML='<option value="inbound">'+(five?"现居本省者，五年前住在哪里":"现居本省者的户籍来源")+'</option><option value="outbound">'+(five?"五年前居住本省者，现居哪里":"本省户籍人口的现住地")+'</option>';
        direction.value=migrationDirection;
      }
      function show() {
        migrationProvince=area.value;migrationDirection=direction.value;migrationBasis=basis.value;
        const five=migrationBasis==="fiveYear", valueKey=five?"fiveYearSample":"total";
        const rows=themes.migration[migrationProvince][migrationDirection].filter(r=>numeric(r[valueKey])!==null).sort((a,b)=>b[valueKey]-a[valueKey]);
        const metric=themes.metrics[five?"fiveYearInSample":"outsideHukouResidents"];
        const note=five?"2020 年普查长表抽取约 10% 的户，表内为 2015 与 2020 年在不同省份常住的原始样本人数。省份抽样比可有差异，未放大至全体人口。":"按 2020 年 11 月 1 日普查时点的户籍登记地与现住地交叉统计，人数描述该日的跨省居住存量。";
        card.querySelector(".cx-note").innerHTML=html(note)+sourceMarkup({sourceId:metric?.sourceId},sources);
        const name=migrationDirection==="inbound"?(five?"五年前常住地":"户籍地"):"现住地";
        card.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">'+name+'</th>'+(five?'<th scope="col">长表样本（人）</th>':'<th scope="col">合计（人）</th><th scope="col">男性（人）</th><th scope="col">女性（人）</th>')+'</tr></thead><tbody>'+rows.map(r=>'<tr><th scope="row"><button type="button" class="cx-name" data-ad-province="'+html(r.provinceId)+'">'+html(regionNames.get(r.provinceId)||r.provinceId)+'</button></th><td>'+format(numeric(r[valueKey]))+'</td>'+(five?"":'<td>'+format(numeric(r.male))+'</td><td>'+format(numeric(r.female))+'</td>')+'</tr>').join("")+'</tbody></table>';
      }
      area.onchange=show;direction.onchange=show;basis.onchange=()=>{setDirections();show()};setDirections();show();
    }
    function railFlows() {
      board.insertAdjacentHTML("beforeend",'<section class="cx-card cx-extra-panel"><div class="cx-card-title">'+icon("list")+'<h2>铁路货运流向</h2></div><div class="cx-ad-controls"><label class="cx-axis">省份<select data-rail-origin>'+rail.ids.map(id=>'<option value="'+html(id)+'" '+(id===railOrigin?'selected':'')+'>'+html(regionNames.get(id)||id)+'</option>').join('')+'</select></label><label class="cx-axis">方向<select data-rail-direction><option value="out">从这里发出</option><option value="in" '+(railDirection==="in"?'selected':'')+'>运入这里</option></select></label><label class="cx-axis"><input type="checkbox" data-rail-local '+(railIncludeLocal?'checked':'')+'>含省内运输</label></div><div class="cx-rail-results"></div></section>');
      updateFlows();
    }
    function updateFlows() {
      const i=rail.ids.indexOf(railOrigin), outbound=railDirection==="out";
      const total=outbound?rail.sent[i]:rail.received[i], links=rail.ids.map((id,j)=>({id,value:outbound?rail.matrix[i][j]:rail.matrix[j][i]})).filter(r=>Number.isFinite(r.value) && (railIncludeLocal || r.id!==railOrigin)).sort((a,b)=>b.value-a.value);
      const localName=regionNames.get(railOrigin)||railOrigin;
      const ref=rail.sources?.[0];
      board.querySelector(".cx-rail-results").innerHTML='<p class="cx-note">'+html(rail.year)+' 年，'+html(localName)+(outbound?'公布发送量':'公布到达量')+'合计 '+format(total)+' '+html(rail.unit)+'，含省内运输。流向值按万吨取整，缺报组合留空。'+(ref?.url?' <a target="_blank" rel="noopener noreferrer" href="'+html(webURL(ref.url))+'">'+html(ref.title||"资料来源")+'</a>':'')+'</p><div class="cx-table-scroll"><table><thead><tr><th scope="col">'+(outbound?'运往':'发自')+'</th><th scope="col">货运量（'+html(rail.unit)+'）</th><th scope="col">占本省公布总量</th></tr></thead><tbody>'+links.map(({id,value})=>'<tr><th scope="row"><button class="cx-name" type="button" data-ad-province="'+html(id)+'">'+html(regionNames.get(id)||id)+'</button></th><td>'+format(value)+'</td><td>'+(total>0?format(100*value/total)+'%':'—')+'</td></tr>').join('')+'</tbody></table></div>';
    }
    function airLinks() {
      const data=window.CIV_FACILITIES;
      const airports=new Map(recordSet("facility").filter(r=>r.type==="airport").map(r=>[r.id,r]));
      const routes=data.routes.filter(r=>airports.has(r.from) && airports.has(r.to));
      const served=new Set(routes.flatMap(r=>[r.from,r.to]));
      const list=[...served].map(id=>airports.get(id)).sort((a,b)=>a.name.localeCompare(b.name,"zh-CN"));
      if(!list.length)return;
      const notes=data.sources.find(s=>s.id==="air-routes-2014");
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>'+html(data.routeYear)+' 年民航直达航线 · '+format(routes.length)+' 条</summary><div class="cx-ad-controls"><label class="cx-axis">机场<select>'+list.map(a=>'<option value="'+html(a.id)+'">'+html(a.name)+' '+html(a.iata || '')+'</option>').join("")+'</select></label></div><p class="cx-note"></p><ul></ul><p>'+html(notes?.note || "")+' '+sourceMarkup({sourceId:"air-routes-2014"},sources)+'</p></details>');
      const cat=board.lastElementChild, select=cat.querySelector("select");
      function show(){
        const id=select.value;
        const links=routes.filter(r=>r.from===id || r.to===id).map(r=>({airport:airports.get(r.from===id?r.to:r.from), carriers:r.carriers})).sort((a,b)=>b.carriers-a.carriers || a.airport.name.localeCompare(b.airport.name,"zh-CN"));
        cat.querySelector(".cx-note").textContent="与 "+links.length+" 个目录内机场有直达记录";
        cat.querySelector("ul").innerHTML=links.map(r=>'<li><button class="cx-name" type="button" data-ad-airport="'+html(r.airport.id)+'">'+html(r.airport.name)+'</button><small>'+html(r.airport.iata)+' · '+format(r.carriers)+' 家运营航司</small></li>').join("");
      }
      if(served.has("airport-WUH"))select.value="airport-WUH";
      select.onchange=show;show();
    }
    function fuelMix() {
      const plants=recordSet("facility").filter(row=>row.type==="power" && numeric(row.capacityMW)!==null);
      if(!plants.length)return;
      const fuels=new Map(); let total=0;
      for(const row of plants) {
        const label=row.fuel || "未标明燃料", group=fuels.get(label) || {count:0,mw:0};
        group.count++; group.mw+=Number(row.capacityMW);total+=Number(row.capacityMW);fuels.set(label,group);
      }
      const items=[...fuels.entries()].sort((a,b)=>b[1].mw-a[1].mw);
      board.insertAdjacentHTML("beforeend",'<section class="cx-card cx-extra-panel"><div class="cx-card-title">'+icon("list")+'<h2>收录电厂的燃料构成</h2></div><div class="cx-table-scroll"><table><thead><tr><th scope="col">主要燃料</th><th scope="col">电厂数</th><th scope="col">装机（MW）</th><th scope="col">占收录装机</th></tr></thead><tbody>'+items.map(([label,data])=>'<tr><th scope="row">'+html(label)+'</th><td>'+format(data.count)+'</td><td>'+format(data.mw)+'</td><td>'+format(total?data.mw*100/total:null)+'%</td></tr>').join('')+'</tbody></table></div><p class="cx-note">按电厂主燃料分组，合计 '+format(plants.length)+' 座、'+format(total)+' MW。覆盖范围以原始名录为准。</p></section>');
    }
    function eventCatalog(){
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>灾害事件 · '+themes.events.length+' 起</summary><ul>'+themes.events.map(event=>'<li><strong>'+html(event.name)+'</strong><span>'+html([event.period,event.regionNote || (event.regions || []).map(id=>regionNames.get(String(id))).filter(Boolean).join("、")].filter(Boolean).join(" · "))+'</span>'+
        (numeric(event.loss)!==null?'<small>整场事件直接损失 '+format(Number(event.loss))+' 亿元</small>':'')+sourceMarkup(event,sources)+'</li>').join('')+'</ul></details>');
    }
    function catalogPager(cat, count, page, render) {
      const pages = Math.ceil(count/60), pager = cat.querySelector(".cx-pager");
      cataloguePages.set(cat,{page,pages,render});
      pager.hidden = pages<=1;
      pager.innerHTML = pages<=1 ? "" : '<button type="button" data-step="-1" '+(page===0?'disabled':'')+'>上一页</button><span>第 '+(page+1)+' / '+pages+' 页</span><button type="button" data-step="1" '+(page===pages-1?'disabled':'')+'>下一页</button>';
      pager.onclick=e=>{
        const button=e.target.closest("button[data-step]");
        if(!button)return;
        const step=button.dataset.step;
        render(page+Number(step));
        const list=cat.querySelector(".cx-table-scroll,ul");
        if(list)list.scrollTop=0;
        const next=pager.querySelector('[data-step="'+step+'"]:enabled') || pager.querySelector("[data-step]:enabled");
        next?.focus({preventScroll:true});
      };
    }
    function museumCatalog() {
      const records=Object.entries(themes.museums).flatMap(([provinceId,list])=>list.map(r=>({...r,provinceId}))).sort((a,b)=>(b.visits??-1)-(a.visits??-1));
      if(!records.length)return;
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>2019 年博物馆名录 · '+format(records.length)+' 家</summary><div class="cx-ad-controls"><label class="cx-search">'+icon("search")+'<input type="search" placeholder="输入馆名" aria-label="搜索博物馆"></label><label class="cx-axis">省份<select><option value="">全部省份</option>'+Object.keys(themes.museums).map(id=>'<option value="'+html(id)+'">'+html(regionNames.get(id)||id)+'</option>').join("")+'</select></label></div><p></p><div class="cx-table-scroll"></div><nav class="cx-pager" aria-label="博物馆分页"></nav></details>');
      const cat=board.lastElementChild, input=cat.querySelector("input"), select=cat.querySelector("select");
      function show(page=0){
        const term=searchable(input.value);
        const found=records.filter(r=>(!select.value || select.value===r.provinceId) && searchable(r.name).includes(term));
        cat.querySelector("p").textContent='匹配 '+format(found.length)+' 家，按已报参观人次排序。';
        cat.querySelector(".cx-table-scroll").innerHTML='<table><thead><tr><th scope="col">馆名</th><th scope="col">所在省份</th><th scope="col">等级</th><th scope="col">年参观（万人次）</th><th scope="col">藏品（件/套）</th><th scope="col">展览（个）</th></tr></thead><tbody>'+found.slice(page*60,(page+1)*60).map(r=>'<tr><th scope="row">'+html(r.name)+'</th><td><button type="button" class="cx-name" data-ad-province="'+html(r.provinceId)+'">'+html(regionNames.get(r.provinceId)||r.provinceId)+'</button></td><td>'+html(r.grade || "—")+'</td><td>'+format(numeric(r.visits))+'</td><td>'+format(numeric(r.collection))+'</td><td>'+format(numeric(r.exhibits))+'</td></tr>').join("")+'</tbody></table>';
        catalogPager(cat,found.length,page,show);
      }
      onFirstOpen(cat,show);input.oninput=()=>show();select.onchange=()=>show();
    }
    function schoolCatalog(){
      const records=Object.entries(themes.colleges).flatMap(([city,data])=>(data.items || []).map(r=>({...r,city})));
      if(!records.length)return;
      const cityIndex=new Map(recordSet("prefecture").map(r=>[r.name,r]));
      board.insertAdjacentHTML("beforeend",'<details class="cx-card cx-catalog"><summary>高校名录 · '+format(records.length)+' 所</summary><label class="cx-search">'+icon("search")+'<input type="search" placeholder="输入学校或所在地" aria-label="搜索高校"></label><p class="cx-school-count"></p><ul></ul><nav class="cx-pager" aria-label="高校分页"></nav></details>');
      const cat=board.lastElementChild, input=cat.querySelector("input");
      function show(page=0){
        const term=searchable(input.value);const found=records.filter(r=>searchable(r.name+' '+r.city).includes(term));
        cat.querySelector("p").textContent='匹配 '+format(found.length)+' 所';
        cat.querySelector("ul").innerHTML=found.slice(page*60,(page+1)*60).map(r=>'<li><strong>'+html(r.name)+'</strong><span>'+html(r.city)+'</span><small>'+html(r.level)+'</small>'+
          (cityIndex.has(r.city)?'<button class="cx-action" type="button" data-school-city="'+html(cityIndex.get(r.city).id)+'">定位所在地区</button>':'')+'</li>').join('');
        catalogPager(cat,found.length,page,show);
      }
      onFirstOpen(cat,show);input.oninput=()=>show();
    }
    listen(root,"click",event=>{
      const btn=event.target.closest("button");
      if(!btn)return;
      if(btn.hasAttribute("data-topic") && btn.dataset.topic!==topic.id){topic=topics.find(t=>t.id===btn.dataset.topic);idx=0;ascending=false;render();}
      if(btn.hasAttribute("data-ad-lens"))options.onLens?.(lensKey(selected()));
      if(btn.hasAttribute("data-ad-census")){
        const key="countyEcon_"+selected().key;
        if(options.onBrowse)options.onBrowse("county",key);else window.openCivExplorer(host,{type:"county",metric:key,onPick:options.onPick});
      }
      if(btn.hasAttribute("data-ad-airport"))options.onPick?.("facility",btn.dataset.adAirport);
      if(btn.hasAttribute("data-local-county"))options.onPick?.("county",btn.dataset.localCounty);
      if(btn.hasAttribute("data-old-housing"))options.onPick?.(btn.dataset.level,btn.dataset.oldHousing);
      if(btn.hasAttribute("data-ad-province"))options.onPick?.("province",btn.dataset.adProvince);
      if(btn.hasAttribute("data-ad-prefecture"))options.onPick?.("prefecture",btn.dataset.adPrefecture);
      if(btn.hasAttribute("data-rank"))options.onPick?.(selected().type==="grid"?"hex":selected().type,ranked[Number(btn.dataset.rank)].row.id);
      if(btn.hasAttribute("data-school-city"))options.onPick?.("prefecture",btn.dataset.schoolCity);
      if(btn.hasAttribute("data-browse")){
        const {type,key,category}=selected();
        if(options.onBrowse)options.onBrowse(type,key,category);else window.openCivExplorer(host,{type,metric:key,category,onPick:options.onPick});
      }
    });
    listen(root,"change",event=>{
      if(event.target.hasAttribute("data-rail-origin")) {railOrigin=event.target.value;updateFlows();}
      if(event.target.hasAttribute("data-rail-direction")) {railDirection=event.target.value;updateFlows();}
      if(event.target.hasAttribute("data-rail-local")) {railIncludeLocal=event.target.checked;updateFlows();}
      if(event.target.hasAttribute("data-series")){idx=Number(event.target.value);render(false);root.querySelector("[data-series]").focus({preventScroll:true});}
      if(event.target.hasAttribute("data-direction")){ascending=event.target.value==="asc";render(false);root.querySelector("[data-direction]").focus({preventScroll:true});}
    });
    const panels=()=>[...board.children].filter(panel=>panel!==rankPanels);
    const controlValue=control=>control.type==="checkbox"?control.checked:control.value;
    function capturePanels(){
      return panels().map(panel=>({
        open:panel.open===true,
        started:panel.open===true || !pendingCatalogues.has(panel),
        controls:[...panel.querySelectorAll("input,select")].map(controlValue),
        page:cataloguePages.get(panel)?.page || 0,
        record:panel.querySelector(".cx-members")?.dataset.record || ""
      }));
    }
    function restorePanels(savedPanels){
      // Dependent selects (year, region, and metric) are laid out in selection order.
      panels().forEach((panel,i)=>{
        const saved=savedPanels[i];
        if(!saved)return;
        if(panel.tagName==="DETAILS"){
          panel.open=saved.open;
          if(saved.open || saved.started)startCatalogue(panel);
        }
        [...panel.querySelectorAll("input,select")].forEach((control,j)=>{
          const value=saved.controls?.[j];
          if(value==null || value===controlValue(control))return;
          if(control.type==="checkbox")control.checked=value;
          else if(control.tagName!=="SELECT" || [...control.options].some(o=>o.value===value))control.value=value;
          else return;
          const isSearch=control.tagName==="INPUT" && control.type!=="checkbox";
          control.dispatchEvent(new Event(isSearch?"input":"change",{bubbles:true}));
        });
        const pager=cataloguePages.get(panel);
        if(pager && saved.page>0 && saved.page<pager.pages)pager.render(saved.page);
        if(saved.record){
          const button=[...panel.querySelectorAll("[data-survey-mode],[data-zone-members]")].find(
            b=>(b.dataset.surveyMode || b.dataset.zoneMembers)===saved.record
          );
          button?.click();
        }
      });
    }
    render();
    return {
      capture(){return {topic:topic.id,idx,ascending,panels:capturePanels()};},
      restore(snapshot){
        const target=topics.find(t=>t.id===snapshot?.topic);
        if(!target)return;
        const series=topicSeries.get(target.id);
        const nextIndex=Number.isInteger(snapshot.idx) && series[snapshot.idx]?snapshot.idx:0;
        const savedPanels=Array.isArray(snapshot.panels)?snapshot.panels:null;
        const rebuild=target!==topic || (savedPanels && JSON.stringify(savedPanels)!==JSON.stringify(capturePanels()));
        if(!rebuild && nextIndex===idx && ascending===snapshot.ascending)return;
        topic=target;idx=nextIndex;ascending=snapshot.ascending===true;
        render(Boolean(rebuild));
        if(rebuild && savedPanels)restorePanels(savedPanels);
      }
    };
  };
})();
