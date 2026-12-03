/* Join the offline tables at their published geographical and temporal scales. */
(() => {
  'use strict';
  const stats = window.CIV_STATS, geo = window.CIV_GEO;
  const census = window.CIV_CENSUS, surface = window.CIV_SURFACE;
  const themes = window.CIV_THEMES, belief=window.CIV_BELIEF, economy = window.CIV_ECONOMY;
  Object.assign(themes.metrics,belief.metrics);
  Object.assign(themes.national,belief.national);
  for(const id of Object.keys(themes.provinces))Object.assign(themes.provinces[id],belief.provinces[id]);
  themes.sources.push(...belief.sources);
  const facilities = window.CIV_FACILITIES, rail = window.CIV_RAIL;
  const grid=window.CIV_POPGRID, minerals=window.CIV_MINERALS, parks=window.CIV_PARKS, campuses=window.CIV_CAMPUSES;
  const health=window.CIV_RANKINGS.health;
  Object.assign(themes.metrics,health.metrics);
  Object.assign(themes.national,health.national);
  for(const [id,r] of Object.entries(health.provinces))Object.assign(themes.provinces[id],r);
  const ageBands=census.rawFields.flatMap((field,index)=>{
    const match=/^男_(\d+)(?:到(\d+))?岁(以上)?$/.exec(field.name);
    if(!match)return [];
    const low=Number(match[1]), high=match[3]?null:Number(match[2]||match[1]);
    return [{low,high,male:index,female:census.rawFields.findIndex(f=>f.name===field.name.replace('男_','女_'))}];
  });
  for(const r of [...census.counties,...census.prefectures,...census.provinces,census.national]){
    const total=r.raw[0], counts=ageBands.map(b=>(r.raw[b.male]??0)+(r.raw[b.female]??0));
    if(!total||counts.reduce((sum,c)=>sum+c,0)!==total)continue;
    let cumulative=0;
    for(let i=0;i<ageBands.length;i++){
      const {low,high}=ageBands[i], next=cumulative+counts[i];
      if(cumulative<=total/2&&total/2<next){
        r.medianAgeBand=high===null?low+' 岁及以上':low+'–'+high+' 岁';
        if(high!==null)r.groupedMedianAge=Math.round(10*(low+(high+1-low)*(total/2-cumulative)/counts[i]))/10;
        break;
      }
      cumulative=next;
    }
  }
  const countiesById=new Map(census.counties.map(r=>[r.id,r]));
  const countyData=window.CIV_COUNTY_ECONOMICS;
  const countyLedger=(countyData?.rows||[]).map(r=>{
    const c=r.censusId&&countiesById.get(r.censusId);
    return {...r,provinceId:r.provinceId||r.id.slice(0,2)+'0000',lon:c?.lon,lat:c?.lat,locationPrecision:c?.locationPrecision};
  });
  const ledgersByCensus=new Map(countyLedger.filter(r=>r.censusId).map(r=>[r.censusId,r]));
  const countyEconomicFor=county=>ledgersByCensus.get(typeof county==='string'?county:county?.id);
  const countySuccessor={'220381':'220184','320684':'320614'};
  const countyEconomy=economy.countyCities.map(r=>{
    const c=countiesById.get(countySuccessor[r.id]||r.id);
    return {...r,provinceId:r.id.slice(0,2)+'0000',countyId:c?.id||null,lon:c?.lon,lat:c?.lat,locationPrecision:c?.locationPrecision};
  });
  const metros=window.CIV_METROS, commuting=window.CIV_COMMUTING, rankings=window.CIV_RANKINGS;
  const livelihood=window.CIV_LIVELIHOOD, spatial=window.CIV_SPATIAL_OUTPUT, freightModes=window.CIV_FREIGHT_MODES;
  const metroGdp=window.CIV_METRO_GDP;
  for(const r of metros.rows)Object.assign(r,metroGdp.byId[r.id]);
  const popHistory=window.CIV_METRO_POP_HISTORY;
  if(popHistory){
    const start=popHistory.years.indexOf(2000),end=popHistory.years.indexOf(2020);
    for(const r of metros.rows){
      const series=popHistory.byId[r.id];
      r.metroPopulationHistory=series;
      if(series?.[start]>0&&Number.isFinite(series[end]))r.metroPopChangePct=100*(series[end]/series[start]-1);
    }
  }
  const commutingCounties=new Map(commuting.counties.map(r=>[r.id,r]));
  const observedMetros=(commuting.zones||[]).filter(z=>z.isMetro).map(z=>{
    const members=z.countyIds.map(id=>commutingCounties.get(id)?.censusId).filter(Boolean).map(id=>countiesById.get(id)).filter(Boolean);
    const anchor=members.find(r=>r.id===z.anchorCountyId)||members[0];
    const metro={...z,censusIds:members.map(r=>r.id),provinceId:z.provinceId||anchor?.provinceId,lon:z.lon??anchor?.lon,lat:z.lat??anchor?.lat};
    const books=members.map(r=>countyEconomicFor(r)).filter(r=>Number.isFinite(r?.gdp));
    metro.economicCountyCount=books.length;
    if(books.length){
      metro.reportedCountyTotals={};
      for(const key of ['gdp','primaryValue','secondaryValue','tertiaryValue']){
        if(books.every(c=>Number.isFinite(c[key])))metro.reportedCountyTotals[key]=Math.round(books.reduce((total,c)=>total+c[key],0)*100)/100;
      }
      if(books.length===z.countyCount)Object.assign(metro,metro.reportedCountyTotals);
    }
    for(const kind of ['industry','occupation']){
      const key=kind+'Jobs',total=kind+'Total',valid=members.filter(r=>Number.isFinite(r[total])&&r[total]>0&&Array.isArray(r[key]));
      metro[total]=valid.reduce((sum,r)=>sum+r[total],0);
      metro[kind+'CountyCount']=valid.length;
      metro[key]=census[kind+'Names'].map((_,i)=>{
        const counts=valid.map(r=>r[key][i]).filter(Number.isFinite);
        return counts.length===valid.length&&counts.length?counts.reduce((a,b)=>a+b,0):null;
      });
    }
    return metro;
  });
  const furtherResearch=window.CIV_RESEARCH_LATEST;
  const schoolDetails=new Map(furtherResearch.rows.map(r=>[r.name.normalize('NFKC'),r]));
  for(const [k,m] of Object.entries(furtherResearch.metrics)){
    rankings.metrics.research[k]={...m,year:2016,sourceId:'moe-projects-schools-2016'};
    if(!Number.isFinite(furtherResearch.national[k]))continue;
    const id='research2023_'+k;
    themes.metrics[id]={...m,name:'高校'+m.name,year:2023,topic:'科技教育',sourceId:'moe-projects-provinces-2023',description:'教育部高校科技年报，统计本地区高校及附属医院的理工农医研究与发展项目。'};
    themes.national[id]=furtherResearch.national[k];
    for(const [code,obs] of Object.entries(furtherResearch.provinces))themes.provinces[code][id]=obs[k];
  }
  for(const r of rankings.research){
    const extra=schoolDetails.get(r.name.normalize('NFKC'));if(!extra)continue;
    for(const k of Object.keys(furtherResearch.metrics))r[k]=extra[k];
    r.sources=[r.sourceId,extra.sourceId];
  }
  const tables = {observedMetro:observedMetros,
    metro:metros.rows, commute:commuting.rows.map(r=>{
      const p=census.prefectures.find(p=>p.id===r.prefectureId);
      return {...r,lat:p?.lat,lon:p?.lon,scope:'报告界定的城市通勤监测范围',sources:commuting.sources.map(s=>s.id)};
    }), research:rankings.research, parkVisits:rankings.parks,
    province: stats.provinces.map(p => ({...p, ...themes.provinces[p.id]})),
    city: stats.cities, place: window.CIV_PLACES.items, county: census.counties, countyEconomy, countyLedger,
    prefecture: census.prefectures, economy: economy.cities,
    facility: [...facilities.items,...facilities.unmappedAirports,...(minerals?.items||[]),...(parks?.items||[]),...(campuses?.items||[])]
  };
  const indices = Object.fromEntries(Object.entries(tables).map(([type,rows]) =>
    [type, new Map(rows.map(r => [String(r.id),r]))]));
  const row = (type,id) => indices[type]?.get(String(id));
  const placeKey=c=>c.provinceId+'/'+c.name.replace(/市$/,'');
  const prefNames=new Map(tables.prefecture.map(p=>[placeKey(p),p]));
  const econNames=new Map(tables.economy.map(p=>[placeKey(p),p]));
  const prefectureFor=c=>c && (row('prefecture',c.prefectureId||c.id)||prefNames.get(placeKey(c)));
  const economyFor=p=>p && (row('economy',p.id)||econNames.get(placeKey(p)));
  const registered=window.CIV_REGISTERED_UNEMPLOYMENT;
  const industryAccounts=window.CIV_CITY_INDUSTRIES;
  const registeredByPref=new Map((registered?.cities||[]).filter(r=>r.censusId).map(r=>[r.censusId,r]));
  const surfaceSources = [[surface,'surface-land'],[surface.climateSource,'surface-climate'],[surface.quakeSource,'surface-earthquakes']]
    .filter(([s])=>s).map(([s,id])=>({id,title:s.source,url:s.url,note:[s.period||s.year,s.method].filter(Boolean).join(' · ')}));
  const sourceList = [...stats.sources,...geo.sources,...window.CIV_PLACES.sources,...census.sources,
    ...(registered?.sources||[]),...(popHistory?.sources||[]),...(industryAccounts?.sources||[]),...(window.CIV_METRO_INDUSTRIES?.sources||[]),
    ...[metros,window.CIV_TRANSPORT_NETWORK,furtherResearch,window.CIV_METRO_JOBS,window.CIV_NATIONAL_CONTEXT,window.CIV_HOUSING_STOCK,window.CIV_COUNTY_HEALTH,window.CIV_COMMUTE_BOUNDARIES,window.CIV_TRADE_VALUE,commuting,rankings,livelihood,spatial,freightModes].flatMap(dataset=>dataset.sources),
    ...economy.sources,...(countyData?.sources||[]),...themes.sources,...facilities.sources,...surfaceSources,...rail.sources,
    ...(minerals?.sources||[]),...(parks?.sources||[]),...(campuses?.sources||[]),...(grid?[grid.source]:[]),
    {id:'gongzhuling-2020',title:'吉林省民政厅 · 公主岭市区划代码变更',url:'https://xxgk.jl.gov.cn/PDFfile/202007/7368942.pdf'},
    {id:'haimen-2020',title:'江苏省政府 · 以原海门市行政区域设立海门区',url:'https://www.jiangsu.gov.cn/art/2020/7/17/art_46143_9311227.html'}]
    .map(s=>({...s,title:s.title||s.name}));
  const sources=[...new Map(sourceList.map(s=>[s.id,s])).values()];
  const cellCounty = census.cells.map(c=>c && row('county',c.countyId));
  const cellPref = census.cells.map(c=>c && row('prefecture',c.prefectureId));
  const cellEconomy = economy.cellCity.map(id=>row('economy',id));
  const palettes = {
    people:['#eff0cc','#bccd9b','#7da98e','#3a817e','#114959'],
    gold:['#f5e5ac','#e7c77c','#d59955','#ac663e','#703a35'],
    green:['#f2e8c3','#c4cf97','#8bb47d','#539573','#215e54'],
    earth:['#f2e6cc','#dec397','#c09a78','#9a7062','#654d59']
  };
  const lenses = {};
  function numeric(key,name,unit,note,values,stops,palette) {
    const field = new Float64Array(values.length);
    let hasData=false;
    values.forEach((v,i)=>{
      field[i]=Number.isFinite(v)?v:NaN;
      if(Number.isFinite(v))hasData=true;
    });
    if(!hasData)return;
    if(!stops) {
      const sorted=Array.from(new Set(values.filter(Number.isFinite))).sort((a,b)=>a-b);
      stops=[0,.25,.5,.75,1].map(q=>sorted[Math.round(q*(sorted.length-1))]);
    }
    lenses[key]={name,unit,note,field,stops,colors:palettes[palette||'people']};
  }
  if(industryAccounts){
    const provinceRows=industryAccounts.rows.filter(r=>['province','municipality'].includes(r.level));
    const recent=Math.max(...provinceRows.flatMap(r=>Object.keys(r.values).map(Number)));
    const provinces=new Map(provinceRows.filter(r=>r.values[recent]).map(r=>[r.provinceId,r]));
    (industryAccounts.sectorNamesByYear?.[recent]||industryAccounts.sectorNames).forEach((label,i)=>{
      const key='provVA_'+i;
      numeric(key,label+'增加值 · '+recent,industryAccounts.unit,'省级投入产出表，按省显示当年行业增加值。一个省内各格显示同一省级数。',geo.cells.map(c=>provinces.get(c[2])?.values[recent]?.[i]),null,'gold');
      if(lenses[key])Object.assign(lenses[key],{year:recent,sourceId:industryAccounts.sourcesByYear[recent].id});
    });
    const cities=industryAccounts.rows.filter(r=>r.level==='prefecture'&&r.linkedId);
    if(cities.length){
      const year=Math.max(...cities.flatMap(r=>Object.keys(r.values).map(Number)));
      const sectors=industryAccounts.sectorNamesByYear?.[year]||industryAccounts.sectorNames;
      const cityAccounts=cellPref.map(p=>p&&industryAccounts.linked[p.id]);
      sectors.forEach((label,i)=>{
        const key='cityVA_'+i;
        numeric(key,label+'增加值 · '+year,industryAccounts.unit,'城市投入产出表估计的行业增加值。每格显示所属城市的当年金额。',cityAccounts.map(c=>c?.values[year]?.[i]),null,'gold');
        if(lenses[key])Object.assign(lenses[key],{year,sourceId:industryAccounts.sourcesByYear[year].id});
      });
    }
  }
  if(registered){
    const year=Math.max(...registered.years);
    const latest=new Map([...registeredByPref].map(([id,city])=>[id,city.observations.find(o=>o.year===year)]));
    for(const [key,name] of [['cityTotal','全市'],['cityDistricts','市辖区']]){
      const id='registered_'+key;
      numeric(id,year+' 年城镇登记失业人数 · '+name,'人','城市年鉴年末登记人数。每格显示所属地级单位的'+name+'原值。',cellPref.map(r=>latest.get(r?.id)?.[key]),null,'people');
      if(lenses[id])Object.assign(lenses[id],{year,sourceId:'registered-unemployment-2019'});
    }
  }
  function county(key,name,field,unit,stops) {
    const weighted=Object.hasOwn(census.cells.find(c=>c?.workingAge!=null),field);
    numeric(key,name,unit,weighted?'2020 年人口普查。按格内与普查区域交叠的人口权重汇总。':'2020 年人口普查。按地块占优县展示，同县地块共享数值。',
      weighted?census.cells.map(c=>c?.[field]):cellCounty.map(c=>c?.[field]),stops);
  }
  if(grid)numeric('population','地块人口 · 1 公里栅格汇总','人',grid.source.note,grid.people,[0,10000,40000,120000,400000]);
  numeric(grid?'censusPopulation':'population','地块人口 · 县普查分摊','人','2020 年七普。按格内与普查区域的交叠面积分摊人口，县内采用均匀密度。',census.cells.map(c=>c?.population),[0,10000,40000,120000,400000]);
  numeric('groupedMedianAge','县域年龄中位数 · 分组估计','岁','2020年七普。先合计男女各年龄组，组人数与总人口对平后，在累计人口达到50%的组内按年龄均匀分布插值。地图显示主属县的估值。',cellCounty.map(c=>c?.groupedMedianAge),[25,33,40,47,55],'people');
  lenses.groupedMedianAge.sourceId='census-panel';
  county('senior65','65岁及以上人口','senior65','%',[0,6,12,18,24]);
  county('children','0–14岁人口','children','%',[0,10,18,25,35]);
  county('workingAge','15–59岁人口','workingAge','%',[40,55,65,72,80]);
  county('sexRatio','人口性别比','sexRatio','男/百女',[85,95,102,110,125]);
  county('householdSize','家庭户规模','householdSize','人/户',[1,2,2.7,3.5,5]);
  county('growth','十年人口变化','growth','%（2010–20）',[-40,-15,0,20,80]);
  county('college','大专及以上人口','college','%',[0,5,12,25,50]);
  county('migration','户籍在省外的人口','migration','%',[0,2,7,20,45]);
  county('countyUrban','县域城镇化率','urbanization','%',[0,25,50,75,100]);
  if(window.CIV_CITY_GRID)lenses.localPopulation={
    name:'城市内部人口 · 5 公里细格',unit:'人/格',colors:palettes.people,stops:[0,500,5000,20000,80000],
    note:'GHS-POP 2020：把 1 公里人口栅格按像元中心汇总至 5 公里正方形。点选当地细格可查看人数。'
  };
  const classes=surface.classes;
  lenses.landcover={name:'主导土地覆盖',note:surface.method,classes,field:surface.cells.map(c=>c?.dominant)};
  for(const [key,name] of Object.entries({forest:'森林覆盖',crop:'耕地覆盖',built:'建成区覆盖',water:'水面覆盖',grass:'草地覆盖'})){
    numeric(key,name,'%',surface.year+' 年土地覆盖分类，有效样点中该地类所占比例。',surface.cells.map(c=>c?.[key]),[0,5,25,60,100],'green');
  }
  for(const [key,label,unit,stops,note] of [
    ['temp','年均气温','°C',[-10,0,10,20,28],surface.climateSource?.period+' 年 · '+surface.climateSource?.method],
    ['rain','年降水量','mm',[0,200,500,1000,2000],surface.climateSource?.period+' 年 · '+surface.climateSource?.method],
    ['quakeMax','历史最大震级','级',[4.5,5,5.5,6,7],'2000–2024 年 USGS 目录，格内 M≥4.5 地震的最大震级。'],
    ['quakeCount','历史震中数','次',[0,1,2,4,10],'2000–2024 年 USGS 地震目录。仅计落入该格的 M≥4.5 震中。']
  ])numeric(key,label,unit,note,surface.cells.map(c=>c?.[key]),stops,'earth');
  numeric('gdp','地区生产总值','亿元','2018 年城市全市 GDP，同一地级市共享统计值；无记录留空。',cellEconomy.map(c=>c?.gdp),[0,800,2000,5000,15000],'gold');
  const cellProvince=geo.cells.map(c=>row('province',c[2]));
  numeric('provinceGDP','省级 GDP','亿元','2024 年省级地区生产总值。',cellProvince.map(p=>p?.gdp),null,'gold');
  numeric('provincePopulation','省级常住人口','万人','2024 年末省级常住人口。',cellProvince.map(p=>p?.pop),null);
  for(const key of ['gdpPerCapita','wage','secondaryShare','tertiaryShare','totalJobs','patents','doctors','hospitalBeds','pm25','roadFreight','electricity']){
    const m=economy.metrics[key];
    numeric('econ_'+key,m.label,m.unit,'2018 年城市统计年鉴，全市行政区口径。行政区内各格共享同一数值。',cellEconomy.map(r=>r?.[key]),null,'gold');
  }
  for(const [key,label] of Object.entries({food:'农业',production:'工业与建筑',science:'信息与科研',culture:'文体娱乐'})){
    numeric('jobs_'+key,label+'就业占比','%','2018 年城市城镇单位相关行业从业人数占比。分母为年末城镇单位从业人数。',cellEconomy.map(r=>r?.totalJobs&&Number.isFinite(r.jobs?.[key])?100*r.jobs[key]/r.totalJobs:null),null,'gold');
  }
  for(const [key,m] of Object.entries(countyData?.metrics||{})){
    numeric('countyEcon_'+key,(m.label||m.name)+' · 县域',m.unit,countyData.year+' 年县域经济资料。格内显示主要县的统计值，历史区划无法核对或指标缺报时留空。',
      cellCounty.map(c=>countyEconomicFor(c)?.[key]),null,'gold');
  }
  const yields=window.buildCivYields?.({geo,stats,surface,themes,grid,cellEconomy,cellProvince})||[];
  for(const y of yields)numeric(y.key,y.name,y.unit,y.note,y.values,y.stops,y.palette);
  for(const [key,m] of Object.entries(themes.metrics)){
    numeric('theme_'+key,m.name,m.unit,m.year+' 年 · 省级统计。'+(m.description||''),cellProvince.map(p=>p?.[key]),null,'earth');
  }
  for(const m of spatial.layers) {
    numeric(m.key,m.name,m.unit,m.note,m.values,m.stops,m.palette);
    if(lenses[m.key]) lenses[m.key].sourceId=m.sourceId;
  }
  for(const m of Object.values(window.CIV_CITY_OUTPUT?.layers||{})){
    lenses[m.key]={...m,colors:palettes[m.palette],fine:true};
  }
  lenses.localPopulation.fine=true;
  const observedByCounty=new Map(observedMetros.flatMap(z=>z.censusIds.map(id=>[id,z])));
  const zonesByPref=new Map();
  for(const z of observedMetros){
    for(const id of new Set(z.censusIds.map(c=>countiesById.get(c).prefectureId))){
      if(!zonesByPref.has(id))zonesByPref.set(id,[]);
      zonesByPref.get(id).push(z);
    }
  }
  const commuteByPref=new Map(commuting.rows.map(r=>[r.prefectureId,r]));
  const countyLife=new Map(livelihood.rows.filter(r=>r.censusId).map(r=>[r.censusId,r]));
  const prefLife=new Map(livelihood.prefectures.filter(r=>r.censusId||r.id).map(r=>[r.censusId||r.id,r]));
  for(const [key,m] of Object.entries(livelihood.metrics)){
    numeric('livelihood_'+key,(m.name||m.label)+' · 县',m.unit,m.description||m.note||'各格显示主属县的资料，未观测留空。',cellCounty.map(c=>countyLife.get(c?.id)?.[key]),null,'earth');
    if(lenses['livelihood_'+key])lenses['livelihood_'+key].sourceId=m.sourceId;
  }
  function historicalRow(data,level,id){
    const record=data.linked2020[id];
    return record?.level===level?record:null;
  }
  const housing2010=window.CIV_HOUSING_STOCK;
  for(const [key,m] of Object.entries(housing2010.metrics)){
    if(['households','sampleHouseholds'].includes(key))continue;
    const id='housing2010_'+key;
    numeric(id,m.name+' · 2010年县域',m.unit,m.note+' 六普原区划；只映射到与七普同码同名的县。',cellCounty.map(c=>historicalRow(housing2010,'county',c?.id)?.[key]),null,'earth');
    if(lenses[id])lenses[id].sourceId=housing2010.sources[0].id;
  }
  const countyHealth=window.CIV_COUNTY_HEALTH;
  for(const [key,m] of Object.entries(countyHealth.metrics)){
    const id='health_'+key;
    numeric(id,m.name+' · '+m.year+'县域',m.unit,m.period+'。'+m.note+' 按原统计县显示。',cellCounty.map(c=>historicalRow(countyHealth,'county',c?.id)?.[key]),null,'people');
    if(lenses[id])lenses[id].sourceId=m.sourceId;
  }
  const localCommuting=new Map(commuting.counties.filter(r=>r.censusId).map(r=>[r.censusId,r]));
  numeric('withinCountyShare','在本县就业的通勤者','%',commuting.localMethodology,cellCounty.map(c=>localCommuting.get(c?.id)?.withinCountyShare),[30,55,75,90,100],'people');
  lenses.withinCountyShare.sourceId='commuting-2017-local';
  const surveyByCounty=new Map(commuting.surveyCounties.filter(r=>r.censusId).map(r=>[r.censusId,r]));
  for(const key of ['commuteMinutes','medianMinutes','within45Share','over60Share','sameCountyShare']){
    const m=commuting.surveyMetrics[key],id='survey2015_'+key;
    numeric(id,m.name+' · 2015县级样本',m.unit,commuting.surveyMethodology,cellCounty.map(c=>surveyByCounty.get(c?.id)?.[key]),null,'people');
    if(lenses[id])lenses[id].sourceId=commuting.surveySourceId;
  }
  const transportNetwork=window.CIV_TRANSPORT_NETWORK;
  for(const [mode,name,id] of [['road','公路','ne-roads'],['rail','铁路','ne-railroads']]){
    const key=mode+'Km';
    numeric(key,'收录'+name+'长度','公里',transportNetwork.sources.find(s=>s.id===id).note,transportNetwork.network[mode].cellKm,[0,10,35,80,160],'earth');
    lenses[key].sourceId=id;
  }
  const freightYear=Math.max(...Object.keys(freightModes.annual).map(Number));
  for(const [key,m] of Object.entries(freightModes.metrics)){
    if(!Object.values(freightModes.annual[freightYear]).some(r=>Number.isFinite(r[key])))continue;
    numeric('freight_'+key,(m.label||m.name)+' · 省',m.unit,freightYear+' 年，分省汇总。格内显示主属省份的年度统计。',cellProvince.map(p=>freightModes.annual[freightYear][p?.id]?.[key]),null,'gold');
    if(lenses['freight_'+key])lenses['freight_'+key].sourceId=freightModes.annualSources[freightYear][m.type];
  }
  const metroShapes=metros.rows.map(r=>{
    let x0=180,x1=-180,y0=90,y1=-90;
    for(const ring of r.rings) for(const [x,y] of ring){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
    return {r,x0,x1,y0,y1};
  });
  function metroAt(lon,lat){
    for(const {r,x0,x1,y0,y1} of metroShapes){
      if(lon<x0||lon>x1||lat<y0||lat>y1)continue;
      let inside=false;
      for(const ring of r.rings)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
        const [x,y]=ring[i],[u,v]=ring[j];
        if((y>lat)!==(v>lat)&&lon<(u-x)*(lat-y)/(v-y)+x)inside=!inside;
      }
      if(inside)return r;
    }
    return null;
  }
  const sphere=(lon,lat)=>{
    const a=lon*Math.PI/180,b=lat*Math.PI/180;
    return [Math.cos(b)*Math.cos(a),Math.cos(b)*Math.sin(a),Math.sin(b)];
  };
  const centres=geo.cells.map(([x,y])=>sphere(...geo.unproject(x,y)));
  for(const [key,type,label] of [['airportDistanceKm','airport','民用运输机场'],['portDistanceKm','port','港口']]){
    const points=tables.facility.filter(r=>r.type===type&&r.coordinatePrecision!=='city'&&Number.isFinite(r.lon)&&Number.isFinite(r.lat)).map(r=>sphere(r.lon,r.lat));
    const distances=centres.map(([x,y,z])=>{
      let best=-1;
      for(const p of points) best=Math.max(best,x*p[0]+y*p[1]+z*p[2]);
      return points.length?6371.0088*Math.acos(Math.min(1,best)):null;
    });
    numeric(key,'距最近收录'+label,'公里','从六边格中心到 '+points.length+' 个有可定位代表点的'+label+'中最近一处的大圆距离。未考虑道路、班次或通行时间。',distances,[0,30,80,200,500],'earth');
  }
  function value(lens,index){const v=lenses[lens]?.field?.[index];return typeof v==='string'||Number.isFinite(v)?v:null}
  const cellBuckets=new Map();
  geo.cells.forEach(([x,y],i)=>{const k=Math.floor(x/25)+','+Math.floor(y/25);if(!cellBuckets.has(k))cellBuckets.set(k,[]);cellBuckets.get(k).push(i)});
  const assets = new Map();
  for(const f of tables.facility){
    if(f.coordinatePrecision==='city'||!Number.isFinite(f.lon)||!Number.isFinite(f.lat))continue;
    const [x,y]=geo.project(f.lon,f.lat);let best=-1,dmin=geo.radius**2+0.1;
    const bx=Math.floor(x/25),by=Math.floor(y/25);
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const i of cellBuckets.get((bx+dx)+','+(by+dy))||[]){
      const [cx,cy]=geo.cells[i],ax=Math.abs(cx-x),ay=Math.abs(cy-y);
      const dist=ax*ax+ay*ay;
      if(ax<=12.501 && ax/Math.sqrt(3)+ay<=geo.radius+.01 && dist<dmin){best=i;dmin=dist}
    }
    if(best>=0){if(!assets.has(best))assets.set(best,[]);assets.get(best).push(f)}
  }
  const capacity=geo.cells.map((_,i)=>(assets.get(i)||[]).reduce((total,p)=>total+(p.capacityMW||0),0));
  numeric('plantMW','已收录电厂装机','MW','以电厂坐标所在格汇总数据库记录的铭牌容量；零表示该格没有匹配记录。',capacity,[0,50,300,1000,3000],'gold');
  const municipalAssets=new Map();
  for(const [i,items] of assets){
    const pref=cellPref[i];if(!pref)continue;
    if(!municipalAssets.has(pref.id))municipalAssets.set(pref.id,[]);
    municipalAssets.get(pref.id).push(...items);
  }
  function facilitiesFor(pref){return municipalAssets.get(typeof pref==='string'?pref:pref?.id)||[]}
  for(const [key,type,label,field,unit,stops] of [
    ['airportPax','airport','机场旅客吞吐量','passengers','人次',[0,100000,1000000,10000000,50000000]],
    ['portCargo','port','港口货物吞吐量','cargoWanTonnes','万吨',[0,1000,5000,20000,70000]],
    ['mineralSites','mine','历史矿产地记录',null,'条',[0,1,2,5,10]]
  ]){
    if(!tables.facility.some(r=>r.type===type))continue;
    const values=geo.cells.map((_,i)=>{
      const items=(assets.get(i)||[]).filter(r=>r.type===type);
      if(!field)return items.length;
      const measured=items.map(r=>r[field]).filter(Number.isFinite);
      return measured.length?measured.reduce((a,b)=>a+b,0):null;
    });
    numeric(key,label,unit,field?'2024 年设施统计，按收录设施代表点所在格汇总。':'历史名录中代表点落入本格的记录数，含矿点及历史矿山。',values,stops,'gold');
  }
  window.CivAtlas={rows:type=>tables[type]||[],row,metroAt,commutingCounties,surveyByCounty,zonesByPref,observedByCounty,localCommuting,countyLife,prefLife,commuteByPref,registeredByPref,sources,lenses,value,historicalRow,cellCounty,cellPref,cellEconomy,assets,prefectureFor,economyFor,countyEconomicFor,facilitiesFor};
})();
