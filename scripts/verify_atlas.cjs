/* Offline data and interface contracts. Run with Node 18+ from any directory. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '../dist'));
global.window = global;
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
for (const file of scripts) {
  assert.ok(!file.includes('://') && fs.statSync(path.join(root, file)).size > 0, file);
  if (file.startsWith('data/') || ['atlas.js','yields.js','records.js'].includes(file)) require(path.join(root,file));
}
const a = CivAtlas, count = CIV_GEO.cells.length;
assert.equal(count, 17598);
assert.equal(CIV_GEO.hexKm, 25);
for (const [key,expected] of Object.entries({county:2946, prefecture:367, economy:298, countyEconomy:372, countyLedger:2056, province:31, city:42})) {
  const rows = a.rows(key);
  assert.equal(rows.length,expected,key);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length,key);
}
const facility = a.rows('facility');
assert.equal(new Set(facility.map(r=>r.id)).size,facility.length);
for (const [type,n] of Object.entries({power:4235,airport:263,port:65,mine:619,park:5,campus:147}))
  assert.equal(facility.filter(f=>f.type===type).length,n,type);
assert.equal(CIV_CAMPUSES.items.filter(r=>r.coordinatePrecision==='campus').length,144);
assert.equal(CIV_CAMPUSES.items.filter(r=>r.existingPlaceId && a.row('place',r.existingPlaceId)).length,11);
assert.equal(CIV_CAMPUSES.items.flatMap(r=>r.subjects).length,433);
assert.equal(CIV_CENSUS.rawFields.length,149);
assert.equal(CIV_CENSUS.industryNames.length,20);
assert.equal(CIV_CENSUS.occupationNames.length,7);
for (const r of a.rows('county')) {
  assert.ok(a.row('prefecture',r.prefectureId), r.name);
  assert.equal(r.raw.length,CIV_CENSUS.rawFields.length);
}
assert.equal(a.economyFor(a.prefectureFor(a.row('city','beijing'))).id,'110000');
assert.equal(a.cellEconomy.filter(Boolean).length,10666);
assert.equal(a.rows('countyEconomy').filter(r=>r.countyId).length,371);
for (const [key,l] of Object.entries(a.lenses)) {
  if(l.fine)continue;
  assert.equal(l.field.length,count,key);
  assert.ok(l.field.some(v=>typeof v==='string'||Number.isFinite(v)),key);
}
const fine = CIV_CITY_GRID, coarse = CIV_POPGRID;
assert.equal(fine.spacing,5);
assert.equal(fine.people.length,fine.width*fine.height);
assert.equal(fine.people.reduce((n,v)=>n+(v>=0),0),382921);
assert.equal(coarse.people.filter(Number.isFinite).length,17587);
assert.ok(fine.value(...CIV_GEO.project(121.475,31.234))>500000);
assert.equal(fine.value(1e6,1e6),null);
const countyBooks = a.rows('countyLedger');
assert.equal(countyBooks.filter(r=>r.censusId).length,2037);
const kunshan = a.countyEconomicFor('320583');
assert.equal(kunshan.name,'昆山市');
assert.equal(kunshan.gdp,5006.66);
assert.ok(Math.abs(kunshan.gdp-kunshan.primaryValue-kunshan.secondaryValue-kunshan.tertiaryValue)<.02);
assert.ok(countyBooks.every(r=>r.gdp>0));
const wuhan = a.economyFor(a.prefectureFor(a.row('city','wuhan')));
assert.ok(wuhan.jobs.science / wuhan.totalJobs > CIV_ECONOMY.benchmark.jobs.science / CIV_ECONOMY.benchmark.totalJobs);
assert.equal(CIV_SURFACE.cells.filter(r=>Number.isFinite(r.temp)).length,17547);
assert.equal(CIV_SURFACE.cells.reduce((n,r)=>n+r.quakeCount,0),CIV_SURFACE.quakeSource.count);
assert.ok(CIV_SURFACE.cells.every(r=>r.samples>0 && Object.hasOwn(CIV_SURFACE.classes,r.dominant)));
function checkAllocation(key, areas, source, units) {
  const totals = new Map();
  a.lenses[key].field.forEach((v,i)=>{
    if(!Number.isFinite(v))return;
    assert.ok(areas[i] && v>=0,key);
    totals.set(areas[i].id,(totals.get(areas[i].id)||0)+Math.round(v*units));
  });
  const defined = new Map(areas.filter(r=>r && Number.isFinite(source(r))).map(r=>[r.id,r]));
  for(const [id,r] of defined)assert.equal(totals.get(id),Math.round(source(r)*units),key+'/'+id);
  return totals.size;
}
const provinces=CIV_GEO.cells.map(c=>a.row('province',c[2]));
assert.equal(checkAllocation('yieldGold',provinces,r=>r.gdp,10000),31);
assert.equal(checkAllocation('yieldFood',provinces,r=>r.grainOutput*10000,1),31);
for (const [key,sector] of Object.entries({yieldProduction:'production',yieldScience:'science',yieldCulture:'culture'}))
  checkAllocation(key,a.cellEconomy,r=>r.jobs[sector],1);
const rail=CIV_RAIL, sum=values=>values.reduce((x,y)=>x+(y??0),0);
assert.equal(rail.national,395985);
rail.ids.forEach((code,i)=>{
  assert.ok(a.row('province',code));
  assert.ok(Math.abs(sum(rail.matrix[i])-rail.sent[i])<=6,code);
  assert.ok(Math.abs(sum(rail.matrix.map(r=>r[i]))-rail.received[i])<=6,code);
});
for (const r of CIV_FACILITIES.routes) assert.ok(a.row('facility',r.from)&&a.row('facility',r.to)&&r.carriers>0);
for (const m of Object.values(CIV_THEMES.metrics))assert.ok(a.sources.some(s=>s.id===m.sourceId),m.name);
assert.ok(!a.sources.some(s=>!s.url || !(s.title||s.name)));
const reports=[['county',a.rows('county')[0]],['prefecture',a.prefectureFor(a.row('city','wuhan'))],['countyEconomy',a.rows('countyEconomy')[0]],['economy',wuhan]];
for (const [type,r] of reports)assert.doesNotMatch(CivRecords.profile(type,r),/undefined|NaN/);
assert.doesNotMatch(CivRecords.hex(0)+CivRecords.province(a.row('province','420000'))+CivRecords.freight('420000'),/undefined|NaN/);
for (const r of facility)assert.doesNotMatch(CivRecords.facility(r),/undefined|NaN/);
console.log(JSON.stringify({hexes:count, fineCells:fine.people.reduce((n,v)=>n+(v>=0),0), facilities:facility.length,
  sourceRecords:a.sources.length, views:Object.keys(a.lenses).length+5, sectors:CIV_CENSUS.industryNames.length,
  countyFields:CIV_CENSUS.rawFields.length, regionalIndicators:Object.keys(CIV_THEMES.metrics).length},null,2));

// Validate public statistics at their original scale and the derived spatial views.
const metroRows=a.rows('metro');
assert.equal(metroRows.length,1555);
assert.equal(Object.values(CIV_METRO_JOBS.byId).filter(r=>r.industryTotal>0).length,1501);
assert.ok(a.metroAt(121.475,31.234)?.name.includes('上海'));
assert.equal(a.metroAt(0,0),null);
for(const [id,r] of Object.entries(CIV_METRO_JOBS.byId)){
  assert.ok(a.row('metro',id));
  if(!r.industryTotal){assert.equal(r.industryJobs,null);continue}
  assert.equal(r.industryJobs.length,20);assert.equal(r.occupationJobs.length,7);
  assert.ok(r.coveragePct>=0&&r.coveragePct<=100);
}
for(const [key,layer] of Object.entries(CIV_CITY_OUTPUT.layers)){
  assert.ok(a.lenses[key].fine);
  assert.equal(layer.values.length,fine.width*fine.height);
  assert.ok(CIV_CITY_OUTPUT.value(key,...CIV_GEO.project(121.475,31.234))>0);
  assert.equal(CIV_CITY_OUTPUT.value(key,1e6,1e6),null);
}
for(const l of CIV_SPATIAL_OUTPUT.layers){
  assert.equal(l.values.length,count);
  assert.ok(a.sources.some(s=>s.id===l.sourceId));
  assert.ok(l.values.every(v=>v===null||Number.isFinite(v)&&v>=0));
  assert.ok(a.lenses[l.key].colors);
}
assert.equal(a.rows('research').length,1815);
assert.equal(a.rows('research').filter(r=>Number.isFinite(r.researchSpend)).length,65);
assert.equal(a.rows('research').find(r=>r.name==='清华大学').scienceSpend,355754);
for(const r of a.rows('parkVisits')){
  assert.ok(Number.isFinite(r.visits)!==Number.isFinite(r.visitsLowerBound));
  assert.ok(r.comparisonGroup&&a.sources.some(s=>s.id===r.sourceId));
}
assert.equal(a.rows('commute').length,45);
assert.equal(CIV_COMMUTING.counties.length,2856);assert.equal(CIV_COMMUTING.towns.length,39715);
assert.equal(CIV_COMMUTING.countyFlows.length,500);assert.equal(CIV_COMMUTING.townFlows.length,3000);
assert.equal(a.localCommuting.get('110101').withinCountyShare,46.2527);
assert.equal(a.row('commute','110100').history['2023'].commuteMinutes,46);
assert.equal(a.row('commute','110100').commuteMinutes,47);
assert.equal(CIV_LIVELIHOOD.povertyRoster.length,832);
assert.equal(CIV_HOUSING_STOCK.byId['110000'].housingArea,29.28);
assert.equal(CIV_HOUSING_STOCK.rows.length,3221);
assert.equal(a.countyLife.get('130125').povertyExitDate,'2019-05-05');
const multimodal=CIV_FREIGHT_MODES;
assert.equal(Object.keys(multimodal.annual).length,21);
for(const [year,rows] of Object.entries(multimodal.annual)){
  assert.equal(Object.keys(rows).length,32);
  assert.ok(Object.values(multimodal.annualSources[year]).every(id=>a.sources.some(s=>s.id===id)));
}
for(const {mode,unit,sourceId,value} of multimodal.routes){
  assert.ok(multimodal.modes[mode]&&unit&&Number.isFinite(value)&&a.sources.some(s=>s.id===sourceId));
}
for(const type of ['metro','research','commute','parkVisits']){
  const rows=a.rows(type);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  for(const r of rows)assert.doesNotMatch(CivRecords.profile(type,r),/undefined|NaN/);
}
console.log('Spatial layers, commuting, research, housing, freight and park statistics passed.');

const observed=a.rows('observedMetro'), beijing=observed.find(z=>z.id==='110105');
assert.equal(observed.length,537);
assert.equal(observed.reduce((n,z)=>n+z.countyCount,0),1121);
assert.equal(beijing.countyCount,21);
assert.equal(beijing.population,23986720);
assert.equal(a.observedByCounty.get('131082').id,beijing.id);
assert.ok(observed.every(z=>z.population>=500000&&z.density>100));
for(const z of observed){
  assert.equal(z.countyIds.length,z.countyCount);
  assert.ok(z.industryCountyCount<=z.countyCount&&z.occupationCountyCount<=z.countyCount);
  assert.doesNotMatch(CivRecords.profile('observedMetro',z),/undefined|NaN/);
}
for(const type of ['county','prefecture']){
  for(const r of a.rows(type)){
    assert.ok(Number.isFinite(r.groupedMedianAge)&&r.medianAgeBand);
    const [low,high]=r.medianAgeBand.split('–').map(parseFloat);
    assert.ok(r.groupedMedianAge>=low&&r.groupedMedianAge<=high+1);
  }
}
assert.equal(a.row('county','110101').groupedMedianAge,43.8);
const cd=CIV_COMMUTING;
assert.equal(cd.surveyFlows.length,12479);
assert.equal(cd.surveyCounties.reduce((n,r)=>n+(r.surveyWorkers||0),0),1612824);
for(const [k,sourceCount] of [['road',12140],['rail',2887]]){
  const network=CIV_TRANSPORT_NETWORK.network[k];
  assert.equal(network.sourceFeatures,sourceCount);
  assert.equal(network.cellKm.length,count);
  assert.ok(network.cellKm.every(v=>v>=0&&Number.isFinite(v)));
  assert.equal(a.lenses[k+'Km'].field.length,count);
}
assert.equal(CIV_HOUSING_STOCK.linked2020['110101'].housingArea,18.63);
assert.deepEqual(window.CIV_RESEARCH_LATEST.rows.map(r=>r.name).sort(),
  a.rows('research').filter(r=>Number.isFinite(r.basicProjects)).map(r=>r.name).sort());
assert.equal(CIV_NATIONAL_CONTEXT.topics.flatMap(t=>t.rows).length,48);
console.log('Survey commute flows, empirical metro membership, age groups, transport lines and R&D project controls passed.');

const boundaries=CIV_COMMUTE_BOUNDARIES, trade=CIV_TRADE_VALUE, vital=CIV_COUNTY_HEALTH;
assert.equal(Object.keys(boundaries.byId).length,observed.length);
assert.ok(a.sources.some(s=>s.id===boundaries.sourceId));
for(const z of observed){
  const b=boundaries.byId[z.id];
  assert.equal(b.countyCount,z.countyCount);
  assert.equal(b.matchedCountyCount+b.missingCountyIds.length,b.countyCount);
  assert.equal(b.complete,!b.missingCountyIds.length);
  assert.equal(b.rings.length>0,b.matchedCountyCount>0);
  for(const ring of b.rings){
    assert.ok(ring.length>=4);
    assert.deepEqual(ring[0],ring.at(-1));
    assert.ok(ring.every(([lon,lat])=>Number.isFinite(lon)&&Number.isFinite(lat)&&lon>=70&&lon<=140&&lat>=15&&lat<=56));
  }
}
assert.equal(trade.unit,'亿元');
assert.equal(trade.sectors.length,23);
assert.equal(new Set(trade.sectors.map(s=>s.id)).size,23);
assert.deepEqual(Object.keys(trade.years),['2018','2020']);
for(const s of trade.sources)assert.ok(a.sources.some(source=>source.id===s.id));
const closeAmount=(x,y)=>assert.ok(Math.abs(x-y)<0.00005,`${x} ≠ ${y}`);
for(const model of Object.values(trade.years)){
  const directed=new Map(model.flows.map(r=>[r.origin+'/'+r.destination,r]));
  assert.equal(model.flows.length,930);
  assert.equal(directed.size,930);
  assert.equal(model.corridors.length,465);
  assert.equal(new Set(model.corridors.map(c=>[c.a,c.b].sort().join('/'))).size,465);
  for(const flow of directed.values()){
    assert.ok(a.row('province',flow.origin)&&a.row('province',flow.destination)&&flow.origin!==flow.destination);
    assert.equal(flow.sectors.length,trade.sectors.length);
    for(const v of flow.sectors)assert.ok(v.length===2&&v.every(Number.isFinite));
    closeAmount(sum(flow.sectors.map(pair=>pair[0])),flow.intermediate);
    closeAmount(sum(flow.sectors.map(pair=>pair[1])),flow.final);
    closeAmount(flow.intermediate+flow.final,flow.total);
  }
  for(const corridor of model.corridors){
    const forward=directed.get(corridor.a+'/'+corridor.b), reverse=directed.get(corridor.b+'/'+corridor.a);
    for(const key of ['intermediate','final','total'])closeAmount(forward[key]+reverse[key],corridor[key]);
    const ranked=trade.sectors.map((s,i)=>({id:s.id,value:sum(forward.sectors[i])+sum(reverse.sectors[i])})).sort((x,y)=>y.value-x.value);
    assert.deepEqual(corridor.top.map(s=>s.id),ranked.slice(0,3).map(s=>s.id));
    corridor.top.forEach((s,i)=>closeAmount(s.value,ranked[i].value));
  }
}
closeAmount(trade.years[2020].corridors[0].total,10405.980112);
assert.equal(vital.rows.length,3221);
for(const [level,size] of Object.entries({county:2857,prefecture:333,province:31})){
  const rows=vital.rows.filter(r=>r.level===level);
  assert.equal(rows.length,size);
  for(const key of Object.keys(vital.metrics)){
    assert.ok(rows.every(r=>Number.isFinite(r[key])));
    assert.ok(a.lenses['health_'+key]);
  }
}
assert.equal(vital.linked2020['110101'].crudeDeath2010,6.14);
assert.match(CivRecords.profile('county',a.row('county','110101')),/6\.14/);
console.log('Metro polygons, bilateral commodity totals, sector rankings and county vital rates passed.');
for(const data of [CIV_HOUSING_STOCK,vital]){
  assert.equal(a.rows('county').filter(r=>a.historicalRow(data,'county',r.id)).length,2481);
  assert.equal(a.historicalRow(data,'county','441900'),null);
  assert.ok(a.historicalRow(data,'prefecture','441900'));
}
const childRef=vital.under5Reference;
assert.equal(Object.keys(childRef.byCode).length,2851);
assert.equal(a.rows('county').filter(r=>childRef.byCode[r.id]).length,2556);
assert.equal(childRef.byCode['110101'],16);
assert.match(CivRecords.profile('county',a.row('county','110101')),/#page=16/);
assert.doesNotMatch(CivRecords.profile('county',a.row('county','441900')),/2010 年普查住房/);
assert.equal(observed.filter(r=>Number.isFinite(r.gdp)).length,347);
assert.equal(observed.filter(r=>r.economicCountyCount>0).length,450);
assert.equal(observed.reduce((n,r)=>n+r.economicCountyCount,0),555);
for(const z of observed){
  const b=boundaries.byId[z.id];
  assert.ok(b.complete&&b.displayAreaKm2>0);
  assert.ok(Math.abs(100*(b.displayAreaKm2/z.areaKm2-1)-b.areaDifferencePct)<.1);
  if(z.economicCountyCount<z.countyCount)assert.equal(z.gdp,undefined);
  if(Number.isFinite(z.gdp))assert.ok(Math.abs(z.gdp-z.primaryValue-z.secondaryValue-z.tertiaryValue)<z.countyCount*.05);
}
assert.equal(metroRows.filter(r=>Number.isFinite(r.modelGdp2023)).length,1555);
assert.equal(metroRows.filter(r=>r.gdpMissingPixels===0).length,1433);
for(const r of metroRows){
  assert.ok(r.gdpPixels>0&&r.gdpZeroPixels<=r.gdpValidPixels);
  assert.equal(r.gdpValidPixels+r.gdpMissingPixels,r.gdpPixels);
  assert.ok(Math.abs(r.gdpPixelCoverage-100*r.gdpValidPixels/r.gdpPixels)<0.0001);
}
const shMetro=a.row('metro','fua-10097');
assert.equal(shMetro.modelGdp2023,3824.132078);
assert.equal(shMetro.gdpPixelCoverage,94.1213);
assert.match(CivRecords.profile('metro',shMetro),/2015 年不变价/);
for(const [year,total] of [[2010,320934],[2020,349306]]){
  const withRent=CIV_LIVELIHOOD.rows.filter(r=>r.rentDistributions?.[year]);
  assert.equal(withRent.length,16);
  assert.equal(sum(withRent.map(r=>r.rentDistributions[year].households)),total);
  for(const r of withRent){
    const dist=r.rentDistributions[year], partition=CIV_LIVELIHOOD.rentBands[year];
    assert.equal(sum(dist.counts),dist.households);
    assert.equal(r['rentMedianLower'+year],partition.lowerBounds[dist.medianBand]);
  }
}
assert.match(CivRecords.profile('county',a.row('county','310115')),/实付月租 · 中位户在 1,000–1,999元/);
const history=CIV_METRO_POP_HISTORY;
assert.deepEqual(history.years,[1975,1980,1985,1990,1995,2000,2005,2010,2015,2020,2025]);
assert.deepEqual(history.projectionYears,[2025]);
for(const r of metroRows){
  assert.equal(r.metroPopulationHistory.length,history.years.length);
  assert.ok(r.metroPopulationHistory.every(v=>Number.isInteger(v)&&v>=0));
}
assert.equal(shMetro.metroPopulationHistory[history.years.indexOf(2020)],30504083);
assert.match(CivRecords.profile('metro',shMetro),/2025 年预测/);
assert.match(CivRecords.profile('metro',a.row('metro','fua-8193')),/988 \/ 993/);
const registered=CIV_REGISTERED_UNEMPLOYMENT;
const cityYears=registered.cities.flatMap(city=>city.observations);
assert.equal(registered.years.length,20);
assert.equal(registered.cities.length,299);
assert.equal(a.registeredByPref.size,295);
assert.equal(cityYears.filter(o=>Number.isFinite(o.cityTotal)).length,5564);
assert.equal(cityYears.filter(o=>Number.isFinite(o.cityDistricts)).length,5457);
assert.equal(a.registeredByPref.get('110100').observations.find(o=>o.year===2018).cityTotal,102400);
assert.match(CivRecords.profile('prefecture',a.row('prefecture','110100')),/102,400/);
assert.equal(a.sources.length,new Set(a.sources.map(s=>s.id)).size);
const io=CIV_CITY_INDUSTRIES;
const provinceBooks=io.rows.filter(r=>['province','municipality'].includes(r.level)&&r.values[2020]);
assert.equal(provinceBooks.length,31);
for(const r of provinceBooks){
  for(const year of [2018,2020]){
    const va=r.values[year],parts=r.components[year];
    assert.equal(va.length,42);
    assert.equal(parts.length,4);
    va.forEach((v,i)=>closeAmount(v,sum(parts.map(p=>p[i]))));
    closeAmount(r.totals[year],sum(va));
  }
}
assert.match(CivRecords.province(a.row('province','110000')),/劳动者报酬/);
console.log('Metro population history, registered unemployment and provincial value added passed.');
for(const year of [2002,2007,2012,2017]){
  const rows=io.rows.filter(r=>r.values[year]);
  assert.equal(rows.length,343);
  assert.equal(io.sectorNamesByYear[year].length,42);
  for(const r of rows){
    assert.equal(r.values[year].length,42);
    assert.ok(r.values[year].every(Number.isFinite));
    closeAmount(sum(r.values[year]),r.totals[year]);
  }
}
assert.equal(io.linked['420100'].totals[2017],13311.36983);
assert.ok(io.rows.filter(r=>r.level==='prefecture'&&r.linkedId).length>=327);
for(const prefix of ['cityVA_','provVA_']){
  assert.equal(Object.keys(a.lenses).filter(k=>k.startsWith(prefix)).length,42);
  assert.ok(a.sources.some(s=>s.id===a.lenses[prefix+'0'].sourceId));
}
assert.match(CivRecords.profile('prefecture',a.row('prefecture','420100')),/13,311\.37/);
assert.match(io.sectorNamesByYear[2002][34],/旅游/);
assert.match(io.sectorNamesByYear[2007][34],/试验发展/);
assert.match(io.sectorNamesByYear[2012][34],/商务/);
assert.match(io.componentNamesByYear[2017][0],/劳动者报酬/);
const allocations=CIV_METRO_INDUSTRIES,metroAccounts=Object.values(allocations.byId);
assert.equal(allocations.matchedRegionCount,335);
assert.equal(allocations.sourceRegionCount,343);
assert.deepEqual(allocations.sectorNames,io.sectorNamesByYear[2017]);
assert.equal(metroAccounts.length,1555);
assert.equal(metroAccounts.filter(r=>r.values?.length===42).length,1542);
assert.equal(metroAccounts.filter(r=>r.completeWeight).length,1512);
assert.equal(metroAccounts.filter(r=>r.completeWeight&&r.validPixelPct===100).length,1414);
for(const [id,r] of Object.entries(allocations.byId)){
  assert.ok(a.row('metro',id)&&r.coveragePct>=0&&r.coveragePct<=100&&r.validPixelPct>=0&&r.validPixelPct<=100);
  if(r.values){
    assert.ok(r.values.every(Number.isFinite)&&r.contributingCities>0);
    closeAmount(sum(r.values),r.total);
  }else{
    assert.equal(r.total,null);
    assert.equal(r.contributingCities,0);
  }
}
assert.equal(allocations.byId['fua-10097'].total,32930.001418);
assert.match(CivRecords.profile('metro',shMetro),/32,930/);
assert.match(CivRecords.profile('metro',shMetro),/99\.99597 %/);
console.log('2017 metro sector allocation passed, including zero coverage and partial regions.');
