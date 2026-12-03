/* Local dossiers retain the date, unit and geographic scope of each observation. */
(() => {
  'use strict';
  const A = window.CivAtlas;
  const census = window.CIV_CENSUS, economy = window.CIV_ECONOMY, themes = window.CIV_THEMES;
  const facilities = window.CIV_FACILITIES, surface = window.CIV_SURFACE, rail = window.CIV_RAIL;
  const names = {county:'县域志', prefecture:'城市全景', economy:'城市经济志', countyEconomy:'县级市经济志', countyLedger:'县域经济志', facility:'设施志',metro:'模型功能都市区',observedMetro:'通勤都市区',commute:'通勤观测',research:'高校科技统计',parkVisits:'公园与风景区客流'};
  const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const numberFormats = [0,1,2,3,4,5].map(maximumFractionDigits => new Intl.NumberFormat('zh-CN',{maximumFractionDigits}));
  const n = (v,d=1) => Number.isFinite(v) ? numberFormats[d].format(v) : '—';
  const heading = t => '<h3 class="atlas-heading">'+h(t)+'</h3>';
  const note = t => t ? '<p class="metric-note">'+h(t)+'</p>' : '';
  const details = (label,body) => body ? '<details class="atlas-more"><summary>'+h(label)+'</summary>'+body+'</details>' : '';
  const action = (type,id,label) => '<button type="button" class="dossier-action" data-pick="'+h(type)+':'+h(id)+'">'+h(label)+'</button>';
  const textValue = (value,unit='',digits=2) => Number.isFinite(value) ? n(value,digits)+(unit?' '+unit:'') : '—';
  const fact = (name,value,unit='',digits=2) => [name,textValue(value,unit,digits)];
  const sourceMap = new Map(A.sources.map(s => [s.id,s]));
  const mappedCountyIds = new Set(A.cellCounty.filter(Boolean).map(r=>r.id));
  function sourceLinks(entries) {
    const list = [...new Set(entries)].map(s => typeof s === 'string' ? sourceMap.get(s) : s)
      .filter(s => s && /^https?:\/\//i.test(s.url));
    return list.length ? '<p class="metric-note">来源 · '+list.map(s => '<a href="'+h(s.url)+'" target="_blank" rel="noopener noreferrer">'+h(s.title||s.name||s.source)+'</a>').join(' · ')+'</p>' : '';
  }
  function grid(headers,rows) {
    if(!rows.length) return '';
    return '<table class="atlas-facts"><thead><tr>'+headers.map(c=>'<th scope="col">'+h(c)+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(([label,...values])=>'<tr><th scope="row">'+h(label)+'</th>'+values.map(v=>'<td>'+h(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  }
  const table = (rows,left='指标',right='观测值') => grid([left,right],rows.filter(r=>r[1]!=null && r[1]!==''));
  function compareJobs(values,total,reference,referenceTotal,labels) {
    if(!Array.isArray(values)||!(total>0)||!Array.isArray(reference)||!(referenceTotal>0)) return [];
    return labels.map((label,i) => {
      const share = Number.isFinite(values[i]) ? values[i]/total : null;
      const national = Number.isFinite(reference[i]) ? reference[i]/referenceTotal : null;
      return {label,count:values[i], share,national,lq:national>0 && share!==null ? share/national : null};
    });
  }
  const pct = share => Number.isFinite(share) ? n(100*share,2)+'%' : '—';
  function comparisonTable(rows,label) {
    return grid([label,'本地人数','本地 / 全国占比','倍数'],rows.map(r=>[
      r.label,n(r.count,0),pct(r.share)+' / '+pct(r.national),n(r.lq,2)
    ]));
  }
  function censusEmployment(r) {
    let body = '';
    for(const [kind,labels,title] of [['occupation',census.occupationNames,'职业'],['industry',census.industryNames,'行业']]) {
      const key = kind+'Jobs', totalKey = kind+'Total', national=census.national;
      const rows = compareJobs(r[key],r[totalKey],national[key],national[totalKey],labels);
      if(!rows.length) continue;
      // The residual occupation and very small international-organizations category stay in the full table.
      const leader = rows.filter(row=>row.lq>1 && !/不便分类|国际组织/.test(row.label)).sort((a,b)=>b.lq-a.lq)[0];
      if(leader) body += table([[title+'集中度最高',leader.label],['本地 / 全国占比',pct(leader.share)+' / '+pct(leader.national)],['相对全国',n(leader.lq,2)+' 倍']]);
      body += details(title+'构成 · '+rows.length+' 类',note('本地长表就业样本 '+n(r[totalKey],0)+' 人，全国 '+n(national[totalKey],0)+' 人。')+comparisonTable(rows,title));
    }
    return body ? heading('就业样本 · 2020 年七普长表')+body+note('倍数为本地就业样本中的占比除以全国同类占比。集中度按超过 1 倍的可比项排序，国际组织和不便分类项只列入全表。') : '';
  }
  function censusSection(r,includeEmployment=true) {
    if(!r) return '';
    const facts = [
      fact('常住人口',r.pop,'万人',4),fact('城镇人口占比',r.urbanization,'%'),fact('0–14 岁',r.children,'%'),
      fact('15–59 岁',r.workingAge,'%'),fact('60 岁及以上',r.senior,'%'),fact('其中 65 岁及以上',r.senior65,'%'),
      fact('性别比',r.sexRatio,'男/百女'),fact('平均家庭户规模',r.householdSize,'人/户'),fact('大专及以上人口占比',r.college,'%'),
      ['累计人口达到50%的年龄组',r.medianAgeBand],fact('年龄中位数（按组内均匀分布估计）',r.groupedMedianAge,'岁',1),fact('平均受教育年限',r.educationYears,'年'),fact('户口登记地在省外',r.migration,'%'),fact('人均住房建筑面积',r.housingArea,'平方米'),
    ];
    if(Number.isFinite(r.pop2010)) {
      facts.push(fact('2010 年可比口径人口',r.pop2010,'万人',4));
      if(Number.isFinite(r.panelPop2020) && r.panelPop2020!==r.pop) facts.push(fact('2020 年同边界可比人口',r.panelPop2020,'万人',4));
      facts.push(fact('2010–2020 年人口变化',r.growth,'%'));
    }
    let result = heading('人口与家庭 · 2020 年七普')+table(facts)+note('普查标准时点为 2020 年 11 月 1 日零时。跨年人口变化仅采用可比边界。')+(includeEmployment?censusEmployment(r):'');
    if(r.raw) result += details('分县资料原表 · '+census.rawFields.length+' 项',table(census.rawFields.map((field,i)=>fact(field.name.replace(/_/g,' · '),r.raw[i],field.unit))));
    return result+sourceLinks(r.sources||['census-panel']);
  }
  function economySection(r) {
    if(!r) return '';
    const base = economy.benchmark;
    let body = heading('文明产出 · '+economy.year+' 年全市')+table([
      fact('金币 · 地区生产总值',r.gdp,'亿元'),
      ...Object.entries({food:'粮食 · 农林牧渔岗位',production:'生产 · 采矿、制造及建筑岗位',science:'科研 · 信息软件与科研技术岗位',culture:'文化 · 文体娱乐岗位'})
        .map(([key,label])=>fact(label,r.jobs?.[key],'人',0))
    ])+note('GDP 按当年价格。四类岗位取年末城镇单位从业人数，不含私营和个体就业。');
    if(r.specialty) {
      const s=r.specialty;
      body+=heading('城镇单位就业专精 · '+s.label)+table([fact('本地行业就业',s.jobs,'人',0),fact('本地占比',s.share,'%'),fact('全国占比',s.nationalShare,'%'),fact('本地相对全国',s.lq,'倍')]);
    }
    const rows = compareJobs(r.sectorJobs,r.totalJobs,base.sectorJobs,base.totalJobs,economy.sectors.map(s=>s.label));
    if(rows.length) body += details('城镇单位就业 · '+rows.length+' 个行业',note('本市 '+n(r.totalJobs,0)+' 人，全国城镇非私营单位 '+n(base.totalJobs,0)+' 人。')+comparisonTable(rows,'行业'));
    body += details('城市统计年鉴 · '+Object.keys(economy.metrics).length+' 项', table(Object.entries(economy.metrics).map(([k,m])=>fact(m.label,r[k],m.unit)))+note('2018 年全市行政范围。横线表示原表缺项或转录未能核实。'));
    return body+sourceLinks(['urban-yearbook-2019','urban-tables-2019',base.sourceId,...(r.sources||[])]);
  }
  function countyEconomySection(r) {
    if(!r) return '';
    return heading('县级市经济 · '+economy.year+' 年')+
      table(Object.entries(economy.countyMetrics).map(([key,m])=>fact(m.label,r[key],m.unit)))+
      note(r.note||'县级市表按当年辖区统计。上级城市的全市经济合计可包含本地。')+sourceLinks(r.sources||['urban-yearbook-2019','urban-tables-2019']);
  }
  function countyLedgerSection(r) {
    if(!r) return '';
    const ledger=window.CIV_COUNTY_ECONOMICS;
    const rows=Object.entries(ledger.metrics).map(([key,m])=>fact(m.label,r[key],m.unit));
    return heading('县域经济 · '+r.year+' 年')+table(rows)+note(r.note)+note(ledger.methodology)+
      sourceLinks(['county-ledger-2022','county-book-2022',...(r.id!==r.sourceCode?['county-codes-2022']:[]),...(r.sources||[])]);
  }
  function colleges(name) {
    const x=themes.colleges[name]||themes.colleges[name+'市'];
    return x ? details('普通高校 · '+x.items.length+' 所',table(x.items.map(i=>[i.name,i.level]),'学校','办学层次')+note('2024 年 6 月 20 日名录，按教育部公布的所在地归集。')+sourceLinks(['college2024'])) : '';
  }
  const regionAction=(id,type,label)=>'<button type="button" class="dossier-action" data-region="'+h(id)+'" data-region-type="'+h(type)+'">'+h(label)+'</button>';
  function historicalHealth(level,id) {
    const data=window.CIV_COUNTY_HEALTH, r=A.historicalRow(data,level,id);
    const ref=data.under5Reference, page=level==='county'&&ref?.byCode[id];
    let body='';
    if(r){
      const rows=Object.entries(data.metrics).filter(([k])=>Number.isFinite(r[k])).map(([k,m])=>[m.name+' · '+m.year,textValue(r[k],m.unit)]);
      body=table(rows)+note(data.methodology)+sourceLinks([...new Set(Object.values(data.metrics).map(m=>m.sourceId))]);
    }
    if(page)body+=sourceLinks([{url:ref.url+'#page='+page,title:'1996–2012 年五岁以下儿童死亡率及估计区间 · 按 2012 年县码 '+id+' 查阅原表第 '+page+' 页（需联网）'}]);
    return details('人口与健康 · 历史统计',body);
  }
  function historicalHousing(level,id) {
    const data=window.CIV_HOUSING_STOCK, r=A.historicalRow(data,level,id);
    if(!r)return '';
    const rows=Object.entries(data.metrics).filter(([k])=>Number.isFinite(r[k])).map(([k,m])=>fact(m.name,r[k],m.unit));
    return details('2010 年普查住房 · '+r.name,table(rows)+note('按2010年区划记录，同名同码地区的边界仍可能随时间调整。')+sourceLinks(data.sources));
  }
  function registeredUnemployment(prefId){
    const record=A.registeredByPref.get(prefId);
    if(!record)return '';
    const years=record.observations.slice().sort((a,b)=>b.year-a.year);
    return details('城镇登记失业人数 · 历年',
      grid(['年末','全市（人）','市辖区（人）'],years.map(r=>[r.year,n(r.cityTotal,0),n(r.cityDistricts,0)]))+
      note('数字为年末登记人数。全市包含市辖区，两列分别比较。')+sourceLinks(years.map(r=>r.sourceId)));
  }
  function industryAccounts(level,id){
    const data=window.CIV_CITY_INDUSTRIES,region=data?.linked[id];
    if(!region||(region.level!=='municipality'&&region.level!==level))return '';
    const years=Object.keys(region.values).sort((a,b)=>a-b);
    const classifications=new Map();
    for(const year of years){
      const names=data.sectorNamesByYear?.[year]||data.sectorNames;
      const signature=JSON.stringify(names);
      if(!classifications.has(signature))classifications.set(signature,{names,years:[]});
      classifications.get(signature).years.push(year);
    }
    const valueTables=[...classifications.values()].map(c=>grid(['行业',...c.years.map(y=>y+' 年（'+data.unit+'）')],[
      ['各行业合计',...c.years.map(y=>n(region.totals[y],2))],
      ...c.names.map((name,i)=>[name,...c.years.map(y=>n(region.values[y][i],2))])
    ])).join('');
    const decomposition=Object.entries(region.components||{}).map(([year,parts])=>
      details(year+' 年增加值构成（'+data.unit+'）',grid(['行业',...(data.componentNamesByYear?.[year]||data.componentNames)],
        (data.sectorNamesByYear?.[year]||data.sectorNames).map((name,i)=>[name,...parts.map(values=>n(values[i],2))])))).join('');
    return details('按行业查增加值 · '+years.join('、')+' 年',
      (region.linkNote?note('原表地区 '+region.name+'。'+region.linkNote)+sourceLinks([{title:'原表地区与地图地区的对应依据',url:region.linkSource}]):'')+valueTables+decomposition+note(data.methodology)+sourceLinks(years.map(year=>data.sourcesByYear[year].id)));
  }
  function metroIndustry(id){
    const data=window.CIV_METRO_INDUSTRIES,row=data?.byId[id];
    if(!row)return '';
    if(!row.values)return note(data.year+' 年分行业增加值暂无可匹配的地区权重。');
    const sectors=data.sectorNames.map((name,i)=>[name,row.values[i]]).sort((a,b)=>b[1]-a[1]);
    return details(data.year+' 年都市区分行业增加值 · 空间估计',
      table([fact('已覆盖范围增加值合计',row.total,data.unit),fact('圈内有效格网 GDP 能关联到原统计区的比例',row.coveragePct,'%',5),fact('GDP 底图有效像元比例',row.validPixelPct,'%',5),fact('贡献金额的来源地区',row.contributingCities,'个',0)])+
      grid(['行业','估计额（'+data.unit+'）','占已覆盖部分'],sectors.map(([name,value])=>[name,n(value,2),row.total>0?textValue(100*value/row.total,'%'):'—']))+
      note(data.methodology)+sourceLinks(data.sources));
  }
  function lifeSection(r,defs) {
    if(!r)return '';
    const keys=Object.keys(defs).filter(k=>Number.isFinite(r[k]));
    const rows=keys.map(k=>[defs[k].name,defs[k].period||defs[k].year,textValue(r[k],defs[k].unit)]);
    const time=r.history?Object.entries(r.history).filter(([k,series])=>defs[k]&&Array.isArray(series)&&series.length):[];
    const rents=Object.entries(r.rentDistributions||{}).map(([year,dist])=>{
      const bands=window.CIV_LIVELIHOOD.rentBands[year].labels;
      return details(year+' 年普查实付月租 · 中位户在 '+bands[dist.medianBand]+' 档',
        note('原表地区为'+dist.sourceNames.join('、')+'，共 '+n(dist.households,0)+' 个租房样本家庭户。')+
        grid(['每户月租区间','样本家庭户数'],bands.map((label,i)=>[label,n(dist.counts[i],0)]))+
        sourceLinks([r.metricSources['rentMedianLower'+year]]));
    }).join('');
    return heading('住房、收入与历史扶贫')+rents+grid(['指标','统计期','观测值'],rows)+
      (r.povertyExitDate?note('原贫困县退出公告日 '+r.povertyExitDate):'')+
      details('指标定义与来源',keys.map(k=>note(defs[k].name+' · '+defs[k].description)).join('')+sourceLinks(r.sources||[]))+
      time.map(([k,series])=>details(defs[k].name+'历次观测',table(series.slice().reverse().map(([date,value])=>[date,textValue(value,defs[k].unit)]),'日期','原表数值'))).join('');
  }
  function metroEmployment(id){
    const jobs=window.CIV_METRO_JOBS,r=jobs.byId[id];
    if(!r?.industryJobs||!r.occupationJobs)return note('本功能都市区缺少可关联的县级七普长表资料。');
    let body=heading('2020 年就业结构 · 都市区范围估算')+note('可匹配县界的格网人口占 '+n(r.coveragePct,2)+'%。数字为估算的长表调查样本量。');
    for(const [key,label] of [['industry','行业'],['occupation','职业']]){
      const rows=jobs[key+'Names'].map((name,i)=>[name,textValue(r[key+'Jobs'][i],'人',1),textValue(r[key+'LQ'][i],'倍')]);
      body+=details(label+'结构与相对全国集中度',grid([label,'分配样本人数','区位商'],rows));
    }
    return body+details('模型范围和分母',note(jobs.source.note)+sourceLinks(jobs.sources));
  }
  function profile(type,r,mode) {
    if(type==='observedMetro'){
      const counties=r.countyIds.map(id=>A.commutingCounties.get(id)).filter(Boolean);
      const boundaries=window.CIV_COMMUTE_BOUNDARIES, boundary=boundaries.byId[r.id];
      const boundaryNote=boundary?.rings.length
        ? '图中边界覆盖研究划入的 '+boundary.matchedCountyCount+' / '+r.countyCount+' 个成员县。'+boundaries.methodology
        : '该区暂无可配对的原研究乡镇轮廓，地图按可关联普查县的主属六边格近似绘制。';
      const crosswalks=(boundary?.crosswalk||[]).map(item=>{
        const codes=item.originalCountyIds?'底图县码 '+item.originalCountyIds.join('、')+'，研究成员县码 '+item.members.join('、'):
          '研究乡镇码 → 底图乡镇码 '+Object.entries(item.townCodeCrosswalk).map(pair=>pair.join(' → ')).join('、');
        return note(item.note)+note(codes)+sourceLinks(item.url?[{url:item.url,title:'查阅区划对应依据'}]:[boundaries.sourceId]);
      }).join('');
      let accounts='';
      if(r.economicCountyCount){
        const labels={gdp:'地区生产总值',primaryValue:'第一产业增加值',secondaryValue:'第二产业增加值',tertiaryValue:'第三产业增加值'};
        const complete=r.economicCountyCount===r.countyCount;
        accounts=details(complete?'2022 年经济总量 · 全部成员县':'2022 年经济小计 · 仅含有资料成员县',
          note('按 2017 年研究成员名单关联 2022 年县域经济资料，覆盖 '+r.economicCountyCount+' / '+r.countyCount+' 县。金额为当年人民币。')+
          table(Object.entries(r.reportedCountyTotals).map(([key,v])=>fact(labels[key],v,'亿元')))+sourceLinks(['county-ledger-2022','county-book-2022']));
      }
      return regionAction(r.id,type,'查看通勤都市区的成员县范围')+
        table([['识别年份',r.year],fact('研究划入的县级单位',r.countyCount,'个',0),fact('原研究统计人口',r.population,'人',0),fact('原研究面积',r.areaKm2,'平方公里'),fact('地图轮廓面积',boundary?.displayAreaKm2,'平方公里'),fact('制图面积相对原研究的偏差',boundary?.areaDifferencePct,'%'),fact('人口密度',r.density,'人/平方公里')])+
        note(window.CIV_COMMUTING.zoneMethodology)+details('地图轮廓的重建方法',note(boundaryNote)+crosswalks)+details('成员县与可查普查档案',counties.map(c=>c.censusId?action('county',c.censusId,c.name):note(c.name+' · 原研究代码 '+c.id)).join(''))+accounts+
        heading('按成员县汇总的实际普查就业样本 · 2020')+note('行业与职业分别汇总 '+r.industryCountyCount+' 和 '+r.occupationCountyCount+' 个有值成员县的居民长表样本。')+
        censusEmployment(r)+sourceLinks([r.sourceId,boundaries.sourceId,'census-panel']);
    }
    const catalog={metro:window.CIV_METROS.metrics,commute:window.CIV_COMMUTING.metrics,research:window.CIV_RANKINGS.metrics.research,parkVisits:window.CIV_RANKINGS.metrics.parkVisits};
    if(catalog[type]){
      const rows=Object.entries(catalog[type]).filter(([key])=>Number.isFinite(r[key])).map(([key,m])=>fact(m.name||m.label,r[key],m.unit));
      const links=(type==='metro'?regionAction(r.id,type,'查看功能都市区边界和内部人口'):'')+
        (r.prefectureId?action('prefecture',r.prefectureId,'查看所在城市'):'')+(r.facilityId?action('facility',r.facilityId,'查看设施位置与档案'):'')+
        (r.placeId?action('place',r.placeId,'查看地标位置与档案'):'');
      const history=type==='commute'?details('历年城市通勤观测',grid(['指标',...window.CIV_COMMUTING.years],Object.entries(catalog.commute).map(([k,m])=>[m.name+'（'+m.unit+'）',...window.CIV_COMMUTING.years.map(y=>textValue(y===r.year?r[k]:r.history[y]?.[k]))]))):'';
      const gdp=window.CIV_METRO_GDP;
      const metroOutput=type==='metro'?heading('都市区经济 · '+gdp.year+' 年模型 GDP')+
        table([fact('区域内模型 GDP',r.modelGdp2023,gdp.unit),fact('原像元覆盖率',r.gdpPixelCoverage,'%'),fact('有效像元',r.gdpValidPixels,'个',0),fact('无数据像元',r.gdpMissingPixels,'个',0)])+
        note(gdp.methodology)+sourceLinks(gdp.sourceIds):'';
      const pop=window.CIV_METRO_POP_HISTORY;
      const populationSeries=type==='metro'&&r.metroPopulationHistory?heading('同一边界内的常住人口变化')+
        table(pop.years.map((year,i)=>[year+(pop.projectionYears.includes(year)?' 年预测':' 年估计'),textValue(r.metroPopulationHistory[i],'人',0)]),'年份','常住人口')+
        (Number.isFinite(r.metroPopChangePct)?note('2000–2020 年人口变化 '+n(r.metroPopChangePct,1)+'%。'):'')+(pop.incompleteCellsById[r.id]?note('共同有数的 1 公里格 '+pop.incompleteCellsById[r.id].common+' / '+pop.incompleteCellsById[r.id].total+' 个。'):'')+note(pop.methodology)+sourceLinks([pop.sourceId]):'';
      return links+populationSeries+metroOutput+(type==='metro'?metroIndustry(r.id)+metroEmployment(r.id):'')+history+table([['统计年度',r.year],['观测范围',r.scope],['观测期',r.period],['英文名称',r.en],['资料页码（PDF）',r.pdfPage],['名录所在地',r.location],...rows])+note(r.note)+note(type==='metro'?'2015 年 JRC 功能都市区模型。边界涵盖城市核心与按可达性等条件估算的腹地。':'')+sourceLinks([r.sourceId,...(r.sources||[])]);
    }
    const countyLevel=['county','countyEconomy','countyLedger'].includes(type);
    const county=type==='county'?r:type==='countyLedger'?A.row('county',r.censusId):type==='countyEconomy'?A.row('county',r.countyId):null;
    const p=countyLevel ? (county && A.row('prefecture',county.prefectureId)) : (type==='prefecture'?r:A.prefectureFor(r));
    if(mode==='overview'){
      const economic=p&&A.economyFor(p);
      const icon=key=>window.civIcon?.(key)||'';
      const figures=[];
      if(type==='prefecture'&&Number.isFinite(p.pop))figures.push(['people','市民',p.pop,'万人','2020 年常住人口']);
      if(type==='prefecture'&&Number.isFinite(economic?.gdp))figures.push(['coins','金币',economic.gdp,'亿元',economy.year+' 年 GDP']);
      const cards=figures.map(([symbol,label,value,unit,source])=>'<div><span class="cv-yield-label">'+icon(symbol)+label+'</span><strong>'+n(value,2)+'<small>'+unit+'</small></strong><span class="cv-yield-source">'+h(source)+'</span></div>').join('');
      const industry=economic?.specialty;
      let trait='';
      if(industry?.lq>1 && !(type==='city'&&r.district)){
        const districts={agriculture:['农耕','leaf'],mining:['采矿','mountain'],manufacturing:['工业','factory'],utilities:['市政','city'],construction:['营建','city'],trade:['商业','coins'],transport:['交通','compass'],hospitality:['商旅','compass'],information:['科技','campus'],finance:['金融','coins'],realEstate:['城建','city'],business:['商业','coins'],research:['科研','campus'],environment:['市政','river'],services:['民生','people'],education:['教育','campus'],health:['医疗','people'],arts:['文化','pagoda'],administration:['行政','folio']};
        const [name,symbol]=districts[industry.sectorId]||[industry.label,'city'];
        const bars=[['本市',industry.share],['全国',industry.nationalShare]].filter(([,v])=>Number.isFinite(v));
        const max=Math.max(...bars.map(([,v])=>v));
        trait='<section class="cv-specialty"><div class="cv-specialty-head"><span class="cv-crest">'+icon(symbol)+'</span><div><small>城市专精</small><h3>'+h(name)+'</h3></div><strong>'+n(industry.lq,1)+' ×<small>全国占比</small></strong></div><p>'+h(industry.label)+' · '+economy.year+' 年城镇单位就业占比</p>'+
          bars.map(([label,value])=>'<div class="cv-share"><span>'+label+'</span><i><b style="width:'+(max?100*value/max:0)+'%"></b></i><span>'+n(value,2)+'%</span></div>').join('')+'</section>';
      }
      return (cards?'<div class="cv-yields">'+cards+'</div>':'')+trait+
        (p?regionAction(p.id,'prefecture','在地图中查看'+p.name+'及下辖县区'):'')+
        '<button type="button" class="dossier-action" data-city-statistics>查看统计明细</button>';
    }
    if(countyLevel) {
      const e=type==='countyEconomy'?r:(county && (A.row('countyEconomy',county.id)||A.rows('countyEconomy').find(x=>x.countyId===county.id)));
      const ledger=type==='countyLedger'?r:(county && A.countyEconomicFor(county));
      const canLocate=county && (mappedCountyIds.has(county.id)||county.locationPrecision==='county');
      const commuting=A.localCommuting.get(county?.id);
      const local=lifeSection(A.countyLife.get(county?.id),window.CIV_LIVELIHOOD.metrics)+(commuting?heading('县内通勤 · 2017')+table([fact('居住者中在本县就业的比例',commuting.withinCountyShare,'%')])+note(window.CIV_COMMUTING.localMethodology)+sourceLinks([commuting.sourceId]):'');
      const survey=A.surveyByCounty.get(county?.id);
      const surveyDetails=survey?details('2015年通勤时长与出行方式抽样调查',table(Object.entries(window.CIV_COMMUTING.surveyMetrics).filter(([k])=>Number.isFinite(survey[k])).map(([k,m])=>fact(m.name,survey[k],m.unit)))+
        grid(['通勤方式','回答人数','样本占比'],window.CIV_COMMUTING.surveyModeNames.map((name,i)=>[name,n(survey.modeCounts[i],0),textValue(survey.modeShares[i],'%')]))+note(window.CIV_COMMUTING.surveyMethodology)+sourceLinks([survey.sourceId])):'';
      const zone=A.observedByCounty.get(county?.id);
      const links=surveyDetails+historicalHealth('county',county?.id)+historicalHousing('county',county?.id)+(zone?action('observedMetro',zone.id,'查看通勤都市区 · '+zone.name):'')+local+(canLocate?regionAction(county.id,'county','在地图中查看'+county.name):'')+(p?action('prefecture',p.id,'查看'+p.name+'全景'):'');
      if(type==='countyLedger') return links+countyLedgerSection(ledger)+censusSection(county)+countyEconomySection(e);
      if(type==='countyEconomy') return links+countyEconomySection(e)+countyLedgerSection(ledger)+censusSection(county);
      return links+countyLedgerSection(ledger)+censusSection(county)+countyEconomySection(e);
    }
    const e=type==='economy'?r:p&&A.economyFor(p);
    const links=p?regionAction(p.id,'prefecture','在地图中查看'+p.name+'及下辖县区'):'';
    const children=p?A.rows('county').filter(c=>c.prefectureId===p.id):[];
    const points=p&&A.facilitiesFor ? A.facilitiesFor(p) : [];
    const ab=children.length?details('下辖县区 · '+children.length+' 个',children.map(c=>action('county',c.id,c.name+' · '+n(c.pop,2)+' 万人')).join('')):'';
    const fc=points?.length?details('本地格网设施 · '+points.length+' 处',points.map(f=>action('facility',f.id,f.name)).join('')+note('按设施代表点所在六边格的主属地级区域归集。')):'';
    const commuting=A.commuteByPref.get(p?.id);
    const model=Number.isFinite(r.lon)&&Number.isFinite(r.lat)?A.metroAt(r.lon,r.lat):null;
    const metropolitan=(model?action('metro',model.id,'代表点所在模型都市区 · '+model.name):'')+
      details('本地成员县所属通勤都市区',(A.zonesByPref.get(p?.id)||[]).map(z=>action('observedMetro',z.id,z.name+' · '+z.countyCount+' 个县级单位')).join(''));
    const commuteLink=commuting?action('commute',commuting.id,'查看'+commuting.name+'的通勤时间、距离与历史变化'):'';
    const housing=historicalHousing('prefecture',p?.id)+lifeSection(A.prefLife.get(p?.id),window.CIV_LIVELIHOOD.prefectureMetrics);
    const health=historicalHealth('prefecture',p?.id);
    const industries=industryAccounts('prefecture',p?.id)+registeredUnemployment(p?.id);
    const schools=colleges(p?.name||r.name);
    if(type==='economy')return links+metropolitan+industries+health+housing+commuteLink+economySection(e)+censusSection(p)+schools+fc+ab;

    const peers=mode==='statistics' && Number.isFinite(p?.pop)
      ? A.rows('prefecture').filter(row=>row.id!==p.id && Number.isFinite(row.pop))
          .sort((a,b)=>Math.abs(a.pop-p.pop)-Math.abs(b.pop-p.pop) || String(a.id).localeCompare(String(b.id))).slice(0,5)
      : [];
    return (mode==='statistics'?'':links)+
      details('人口、家庭与健康',censusSection(p,false)+health)+
      details('经济、产业与就业',economySection(e)+industries+(p?censusEmployment(p):''))+
      details('住房与生活',housing)+
      details('都市圈与通勤',metropolitan+commuteLink)+
      details('下辖县区、高校与设施',ab+schools+fc)+
      (peers.length?details('比较人口相近的地区',note('按 2020 年七普地级常住人口与'+p.name+'的差值排序。本地 '+n(p.pop,2)+' 万人。')+
        peers.map(row=>action('prefecture',row.id,row.name+' · '+n(row.pop,2)+' 万人')).join('')):'');
  }
  const routesByAirport=new Map();
  for(const route of facilities.routes||[]) {
    for(const [a,b] of [[route.from,route.to],[route.to,route.from]]) {
      if(!routesByAirport.has(a)) routesByAirport.set(a,[]);
      const endpoint=A.row('facility',b);
      if(endpoint) routesByAirport.get(a).push({endpoint,carriers:route.carriers});
    }
  }
  function facility(r) {
    const kind={airport:'民用运输机场',port:'港口',power:'电厂',mine:'矿产地',park:'国家公园',campus:'高校'};
    let facts=[['名录统计期',r.year],['其他名称',r.en],['矿种',r.commodity],['记录状态',r.status],['区域',r.location]];
    if(r.type==='power') facts=[['名录版本',r.year],['燃料或能源类型',r.fuel],fact('装机容量',r.capacityMW,'MW'),['投产年份',r.commissioned],['原始数据提供者',r.provider],['数据库名称',r.en]];
    if(r.type==='airport') facts=[['统计年份',r.year],['机场三字码',r.iata],fact('旅客吞吐量',r.passengers,'人次',0),fact('货邮吞吐量',r.cargoTonnes,'吨'),fact('起降架次',r.movements,'架次',0)];
    if(r.type==='port') facts=[['统计年份',r.year],['统计分项',r.area],fact('货物吞吐量',r.cargoWanTonnes,'万吨'),fact('其中外贸货物吞吐量',r.foreignWanTonnes,'万吨'),fact('集装箱吞吐量',r.containersWanTEU,'万 TEU')];
    if(r.type==='campus') {
      facts=[['建设高校名单年份',r.year],['建设学科',r.subjects?.join('、')||r.subjectNote],['点位精度',{campus:'校区代表点',city:'所在城市代表点'}[r.coordinatePrecision]]];
      const match=Object.entries(themes.colleges).map(([city,g])=>({city,school:g.items.find(s=>s.name===r.name && s.provinceId===r.provinceId)})).find(m=>m.school);
      if(match) facts.push(['学校标识码',match.school.id],['办学层次',match.school.level],['高校名录所在地',match.city]);
    }
    if(Number.isFinite(r.areaKm2)) facts.push(fact('面积',r.areaKm2,'平方公里'));
    if(Number.isFinite(r.lon)&&Number.isFinite(r.lat)) facts.push(['经度 / 纬度',n(r.lon,4)+'° E / '+n(r.lat,4)+'° N']);
    let body=heading(r.category||kind[r.type]||'民用设施')+table(facts)+note(r.coordinateNote||r.locationNote)+note(r.note);
    const extraSources=[r.sourceId,...(r.sources||[])];
    if(r.type==='campus') extraSources.push('college2024');
    if(r.coordinateUrl) extraSources.push({url:r.coordinateUrl,title:'地点记录'});
    if(r.recordUrl||r.url) extraSources.push({url:r.recordUrl||r.url,title:'原始记录'});
    body+=sourceLinks(extraSources);
    const related=(r.type==='campus'?A.rows('research'):r.type==='park'?A.rows('parkVisits'):[]).filter(x=>x.facilityId===r.id);
    for(const x of related)body+=action(r.type==='campus'?'research':'parkVisits',x.id,x.year+' 年 · '+(r.type==='campus'?'查看科研经费与人员':x.scope));
    if(r.existingPlaceId) body+=action('place',r.existingPlaceId,'查看'+r.name+'地标档案');
    if(r.type==='airport') {
      const routes=routesByAirport.get(r.id)||[];
      body+=heading(facilities.routeYear+' 年直达机场 · '+routes.length+' 座');
      if(routes.length) body+=details('查看直达机场与运营航司数',routes.slice().sort((a,b)=>a.endpoint.name.localeCompare(b.endpoint.name,'zh-CN')).map(({endpoint,carriers})=>action('facility',endpoint.id,endpoint.name+' · '+n(carriers,0)+' 家航司')).join(''));
      body+=note('OpenFlights 截至 2014 年 6 月的零经停记录，往返合并。仅保留两端可匹配的国内机场。家数为资料中不同运营航司数。')+sourceLinks(['air-routes-2014']);
    }
    return body;
  }
  function hex(i) {
    const c=census.cells[i],s=surface.cells[i],county=A.cellCounty[i],e=A.cellEconomy[i],p=A.cellPref[i];
    const pop=window.CIV_POPGRID;
    let b=heading('地块人口 · 2020 年');
    const people=[['主属普查区域',c?.unitName],fact('县界交叠覆盖',Number.isFinite(c?.coverage)?100*c.coverage:null,'%')];
    if(pop) people.unshift(fact('GHS-POP 栅格估算',pop.people[i],'人',0));
    people.push(fact('县域普查按面积分配',c?.population,'人',0));
    b+=table(people)+note('普查分配假定县内人口均匀，按县界与六边形的交叠面积分摊。主属地名取交叠面积最大的区域。');
    if(pop) b+=note(pop.source.note);
    b+=sourceLinks(['census-panel',...(pop?[pop.source]:[])]);
    if(s) {
      b+=heading('土地覆盖 · '+surface.year)+table([['主导地类',s.dominant],fact('有效样点',s.samples,'个',0)])+
        details('各地类占比',table(surface.keys.map((k,j)=>fact(surface.names[j],s[k],'%'))))+note(surface.method)+sourceLinks([surface]);
      b+=heading('气候 · '+surface.climatePeriod)+table([fact('年平均气温',s.temp,'℃'),fact('年降水量',s.rain,'毫米')])+note(surface.climateSource.method)+sourceLinks([surface.climateSource]);
      const event=s.quakeEvent;
      b+=heading('历史地震 · '+surface.quakeSource.period)+table([fact('M≥4.5 震中记录',s.quakeCount,'次',0),fact('最大震级',s.quakeMax),['最强事件日期（UTC）',event?.date]])+note(surface.quakeSource.method)+sourceLinks([surface.quakeSource,...(event?[{url:event.url,title:'USGS 事件 '+event.id}]:[])]);
    }
    const yields=['yieldFood','yieldGold','yieldProduction','yieldScience','yieldCulture'].filter(key=>A.lenses[key]);
    if(yields.length) {
      b+=heading('地块文明产出 · 模型估算')+
        table(yields.map(key=>fact(A.lenses[key].name,A.value(key,i),A.lenses[key].unit,key==='yieldGold'?4:0)))+
        details('各项产出的年份与分配方法',yields.map(key=>note(A.lenses[key].name+' · '+A.lenses[key].note)).join(''))+
        note('只在模型有输入数据的格子计算，横线表示缺少所需数据。零表示该口径下本格估算为零。')+
        sourceLinks(['grain2024','prov-2024','urban-yearbook-2019',...(pop?[pop.source]:[])]);
    }
    const localLayers=[...window.CIV_SPATIAL_OUTPUT.layers.map(r=>r.key),'airportDistanceKm','portDistanceKm','roadKm','railKm'].filter(k=>Number.isFinite(A.value(k,i)));
    b+=heading('格网经济、农业与交通距离')+table(localLayers.map(k=>fact(A.lenses[k].name,A.value(k,i),A.lenses[k].unit)))+
      details('格网指标方法与来源',localLayers.map(k=>note(A.lenses[k].name+' · '+A.lenses[k].note)).join('')+sourceLinks([...window.CIV_SPATIAL_OUTPUT.sources,...window.CIV_TRANSPORT_NETWORK.sources]));
    const m=A.metroAt(...window.CIV_GEO.unproject(...window.CIV_GEO.cells[i].slice(0,2)));
    if(m)b+=action('metro',m.id,'格心所在功能都市区 · '+m.name);
    if(county) b+=action('county',county.id,'查看'+county.name+'普查');
    if(p) b+=action('prefecture',p.id,'查看'+p.name+'全景');
    if(e) b+=action('economy',e.id,'查看'+e.name+'经济与就业');
    const points=A.assets.get(i)||[];
    if(points.length) b+=heading('本格设施 · '+points.length+' 处')+points.map(f=>action('facility',f.id,f.name)).join('');
    return b;
  }
  function province(r) {
    if(!r) return '';
    const provincials=themes.provinces[r.id];
    if(!provincials) return '';
    const groups=new Map();
    for(const [key,m] of Object.entries(themes.metrics)) {
      if(!groups.has(m.topic)) groups.set(m.topic,[]);
      groups.get(m.topic).push({key,...m});
    }
    let b=heading('省级专题与全国对照');
    for(const [category,metrics] of groups) {
      const rows=metrics.map(m=>[m.name+'（'+m.unit+'）',m.year,n(provincials[m.key],2),n(themes.national[m.key],2)]);
      b+=details(category+' · '+metrics.length+' 项',grid(['指标','年份','本省','全国'],rows)+sourceLinks(metrics.map(m=>m.sourceId)));
    }
    const schools=Object.entries(themes.colleges).flatMap(([city,group])=>
      group.items.filter(school=>school.provinceId===r.id).map(school=>[school.name,city,school.level]));
    if(schools.length) b+=details('普通高校名录 · 2024 年 · '+schools.length+' 所',grid(['学校','名单所列所在地','办学层次'],schools)+note('按教育部名单省别归属，所在地保留名单原文。')+sourceLinks(['college2024']));
    const museums=themes.museums[r.id]||[];
    if(museums.length) b+=details('博物馆名录 · 2019 年 · '+museums.length+' 家',grid(['博物馆','类型 / 等级','免费开放','参观（万人次）'],museums.map(m=>[m.name,[m.type,m.grade].filter(Boolean).join(' / '),m.free===true?'是':m.free===false?'否':'—',n(m.visits,2)]))+sourceLinks(['museum2019']));
    const events=themes.events.filter(x=>x.regions.includes(r.id));
    if(events.length) b+=details('2024 年重大自然灾害 · '+events.length+' 起',events.map(x=>table([['事件',x.name],['时段',x.period],['涉及区域',x.regionNote],fact('整起事件直接经济损失',x.loss,'亿元')])).join('')+note('收录全国十大自然灾害中明确点名本省的事件。跨省事件的损失为全事件合计。')+sourceLinks(['events2024']));
    const migration=themes.migration?.[r.id];
    if(migration) {
      for(const [direction,title] of [['inbound','外省到本省'],['outbound','本省到外省']]) {
        const flows=migration[direction];
        if(!flows?.length) continue;
        const rows=flows.map(flow=>[A.row('province',flow.provinceId)?.name||flow.provinceId,n(flow.total,0),n(flow.male,0),n(flow.female,0)]);
        let flowBody=heading('户籍省 → 现住省')+grid(['对端省份','合计','男性','女性'],rows)+note('2020 年 11 月 1 日短表全数统计。按现住省与户口登记省配对，列出跨省居住的人数。')+sourceLinks(['migration2020']);
        if(flows.some(f=>Number.isFinite(f.fiveYearSample))) {
          const samples=flows.slice().sort((a,b)=>b.fiveYearSample-a.fiveYearSample);
          flowBody+=heading('2015 年常住省 → 2020 年现住省')+table(samples.map(f=>[A.row('province',f.provinceId)?.name||f.provinceId,n(f.fiveYearSample,0)]),'对端省份','长表样本人数')+note('五年前常住地取自七普长表抽样调查，人数保留样本规模。')+sourceLinks(['residence2020']);
        }
        b+=details('跨省居住 · '+title,flowBody);
      }
    }
    const c=census.provinces.find(x=>x.id===r.id);
    const transport=window.CIV_FREIGHT_MODES;
    const years=Object.keys(transport.annual).sort().reverse();
    const byMode=Object.entries(transport.metrics).filter(([k])=>years.some(y=>Number.isFinite(transport.annual[y][r.id]?.[k])));
    if(byMode.length){
      const y=years[0];
      b+=heading('分运输方式货运 · '+y)+table(byMode.map(([key,m])=>fact(m.name,transport.annual[y][r.id]?.[key],m.unit)))+
        details('历年货运量与周转量',grid(['年份',...byMode.map(([,m])=>m.name+'（'+m.unit+'）')],years.map(y=>[y,...byMode.map(([k])=>textValue(transport.annual[y][r.id]?.[k]))])))+
        sourceLinks(Object.values(transport.annualSources[y]));
    }
    const trade=window.CIV_TRADE_VALUE;
    if(trade){
      const model=trade.years[trade.year], lanes=model.corridors.filter(c=>c.a===r.id||c.b===r.id).slice(0,5);
      const sectors=new Map(trade.sectors.map(s=>[String(s.id),s.name]));
      b+=heading(trade.year+' 年省际商品交易 · 投入产出估计')+
        grid(['主要往来省份','双向金额（'+trade.unit+'）','首位商品部门'],lanes.map(c=>[
          A.row('province',c.a===r.id?c.b:c.a)?.name,n(c.total,2),sectors.get(String(c.top?.[0]?.id))
        ]))+note('供给端商品部门与使用地区间的双向合计。虚线连接两省代表点，线宽随估算交易金额变化。')+
        '<button type="button" class="dossier-action" data-trade-map>在地图上查看五个主要交易地区</button>'+sourceLinks(trade.sources);
    }
    return b+industryAccounts('province',r.id)+historicalHealth('province',r.id)+historicalHousing('province',r.id)+details('全省第七次人口普查',censusSection(c));
  }
  function freight(id) {
    const idx=rail.ids.indexOf(String(id));
    if(idx<0) return '';
    const provinceName=code=>A.row('province',code)?.name||code;
    const flows=rail.ids.map((code,j)=>({code,local:j===idx,sent:rail.matrix[idx][j],received:rail.matrix[j][idx]}));
    function top(field,title) {
      return table(flows.filter(r=>!r.local && r[field]>0).sort((a,b)=>b[field]-a[field]).slice(0,5).map(r=>[provinceName(r.code),n(r[field],0)]),title,rail.unit);
    }
    return heading('铁路货运 · '+rail.year+' 年')+table([
      fact('发送总量（含省内）',rail.sent[idx],rail.unit,0),fact('到达总量（含省内）',rail.received[idx],rail.unit,0),fact('省内货运',rail.matrix[idx][idx],rail.unit,0)
    ])+top('sent','主要到达地')+top('received','主要发送地')+details('全部地区的发送与到达',grid(['对端地区','发往对端（万吨）','来自对端（万吨）'],flows.map(r=>[provinceName(r.code)+(r.local?'（省内）':''),n(r.sent,0),n(r.received,0)])))+
      '<button type="button" class="dossier-action" data-freight>在地图上查看主要去向</button>'+note('国家铁路货物交流按起讫省份统计，原表空项显示为横线。')+sourceLinks(rail.sources);
  }
  window.CivRecords={names,profile,facility,hex,province,freight,industryAccounts,table,heading,note,action};
})();
