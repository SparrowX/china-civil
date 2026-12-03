(function app(){
  'use strict';
  const $=id=>document.getElementById(id), all=s=>Array.from(document.querySelectorAll(s));
  const ic=window.civIcon, geo=window.CIV_GEO, stats=window.CIV_STATS||{cities:[],provinces:[],sources:[]}, places=window.CIV_PLACES||{items:[],sources:[]};
  const provinces=new Map(stats.provinces.map(record=>[String(record.id),record])), provinceMap=new Map((geo?.provinces||[]).map(p=>[String(p.code),p]));
  const cities=new Map(stats.cities.map(record=>[String(record.id),record])), points=new Map(places.items.map(record=>[String(record.id),record]));
  const illustrated=new Set(['wuhan','beijing','shanghai','chengdu','guangzhou']);
  const seals={'11':'京','12':'津','13':'冀','14':'晋','15':'蒙','21':'辽','22':'吉','23':'黑','31':'沪','32':'苏','33':'浙','34':'皖','35':'闽','36':'赣','37':'鲁','41':'豫','42':'鄂','43':'湘','44':'粤','45':'桂','46':'琼','50':'渝','51':'川','52':'黔','53':'滇','54':'藏','61':'陕','62':'陇','63':'青','64':'宁','65':'新','71':'台','81':'港','82':'澳'};
  const labels={terrain:'自然地形',elevation:'地块海拔',gdp:'地区生产总值',population:'年末常住人口',urbanization:'城镇化率',secondaryShare:'第二产业占比',gdpPerCapita:'人均 GDP'};
  const bookmarks={'place':'地标','city':'城市','province':'省级地区','hex':'地块'};
  const lensNotes={terrain:'卫星地表色调与海拔共同着色。',elevation:'网格中心的插值海拔，单位为米。',gdp:'2024 年省级 GDP，单位为万亿元。',population:'2024 年省级年末常住人口。',urbanization:'2024 年城镇常住人口占地区常住人口的比例。',secondaryShare:'2024 年第二产业增加值占地区 GDP 的比例。',gdpPerCapita:'2024 年各地区公布的人均地区生产总值。'};
  const atlas=window.CivAtlas, records=window.CivRecords;
  for(const [key,layer] of Object.entries(atlas.lenses)){labels[key]=layer.name;lensNotes[key]=layer.note}
  Object.assign(bookmarks,records.names);
  const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const n=(v,d=2)=>v==null||!Number.isFinite(+v)?'—':Number(v).toLocaleString('zh-CN',{maximumFractionDigits:d});
  const safeUrl=s=>/^https?:\/\//i.test(String(s||''))?h(s):'';
  const countByType=t=>places.items.filter(p=>p.type===t).length;
  const pName=id=>provinceMap.get(String(id))?.name||provinces.get(String(id))?.name||'';
  const iconFor=r=>r.type==='university'?'campus':r.type==='infrastructure'?'factory':r.category?.includes('自然')?'mountain':'pagoda';
  const subtitle=(s,end='')=>`<div class="section-title"><h3>${h(s)}</h3>${end?`<small>${h(end)}</small>`:''}</div>`;
  const attrBtn=(k,v,body,cls='')=>`<button type="button" class="${cls}" ${k}="${h(v)}">${body}</button>`;
  const sourceLink=(url,title='查看原始资料')=>safeUrl(url)?`<a class="source-link" target="_blank" rel="noopener noreferrer" href="${safeUrl(url)}">${ic('link')}${h(title)}</a>`:'';
  const index=[
    ...stats.cities.map(r=>({type:'city',id:r.id,name:r.name,sub:pName(r.provinceId),search:r.specialty||''})),
    ...[...provinceMap.values()].map(r=>({type:'province',id:r.code,name:r.name,sub:'省级地区',search:seals[String(r.code).slice(0,2)]||''})),
    ...places.items.map(r=>({type:'place',id:r.id,name:r.name,sub:r.location||r.category,search:[r.location,r.category,r.component].filter(Boolean).join(' ')}))
  ];
  for(const type of Object.keys(records.names)){
    for(const r of atlas.rows(type)) index.push({type,id:String(r.id),name:r.name,sub:[bookmarks[type],pName(r.provinceId)].filter(Boolean).join(' · '),search:[r.category,r.fuel,r.en,r.code,r.year].filter(Boolean).join(' ')});
  }
  let map=null,current=null,lens='terrain',view='map',sourceGroup='地理底图';
  const national=stats.national;
  if(national)document.querySelector('.national-yields').innerHTML=[
    ['people','全国人口',national.pop/10000,'亿人',national.popYear],
    ['coins','全国 GDP',national.gdp/10000,'万亿元',national.gdpYear]
  ].map(([symbol,label,value,unit,year])=>'<button type="button" data-report="'+(symbol==='coins'?'gdp':'pop')+'" title="'+label+' · '+year+' 年">'+ic(symbol)+'<span><small>'+label+' · '+year+'</small><b>'+n(value,2)+' '+unit+'</b></span></button>').join('');
  const compass='<svg class="compass-rose" viewBox="0 0 52 68" aria-hidden="true"><text x="26" y="9" text-anchor="middle" font-family="Georgia,serif" font-weight="bold" font-size="11" fill="#314331">N</text><g transform="translate(26 39)" stroke="#4d5340" stroke-width="1"><circle r="14" fill="#e6dbb3" fill-opacity=".85"/><circle r="11" fill="none"/><path d="m0-23 4.3 18.7L22 0 4.3 4.3 0 23-4.3 4.3-22 0l17.7-4.3z" fill="#f2dfaa"/><path d="M0-23v23l4.3-4.3zM22 0H0l4.3 4.3zM0 23V0l-4.3 4.3zM-22 0H0l-4.3-4.3z" fill="#485942"/><circle r="2.3" fill="#c99c59"/></g></svg>';
  document.querySelector('.map-heading').insertAdjacentHTML('afterbegin',compass);
  function positionText(lon,lat){return Number.isFinite(lon)&&Number.isFinite(lat)?`${lat.toFixed(2)}° N · ${lon.toFixed(2)}° E`:''}
  function greatCircle(a,b){
    const rad=Math.PI/180, dlat=(b.lat-a.lat)*rad, dlon=(b.lon-a.lon)*rad;
    return 6371.009*2*Math.asin(Math.min(1,Math.sqrt(Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlon/2)**2)));
  }
  function nearby(record,list,type,limit=2){
    if(!Number.isFinite(record.lon)||!Number.isFinite(record.lat))return '';
    const sorted=list.filter(o=>o.id!==record.id).map(o=>({o,km:greatCircle(record,o)})).filter(v=>Number.isFinite(v.km)).sort((a,b)=>a.km-b.km).slice(0,limit);
    if(!sorted.length)return '';
    return subtitle(type==='city'?'邻近城市':'邻近地标','直线距离')+'<div class="points-list">'+sorted.map(({o,km})=>attrBtn('data-pick',`${type}:${o.id}`,ic(type==='city'?'city':iconFor(o))+h(o.name)+`<span class="sub">${km<1?'不足 1':n(km,0)} 公里</span>`+ic('chevron'),'point-link')).join('')+'</div>';
  }
  function locator(provinceId,lon,lat){
    const holder=$('locator');if(!holder||!geo)return;
    const ctx=holder.getContext('2d'),w=600,hh=245;holder.width=w;holder.height=hh;
    ctx.fillStyle='#dbd8b4';ctx.fillRect(0,0,w,hh);
    ctx.strokeStyle='#b6b18e';ctx.lineWidth=0.8;
    for(let x=0;x<w;x+=25){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,hh);ctx.stroke()}
    for(let y=0;y<hh;y+=25){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}
    let bounds=geo.bounds;const scale=Math.min((w-60)/(bounds[2]-bounds[0]),(hh-15)/(bounds[3]-bounds[1])),cx=(bounds[2]+bounds[0])/2,cy=(bounds[3]+bounds[1])/2;
    const xy=([x,y])=>[w*.54+(x-cx)*scale,hh*.51+(y-cy)*scale];
    for(const p of geo.provinces){
      ctx.fillStyle=String(p.code)===String(provinceId)?'#9c7546':'#abb698';ctx.strokeStyle='#74816a';ctx.lineWidth=.7;ctx.beginPath();
      for(const ring of p.rings){ring.forEach((pt,i)=>{const [x,y]=xy(pt);if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y)});ctx.closePath()}
      ctx.fill('evenodd');ctx.stroke();
    }
    if(Number.isFinite(lon)&&Number.isFinite(lat)){const [x,y]=xy(geo.project(lon,lat));ctx.fillStyle='#a54e37';ctx.strokeStyle='#fff4d7';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,5,0,2*Math.PI);ctx.fill();ctx.stroke()}
    ctx.fillStyle='#4b5d47';ctx.font='bold 19px serif';ctx.fillText('区 位 图',17,32);
  }
  function hero(type,id){
    return type==='city'&&illustrated.has(id)?`<figure class="hero"><img src="assets/${id}.webp" alt="${h(cities.get(id)?.name)}城市意象插画"></figure>`:'<figure class="hero"><canvas id="locator" role="img" aria-label="所选地点在全国的位置"></canvas></figure>';
  }
  function metrics(r){
    const a=r.gdp,b=r.pop,large=Number.isFinite(a)&&a>=10000;
    return subtitle('文明产出',`${r.year||r.gdpYear||''} 年`)+`<div class="yield-grid"><div class="yield-stat" title="地区生产总值 ${n(a)} 亿元"><label>${ic('coins')}金币 · GDP</label><strong>${n(large?a/10000:a)}</strong><span class="unit">${large?'万亿元':'亿元'}</span></div><div class="yield-stat"><label>${ic('people')}市民 · 常住人口</label><strong>${n(b)}</strong><span class="unit">万人</span></div></div>`;
  }
  function shares(r){
    const values=r.shares;if(!Array.isArray(values)||!values.every(v=>typeof v==='number'&&Number.isFinite(v)))return '';
    const names=['第一产业','第二产业','第三产业'];
    return subtitle('产业构成','增加值占比')+'<div class="share-bar" aria-hidden="true">'+values.map((v,i)=>`<b class="s${i}" style="flex:${v}"></b>`).join('')+'</div><div class="share-key">'+values.map((v,i)=>`<span><i class="s${i}"></i>${names[i]} <b>${n(v,1)}%</b></span>`).join('')+'</div>';
  }
  function locationLine(text){return `<div class="location-line">${ic('pin')}${h(text)}</div>`}
  function title(name,mark){return `<div class="city-title"><h2 class="${name.length>6?'long':''}">${h(name)}</h2>${mark?`<span class="seal" aria-hidden="true">${h(mark)}</span>`:''}</div>`}
  const explorerAction=(kind,text)=>attrBtn('data-explorer',kind,ic('data')+h(text),'dossier-action');
  function expandedSections(){
    return all('#dossier details').flatMap((item,index)=>item.open?[index]:[]);
  }
  function restoreSections(indices){
    all('#dossier details').forEach((item,index)=>{item.open=indices.includes(index)});
  }
  function renderSelection(sel,open=true){
    if(!sel)return;const type=sel.type==='wonder'?'place':sel.type,id=String(sel.id??'');
    const prior=$('dossier').scrollTop;const same=current?.type===type&&String(current.id)===id;
    const expanded=same?expandedSections():[];
    current={...sel,type,id};if(open)$('atlas').classList.remove('detail-closed');
    let body='',head='',record,provinceId=sel.provinceId||sel.province?.code||sel.province||'',lon=sel.lon,lat=sel.lat;
    if(type==='city'){
      record=cities.get(id)||sel.record;if(!record)return;
      provinceId=record.provinceId;lon=record.lon;lat=record.lat;head='城市志';
      body=locationLine(pName(provinceId)+' · 城市档案')+title(record.name,seals[String(provinceId).slice(0,2)])+`<div class="coords">${positionText(lon,lat)}</div>`+metrics(record);
      if(record.specialty||record.district){body+=subtitle('城市专精')+`<div class="district"><span class="district-symbol">${ic(/学|研|科|光/.test(record.district||record.specialty)?'campus':'factory')}</span><div><strong>${h([record.district,record.specialty].filter((v,i,a)=>v&&a.indexOf(v)===i).join(' · '))}</strong>${record.description?`<p>${h(record.description)}</p>`:''}</div></div>`}
      body+=records.profile(type,record,'overview')+nearby(record,places.items,'place')+shares(record)+explorerAction('city','在图鉴中比较城市');
    }else if(type==='place'){
      record=points.get(id)||sel.record;if(!record)return;
      lon=record.lon;lat=record.lat;head=record.type==='wonder'?'奇观志':record.type==='university'?'学院志':'工程志';
      body=locationLine(record.location||'地标')+title(record.name)+`<div class="coords">${positionText(lon,lat)}</div>`+subtitle(record.category,String(record.year||'')+(record.year?' 年':''))+`<p class="body-copy">${h(record.description||'')}</p><p class="metric-note">${h(record.yearLabel||'')}${record.year?' · '+h(record.year)+' 年':''}</p>`+nearby(record,stats.cities,'city')+explorerAction('place','浏览地标名录');
    }else if(records.names[type]){
      record=atlas.row(type,id);if(!record)return;
      lon=record.lon;lat=record.lat;provinceId=record.provinceId||provinceId;head=records.names[type];
      body=locationLine([pName(provinceId),head].filter(Boolean).join(' · '))+title(record.name);
      body+=type==='facility'?records.facility(record):records.profile(type,record,type==='prefecture'?'overview':undefined);
      if(!Number.isFinite(lon)&&!Number.isFinite(lat)&&type!=='facility')body+='<p class="metric-note">此记录保留原统计范围；缺少可核实的地图位置。</p>';
      body+=explorerAction(type,'在图鉴中比较同类记录');
    }else if(type==='province'){
      record=provinces.get(id);provinceId=id;head='地方志';const name=pName(id)||sel.record?.name||'省级地区';
      body=locationLine('中国 · 省级地区')+title(name,seals[id.slice(0,2)]);
      if(record){body+=metrics(record)+shares(record)}
      else if(window.CIV_CITY_INDUSTRIES?.linked[id]?.level==='economy'){body+=records.industryAccounts('economy',id)}
      else{body+='<p class="body-copy">本图鉴暂缺该地区的同口径经济与人口统计。</p>'}
      const local=stats.cities.filter(c=>String(c.provinceId)===id).sort((a,b)=>b.gdp-a.gdp);
      if(local.length)body+=subtitle('已收录城市')+'<div class="points-list">'+local.map(c=>attrBtn('data-pick','city:'+c.id,ic('city')+h(c.name)+`<span class="sub">${n(c.gdp)} 亿元</span>`+ic('chevron'),'point-link')).join('')+'</div>';
      if(record)body+=records.province(atlas.row('province',id));
      body+=records.freight(id)+explorerAction('province','在图鉴中比较地区');
    }else{
      head='地块志';const e=sel.elevation,valid=Number.isFinite(e),band=sel.terrain||sel.terrainBand||(!valid?'海拔缺测':e<0?'海平面以下':e<500?'低海拔地带':e<1500?'中低海拔地带':e<3500?'高海拔地带':'极高海拔地带');
      body=locationLine((pName(provinceId)||'中国')+' · 六边形地块')+title(band)+`<div class="coords">${positionText(lon,lat)}</div>`+subtitle('地形测量')+`<div class="yield-grid"><div class="yield-stat"><label>${ic('mountain')}中心海拔</label><strong>${valid?n(e,0):'—'}</strong><span class="unit">米</span></div><div class="yield-stat"><label>${ic('hex')}相邻中心间距</label><strong>${n(geo.hexKm)}</strong><span class="unit">公里</span></div></div><p class="metric-note">海拔由 0.5° 高程数据插值估算。沿海缺少陆地样本的地块显示为缺测。</p>`;
      const activeLayer=atlas.lenses[lens];
      if(activeLayer&&!activeLayer.fine){
        const measured=atlas.value(lens,Number(id));
        const display=typeof measured==='string'?measured:Number.isFinite(measured)?n(measured,2)+' '+activeLayer.unit:'缺少记录';
        body=locationLine((pName(provinceId)||'中国')+' · 当前视角')+title(activeLayer.name)+
          '<p class="body-copy">'+h(display)+'</p><p class="metric-note">'+h(activeLayer.note)+'</p>'+body;
      }
      if(sel.fine&&activeLayer?.fine){
        const value=lens==='localPopulation'?sel.fine.pop:window.CIV_CITY_OUTPUT.value(lens,sel.fine.x+2.5,sel.fine.y+2.5);
        body=locationLine(pName(provinceId)+(lens==='localPopulation'?' · 5 公里人口细格':' · 5 公里细格'))+title(lens==='localPopulation'?'细格人口':activeLayer.name)+
          '<p class="body-copy">'+(Number.isFinite(value)?n(value,2)+' '+h(activeLayer.unit):'此格缺少栅格数据')+'</p>'+
          '<p class="metric-note">'+h(activeLayer.note)+' 下列资料属于外围 25 公里六边格。</p>'+body;
      }
      body+=records.hex(Number(id));
      if(provinceId)body+=attrBtn('data-pick','province:'+provinceId,ic('map')+'查看'+h(pName(provinceId))+'统计','dossier-action');
      body+=nearby({lon,lat},stats.cities,'city',1);
    }
    body+=attrBtn('data-sources','selected',ic('database')+'数据口径与来源','source-link');
    $('dossier').classList.toggle('cv-panorama',type==='prefecture');
    $('panel-label').textContent=head;$('dossier').innerHTML=hero(type,id)+'<div class="dossier-body">'+body+'</div>';
    if(!illustrated.has(id)||type!=='city')locator(provinceId,lon,lat);
    $('dossier').querySelectorAll('[data-region]').forEach(regionBtn=>regionBtn.onclick=()=>{
      const level=regionBtn.dataset.regionType||'prefecture',id=regionBtn.dataset.region;
      pick(level,id,false);
      if(atlas.lenses.localPopulation)setLens('localPopulation');
      map.showRegion(id,level);
    });
    const tradeBtn=$('dossier').querySelector('[data-trade-map]');
    if(tradeBtn)tradeBtn.onclick=()=>{map.reset();map.setLayers({trade:true});document.querySelector('[data-layer="trade"]').checked=true};
    const freightBtn=$('dossier').querySelector('[data-freight]');
    if(freightBtn)freightBtn.onclick=()=>{map.reset();map.setLayers({freight:true});document.querySelector('[data-layer="freight"]').checked=true};
    if(same)restoreSections(expanded);
    $('dossier').scrollTop=same?prior:0;$('open-detail').querySelector('span').textContent=head;
    $('dossier').querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>{const [t,v]=b.dataset.pick.split(':');pick(t,v,true)});
    $('dossier').querySelectorAll('[data-explorer]').forEach(b=>b.onclick=()=>showExplorer(b.dataset.explorer));
    const statistics=$('dossier').querySelector('[data-city-statistics]');
    if(statistics)statistics.onclick=cityStatistics;
    $('dossier').querySelector('[data-sources]').onclick=selectionSources;
  }
  let explorer, advisors, nextEntry=0;
  const savedViews=new Map();
  let route={view:'map',step:0,key:0};
  history.replaceState({chinaAtlas:route},'');

  function scrollPane(){
    return view==='map'?$('dossier'):$(view).querySelector('.cx-explorer');
  }
  function remember(){
    const host=scrollPane();
    const state={scroll:host.scrollTop,focus:new WeakRef(document.activeElement)};
    if(view!=='map')state.tables=Array.from(host.querySelectorAll('.cx-table-scroll'),el=>[el.scrollLeft,el.scrollTop]);
    if(view==='explorer')state.explorer=explorer?.capture();
    if(view==='advisors')state.advisors=advisors?.capture();
    if(view==='map')Object.assign(state,{
      selection:current&&{type:current.type,id:current.id},camera:map?.captureView(),expanded:expandedSections(),
      closed:$('atlas').classList.contains('detail-closed'),lens,legend:!$('legend-content').hidden,
      layers:{...Object.fromEntries(all('[data-layer]').map(box=>[box.dataset.layer,box.checked])),facilityType:$('facility-kind').value}
    });
    if(route.dialog)Object.assign(state,{query:$('query')?.value,sourceGroup,dialogScroll:$('dialog').scrollTop});
    savedViews.set(route.key,state);
  }
  function setView(v){
    view=v;
    for(const [page,host] of [['map','atlas'],['explorer','explorer'],['advisors','advisors']]){
      $(host).hidden=v!==page;
      const button=$('nav-'+page);
      button.classList.toggle('active',v===page);
      if(v===page)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
    }
    if(v==='explorer'&&!explorer)explorer=window.openCivExplorer($('explorer'),{onPick:pick});
    if(v==='advisors'&&!$('advisors').firstElementChild)advisors=window.openCivAdvisors($('advisors'),{
      onPick:pick,onBrowse:showExplorer,onLens:key=>{navigate('map',{drill:true});setLens(key)}
    });
    if(v==='map')map?.resize();
    const back=$('back-to-origin');
    back.hidden=v!=='map'||!route.origin;
    if(!back.hidden)back.textContent=route.origin.view==='advisors'?'← 返回专题顾问':'← 返回数据图鉴';
    document.querySelector('.pointer-hint').textContent=v==='map'?'拖动平移 · 滚轮缩放 · 点选查看档案':v==='explorer'?'点击名称可在地图中定位':'选择主题查看指标与地区排名';
  }
  function navigate(v,{drill=false}={}){
    if(view===v&&!drill&&!route.dialog)return;
    remember();
    const replace=!!route.dialog;
    const origin=drill&&v==='map'?(view==='map'?route.origin:{view,step:route.step-Number(replace)}):null;
    route={view:v,key:++nextEntry,step:route.step+Number(!replace),origin};
    if(replace){history.replaceState({chinaAtlas:route},'');$('dialog').close()}
    else history.pushState({chinaAtlas:route},'');
    setView(v);
  }
  function selectRecord(type,id,focus,open=true){
    const result=map?.select({type:type==='place'?'wonder':type,id:String(id)},{focus,notify:false});
    if(!result)map?.select(null);
    renderSelection(result||{type,id,record:atlas.row(type,id)},open);
  }
  function pick(type,id,focus=true){
    navigate('map',{drill:view!=='map'||!!route.dialog||current?.type!==type||current?.id!==String(id)});
    $('atlas').classList.remove('detail-closed');
    map?.resize();
    selectRecord(type,id,focus);
  }
  function showMap(){navigate('map')}
  function showExplorer(type,metric,category){
    navigate('explorer');
    if(type){explorer.browse(type,metric,category);scrollPane().scrollTop=0}
  }
  function showAdvisors(){navigate('advisors')}
  function dismissDialog(){
    if(route.dialog)history.back();else $('dialog').close();
  }
  window.addEventListener('popstate',event=>{
    const target=event.state?.chinaAtlas;
    if(!target){if(map)readMapLink(true);return}
    remember();
    const previous=route;
    route=target;
    if($('dialog').open)$('dialog').close();
    setView(route.view);
    const state=savedViews.get(route.key);
    if(state){
      // A dialog shares the page underneath it. Closing it leaves that page intact.
      const samePageUnderDialog=previous.dialog&&previous.step===route.step+1&&previous.view===view;
      if(!samePageUnderDialog){
        if(view==='explorer'&&state.explorer)explorer.restore(state.explorer);
        if(view==='advisors'&&state.advisors)advisors.restore(state.advisors);
        if(view==='map'){
          $('atlas').classList.toggle('detail-closed',state.closed);
          map?.resize();
          if(state.layers){
            map?.setLayers(state.layers);
            all('[data-layer]').forEach(box=>{box.checked=!!state.layers[box.dataset.layer]});
            $('facility-kind').value=state.layers.facilityType||'all';
          }
          if(state.lens!==lens)setLens(state.lens);
          if(state.selection)selectRecord(state.selection.type,state.selection.id,false,false);
          const selected=map?.restoreView(state.camera);
          if(selected)renderSelection(selected,false);
          restoreSections(state.expanded);
          $('atlas').classList.toggle('detail-closed',state.closed);
          $('legend-content').hidden=!state.legend;
          $('legend-toggle').setAttribute('aria-expanded',String(state.legend));
        }
      }
      const pane=scrollPane();
      pane.scrollTop=state.scroll;
      if(state.tables)pane.querySelectorAll('.cx-table-scroll').forEach((el,i)=>{
        if(state.tables[i])el.scrollTo(...state.tables[i]);
      });
    }
    if(route.dialog==='search'){
      search();
      if(state?.query){$('query').value=state.query;$('query').dispatchEvent(new Event('input'))}
    }else if(route.dialog==='selection')selectionSources();
    else if(route.dialog==='statistics')cityStatistics();
    else if(route.dialog==='help')help();
    else if(route.dialog==='share')shareMap();
    else if(['gdp','pop'].includes(route.dialog))nationalReport(route.dialog);
    else if(route.dialog==='sources')sources(state?.sourceGroup||sourceGroup);
    else{const focus=state?.focus?.deref();if(focus?.isConnected)focus.focus({preventScroll:true})}
    if(route.dialog&&state)$('dialog').scrollTop=state.dialogScroll;
  });
  $('back-to-origin').onclick=()=>{if(route.origin)history.go(route.origin.step-route.step)};
  function updateScale(info){
    if(map&&!$('mini-panel').hidden)updateMinimap();
    const region=map?.regionId&&atlas.row(map.regionType,map.regionId);
    document.querySelector('.map-heading h1').textContent=region?.name||(map?.getZoom()>1.2?'局部地图':'中国全图');
    const km=info?.kmPerPixel??map?.metersPerPixel?.()/1000;if(!Number.isFinite(km)||km<=0)return;
    const max=window.innerWidth<760?43:71,raw=km*max,base=10**Math.floor(Math.log10(raw));const distance=[1,2,5,10].map(m=>m*base).filter(v=>v<=raw).pop()||base;
    $('scale-label').textContent=n(distance,1)+' km';$('scale-line').style.width=(distance/km)+'px';
  }
  function legend(){
    const ramp=map?.getLegend?.()||[];let pieces=ramp.map(a=>`<div class="legend-row"><i class="swatch" style="background:${h(a.color)}"></i>${h(a.label)}</div>`).join('');
    $('legend-content').innerHTML='<h3>'+h(labels[lens])+'</h3>'+pieces+'<p>'+h(lensNotes[lens])+'</p>';
  }
  function setLens(key){
    if(!labels[key])return;lens=key;map?.setLens(key);all('[data-lens]').forEach(b=>{b.classList.toggle('active',b.dataset.lens===key);b.setAttribute('aria-pressed',String(key===b.dataset.lens))});
    $('extended-lens').value=key;legend();
    if(current?.type==='hex')renderSelection(current,false);
    $('legend-content').hidden=key==='terrain';$('legend-toggle').setAttribute('aria-expanded',String(key!=='terrain'));
  }
  function openDialog(titleText,kicker,body,kindOverride){
    const kind=kindOverride||(kicker==='CITY STATISTICS'?'statistics':kicker==='ATLAS INDEX'?'search':kicker==='SOURCE RECORD'?'selection':'sources');
    if(!route.dialog){
      remember();
      route={...route,dialog:kind,key:++nextEntry,step:route.step+1};
      history.pushState({chinaAtlas:route},'');
    }else if(kind!==route.dialog){
      route={...route,dialog:kind};history.replaceState({chinaAtlas:route},'');
    }
    $('dialog-title').textContent=titleText;$('dialog-kicker').textContent=kicker;$('dialog-body').innerHTML=body;if(!$('dialog').open)$('dialog').showModal();
    $('dialog').scrollTop=0;
  }
  function sourceCards(rows){
    const seen=new Set();return rows.filter(r=>r&&safeUrl(r.url)&&!seen.has(r.url)&&seen.add(r.url)).map(r=>`<div class="about-source"><a href="${safeUrl(r.url)}" target="_blank" rel="noopener noreferrer">${h(r.title||r.name||r.source||'资料原文')}${ic('link')}</a><p>${h([r.year,r.note||r.detail||r.description].filter(Boolean).join(' · '))}</p></div>`).join('');
  }
  function sources(group){
    sourceGroup=group;const opts=['地理底图','统计与产业','遗产与工程','扩展数据','全国专题','中美对照'];
    if(group==='中美对照'){
      const metrics=[
        ['地块',n(geo.cells.length,0)+' 个 25 公里格。城市内部还可查 5 公里人口、GDP 和非住宅建筑。'],
        ['都市区','美版收录 524 个城市统计单元。中版可分别查询 '+n(atlas.rows('observedMetro').length,0)+' 个有通勤联系依据的都市区和 '+n(atlas.rows('metro').length,0)+' 个模型功能都市区；同一城市可能同时收录于两套边界。'],
        ['县级图鉴','美版收录 3,109 县及等价地区。中版收录 '+n(atlas.rows('county').length,0)+' 个七普县级单位，每个单位保留 '+window.CIV_CENSUS.rawFields.length+' 个原表字段。'],
        ['统计来源','省际铁路用货运吨数；省际商品交易用投入产出模型估值。两种流向都可以查到方向、年份和单位。'],
        ['主要缺项','全国逐县的自有住房价值中位数、住房租金负担、心理困扰等指标仍缺同口径资料。实付月租的县级分档覆盖上海两次普查。'],
      ];
      const refs=[['地图',''],['城市统计单元','data/cities.json'],['县表','data/counties.json'],['视角','data/lenses.json'],['来源清单','data/sources.json']].map(([name,path])=>({title:'USA Civ · '+name,url:'https://karpathy.ai/usaciv/'+path}));
      openDialog('与美国文明地图对照','USA CIV', '<div class="source-tabs">'+opts.map(s=>attrBtn('data-src',s,h(s),s===group?'chosen':'')).join('')+'</div>'+records.table(metrics,'项目','覆盖与口径')+sourceCards(refs));
      $('dialog-body').querySelectorAll('[data-src]').forEach(b=>b.onclick=()=>sources(b.dataset.src));return;
    }
    if(group==='全国专题'){
      const context=window.CIV_NATIONAL_CONTEXT;
      const body=context.topics.map(t=>{
        const stats=records.table(t.rows.map(r=>[r.name+' · '+r.year,(r.qualifier||'')+n(r.value,2)+' '+r.unit+(r.scope?' · '+r.scope:'')]));
        const ids=new Set(t.rows.map(r=>r.sourceId));
        return records.heading(t.name)+stats+sourceCards(context.sources.filter(s=>ids.has(s.id)));
      }).join('');
      openDialog('全国专题','NATIONAL SERIES','<div class="source-tabs">'+opts.map(s=>attrBtn('data-src',s,h(s),s===group?'chosen':'')).join('')+'</div>'+body);
      $('dialog-body').querySelectorAll('[data-src]').forEach(b=>b.onclick=()=>sources(b.dataset.src));return;
    }
    const rows=group===opts[0]?[...(geo?.sources||[]),{name:'NASA Earth Observatory · Blue Marble',url:'https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/',detail:'2004 年 7 月卫星影像用于地表配色。'}]:group===opts[1]?stats.sources:places.sources;
    const note=group===opts[0]?`六边形中心相距 ${geo?.hexKm||25} 公里，使用阿尔伯斯等积投影。海拔来自 0.5° 原始网格，地图按地块中心插值。`:group===opts[1]?`金币对应现价 GDP，市民对应年末常住人口。地块人口、地级 GDP 和省级专题分别按各视角标明的口径绘制。城市值覆盖该市完整行政区。产业专精的判定及资料可在各城市档案中查看。`:`文化与自然奇观收录 UNESCO 中国名录里的 ${countByType('wonder')} 项遗产。跨区域或系列遗产选一个代表点。学院与民用工程为选录，入选口径见下方资料。`;
    if(group==='扩展数据'){
      openDialog('扩展数据来源','ATLAS NOTES','<div class="source-tabs">'+opts.map(s=>attrBtn('data-src',s,h(s),s===group?'chosen':'')).join('')+'</div>'+sourceCards(atlas.sources.filter(s=>!stats.sources.some(x=>x.id===s.id))));
      $('dialog-body').querySelectorAll('[data-src]').forEach(b=>b.onclick=()=>sources(b.dataset.src));return;
    }
    openDialog('数据与来源','ATLAS NOTES',`<div class="source-tabs">${opts.map(s=>attrBtn('data-src',s,h(s),s===group?'chosen':'')).join('')}</div><p class="method-copy">${h(note)}</p>${sourceCards(rows)}<p class="metric-note">地图设计参考 <a href="https://karpathy.ai/usaciv/" target="_blank" rel="noopener noreferrer">USA Civ</a>。城市风景图为意象插画。</p>`);
    $('dialog-body').querySelectorAll('[data-src]').forEach(b=>b.onclick=()=>sources(b.dataset.src));
  }
  function cityStatistics(){
    const {type,id}=current;
    const record=type==='city'?cities.get(id):atlas.row(type,id);
    openDialog(record.name+' · 统计明细','CITY STATISTICS',records.profile(type,record,'statistics'));
    $('dialog-body').querySelectorAll('[data-pick]').forEach(button=>{
      button.onclick=()=>{const [target,key]=button.dataset.pick.split(':');pick(target,key)};
    });
  }
  function nationalReport(key){
    const gdp=key==='gdp',label=gdp?'全国 GDP':'全国人口',unit=gdp?'亿元':'万人',year=national[gdp?'gdpYear':'popYear'];
    const rows=stats.provinces.filter(r=>Number.isFinite(r[key])&&r[gdp?'gdpYear':'popYear']===year).sort((a,b)=>b[key]-a[key]);
    openDialog(label,'全国报告',records.table([[year+' 年全国合计',n(national[key])+' '+unit]])+
      records.heading('同年省级地区排名')+rows.map((r,i)=>attrBtn('data-national-region',r.id,(i+1)+'　'+h(r.name)+'　'+n(r[key])+' '+unit,'dossier-action')).join('')+
      sourceCards(stats.sources.filter(s=>national.sources.includes(s.id))),key);
    $('dialog-body').querySelectorAll('[data-national-region]').forEach(b=>b.onclick=()=>pick('province',b.dataset.nationalRegion));
  }
  function help(){
    openDialog('操作帮助','地图探索',records.table([
      ['拖动 / 双指','平移 / 捏合缩放'],['地图获得焦点后','方向键或 WASD 平移，＋／－ 缩放，Home 回到全国'],
      ['点击城市 / 地块','打开档案；查看统计明细可深入查询'],['全国小地图','点选或拖动定位，保留缩放'],
      ['/ 或 Ctrl / ⌘ + K','搜索地点'],['L / Shift + L','下一个 / 上一个快捷视角'],['R','显示或隐藏设施'],
      ['? / Esc','打开帮助 / 关闭当前弹窗或面板']], '操作','结果')+
      ['pop','gdp'].map(k=>attrBtn('data-report',k,k==='pop'?'全国人口报告':'全国 GDP 报告','dossier-action')).join(''),'help');
    $('dialog-body').querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>nationalReport(b.dataset.report));
  }
  function updateMinimap(){
    const svg=$('mini-atlas'),[x,y,r,b]=geo.bounds;
    if(!svg.firstElementChild){
      svg.setAttribute('viewBox',[x,y,r-x,b-y].join(' '));
      svg.innerHTML=geo.provinces.map(p=>'<path fill="#76917d" stroke="#324b49" stroke-width="5" d="'+p.rings.map(ring=>'M'+ring.map(pt=>pt.join(',')).join('L')+'Z').join('')+'"/>').join('')+'<rect id="mini-view" fill="none" stroke="#ffdb83" vector-effect="non-scaling-stroke" stroke-width="2"/>';
    }
    const start=map.world(0,0),end=map.world(map.width,map.height),rect=$('mini-view');
    Object.entries({x:start[0],y:start[1],width:end[0]-start[0],height:end[1]-start[1]}).forEach(([key,v])=>rect.setAttribute(key,v));
  }
  function miniMove(e){
    const svg=$('mini-atlas'),p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const [x,y,r,b]=geo.bounds;
    map.focus(...geo.unproject(Math.min(r,Math.max(x,p.x)),Math.min(b,Math.max(y,p.y))),map.getZoom());
  }
  function shareMap(){
    const link=new URL(location.href),cam=map.captureView();
    const q=new URLSearchParams({lens,at:[cam.center.x,cam.center.y,cam.zoom].join(','),panel:$('atlas').classList.contains('detail-closed')?'0':'1',
      layers:all('[data-layer]:checked').map(el=>el.dataset.layer).join(','),facility:$('facility-kind').value});
    if(current){q.set('type',current.type);q.set('id',current.id)}
    if(cam.regionId){q.set('region',cam.regionId);q.set('level',cam.regionType)}
    if(cam.selection?.fine)q.set('fine',[cam.selection.fine.x,cam.selection.fine.y].join(','));
    link.hash=q.toString();
    openDialog('分享地图','当前视野','<label>地图链接<input id="map-url" readonly value="'+h(link.href)+'"></label><p class="metric-note">在可访问同一地图地址的浏览器中打开。离线文件需要相同路径。</p><button id="copy-map-url" class="dossier-action">复制链接</button><button id="save-map-image" class="dossier-action">下载地图 PNG</button>','share');
    $('copy-map-url').onclick=async()=>{try{await navigator.clipboard.writeText(link.href);$('copy-map-url').textContent='已复制'}catch{$('map-url').select();$('copy-map-url').textContent='已选中，请复制'}};
    $('save-map-image').onclick=()=>{const a=document.createElement('a');a.download='山河志-地图.png';a.href=map.canvas.toDataURL('image/png');a.click()};
  }
  function readMapLink(newEntry=false){
    const q=new URLSearchParams(location.hash.slice(1)),at=q.get('at')?.split(',').map(Number);
    if(!at||at.length!==3||!at.every(Number.isFinite)||at[2]<.65||at[2]>13||!Object.hasOwn(labels,q.get('lens')))return;
    if(newEntry){
      remember();
      route={view:'map',step:route.step+1,key:++nextEntry};
      history.replaceState({chinaAtlas:route},'');
      if($('dialog').open)$('dialog').close();
      setView('map');
    }
    const t=q.get('type'),id=q.get('id');
    const known=t==='hex'?/^\d+$/.test(id)&&Number(id)<geo.cells.length:index.some(r=>r.type===t&&String(r.id)===id);
    $('atlas').classList.toggle('detail-closed',q.get('panel')==='0');map.resize();
    if(q.has('layers')){
      const chosen=q.get('layers').split(','),layers={};
      all('[data-layer]').forEach(b=>{layers[b.dataset.layer]=b.checked=chosen.includes(b.dataset.layer)});
      const kind=$('facility-kind');if([...kind.options].some(o=>o.value===q.get('facility')))kind.value=q.get('facility');
      map.setLayers({...layers,facilityType:kind.value});
    }
    setLens(q.get('lens'));if(known)selectRecord(t,id,false,false);
    const cam=map.captureView();cam.center={x:at[0],y:at[1]};cam.zoom=at[2];cam.focused=true;
    cam.regionId=null;cam.regionType=null;cam.lastPick=null;
    const level=q.get('level'),region=q.get('region');
    if(['county','prefecture','metro','observedMetro'].includes(level)&&atlas.row(level,region)){cam.regionType=level;cam.regionId=region}
    if(t==='hex'&&cam.selection&&q.has('fine')){
      const xy=q.get('fine').split(',').map(Number);
      if(xy.length===2&&xy.every(Number.isFinite)){
        const [x,y]=xy,pop=window.CIV_CITY_GRID.value(x+2.5,y+2.5);
        cam.selection.fine={x,y,pop};
      }
    }
    const sel=map.restoreView(cam);map.boundPan();map.update();if(sel&&known)renderSelection(sel,false);
  }
  function selectionSources(){
    const t=current?.type,id=current?.id;
    if(records.names[t]||t==='hex'){
      const rec=atlas.row(t,id), ids=new Set([...(Array.isArray(rec?.sources)?rec.sources:[]),rec?.sourceId]);
      let refs=t==='facility'?atlas.sources.filter(s=>ids.has(s.id)):['economy','countyEconomy'].includes(t)?window.CIV_ECONOMY.sources:t==='hex'?[...geo.sources,...window.CIV_CENSUS.sources,...atlas.sources.filter(x=>String(x.id).startsWith('surface')||x.id==='ghsl-pop')]:window.CIV_CENSUS.sources;
      if(['metro','observedMetro','commute','research','parkVisits','livelihood','housing'].includes(t))refs=atlas.sources.filter(s=>ids.has(s.id));
      if(t==='hex'&&atlas.lenses[lens]?.sourceId)refs=[...refs,...atlas.sources.filter(s=>s.id===atlas.lenses[lens].sourceId)];
      if(t==='countyLedger')refs=window.CIV_COUNTY_ECONOMICS.sources;
      if(t==='county'||t==='prefecture'){
        const local=(t==='county'?atlas.countyLife:atlas.prefLife).get(id);
        refs=[...refs,...atlas.sources.filter(s=>local?.sources.includes(s.id)||(t==='county'&&atlas.localCommuting.has(id)&&s.id==='commuting-2017-local'))];
      }
      if(t==='prefecture'&&atlas.registeredByPref.has(id)){
        const ids=new Set(atlas.registeredByPref.get(id).observations.map(o=>o.sourceId));
        refs=[...refs,...atlas.sources.filter(s=>ids.has(s.id))];
      }
      if(t==='county'||t==='prefecture'){
        const health=window.CIV_COUNTY_HEALTH,housing=window.CIV_HOUSING_STOCK;
        if(atlas.historicalRow(health,t,id))refs=[...refs,...atlas.sources.filter(s=>s.id===health.metrics.crudeDeath2010.sourceId)];
        if(atlas.historicalRow(housing,t,id))refs=[...refs,...housing.sources];
        if(t==='county'&&health.under5Reference.byCode[id])refs=[...refs,{title:health.under5Reference.title,url:health.under5Reference.url+'#page='+health.under5Reference.byCode[id]}];
      }
      if(t==='observedMetro')refs=[...refs,...window.CIV_CENSUS.sources,...(window.CIV_COMMUTE_BOUNDARIES?.sources||[])];
      if(t==='metro')refs=[...refs,...window.CIV_METRO_JOBS.sources,...window.CIV_METRO_POP_HISTORY.sources,...window.CIV_METRO_INDUSTRIES.sources,...atlas.sources.filter(s=>window.CIV_METRO_GDP.sourceIds.includes(s.id))];
      if(t==='county'&&atlas.countyEconomicFor(rec))refs=[...refs,...window.CIV_COUNTY_ECONOMICS.sources];
      if(t==='hex'&&lens.startsWith('countyEcon_'))refs=[...refs,...window.CIV_COUNTY_ECONOMICS.sources];
      if(t==='prefecture')refs=[...refs,...window.CIV_ECONOMY.sources,...window.CIV_THEMES.sources.filter(s=>s.id==='college2024')];
      openDialog('数据口径与来源','SOURCE RECORD',sourceCards(refs)+attrBtn('data-all','',ic('database')+'浏览全部扩展来源','dossier-action'));
      $('dialog-body').querySelector('[data-all]').onclick=()=>sources('扩展数据');return;
    }
    const r=t==='city'?cities.get(id):t==='province'?provinces.get(id):points.get(id);
    if(!r){sources(t==='hex'?'地理底图':'统计与产业');return}
    let rows=[];
    if(t==='place'){rows=[{name:r.source,url:r.url,note:r.yearLabel&&r.year?`${r.yearLabel} ${r.year} 年。`:''},{name:'代表点位置',url:r.coordinateUrl,note:r.component||''}]}else{
      const refs=r.sources||[];
      const ids=t==='city'&&r.coordinateSource?[...refs,r.coordinateSource]:refs;
      rows=ids.map(s=>typeof s==='object'?s:stats.sources.find(a=>a.id===s)).filter(Boolean);
    }
    const note=t==='place'?'点位坐标用于定位。系列遗产点击资料可查看其他组成部分。':`经济与人口的行政范围为${r.name}全域。GDP 按当年价格计，人口取年末常住人口。`;
    openDialog(`${r.name} · 资料`,'SOURCE RECORD',`<p class="method-copy">${h(note)}</p>${t!=='place'?`<p class="metric-note">${r.year||''} 年 GDP ${n(r.gdp)} 亿元，年末常住人口 ${n(r.pop)} 万人。</p>`:''}${sourceCards(rows.concat(t==='city'?[...window.CIV_CENSUS.sources,...window.CIV_ECONOMY.sources,...window.CIV_THEMES.sources.filter(s=>s.id==='college2024')]:t==='province'?[...window.CIV_THEMES.sources,...window.CIV_RAIL.sources]:[]))}${attrBtn('data-all','',ic('database')+'浏览全部数据源','dossier-action')}`);
    $('dialog-body').querySelector('[data-all]').onclick=()=>sources(t==='place'?'遗产与工程':'统计与产业');
  }
  function search(){
    openDialog('搜索地点','ATLAS INDEX',`<label class="dialog-search">${ic('search')}<input id="query" autocomplete="off" placeholder="地名、区县代码、机场或其他设施" aria-label="搜索地名、区县代码或设施"></label><div id="results" class="result-list"></div>`);
    const field=$('query'),results=$('results');let found=[];
    function update(){
      const query=field.value.trim().toLowerCase();
      if(query){
        const nameRank=r=>r.name.toLowerCase()===query?2:Number(r.name.toLowerCase().includes(query));
        found=index.filter(r=>[r.name,r.sub,r.search,r.id].join(' ').toLowerCase().includes(query))
          .sort((a,b)=>nameRank(b)-nameRank(a)).slice(0,30);
      }else{
        found=index.filter(r=>['wuhan','beijing','shanghai','whc-440','eng-fast','whc-437'].includes(r.id));
      }
      results.innerHTML=found.length?found.map((r,i)=>attrBtn('data-i',i,ic(r.type==='province'?'map':r.type==='city'?'city':'pagoda')+h(r.name)+`<small>${h(r.sub||bookmarks[r.type])}</small>`)).join(''):'<p class="empty-text">未找到匹配地点。可以尝试省名或地标名称。</p>';
      results.querySelectorAll('button').forEach(b=>b.onclick=()=>choose(+b.dataset.i));
    }
    function choose(i){const r=found[i];if(!r)return;pick(r.type,r.id)}
    field.oninput=update;field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();choose(0)}if(e.key==='ArrowDown'){e.preventDefault();results.querySelector('button')?.focus()}};
    update();field.focus();
  }
  const layerDefs={roadNetwork:'公路网',railNetwork:'铁路网',metros:'功能都市区边界 · 2015',facilities:'民用设施',trade:'所选省主要商品交易往来',freight:'所选省铁路货运去向',cities:'城市',wonders:'地标与奇观',borders:'省级边界',rivers:'河流与湖泊',grid:'六边形网格',labels:'地理注记'};
  function lensOptions(){
    const groups=new Map();
    const land=new Set(['terrain','elevation','landcover','forest','crop','built','water','grass','temp','rain','quakeCount','quakeMax']);
    for(const [id,name] of Object.entries(labels)){
      const group=id.startsWith('cityVA_')?'城市分行业增加值':id.startsWith('registered_')?'城市登记失业人数':id.startsWith('provVA_')?'省级分行业增加值':atlas.lenses[id]?.fine?'城市内部 · 5 公里':id.startsWith('spatial')?'独立格网 · 经济与农业':['roadKm','railKm'].includes(id)?'公路与铁路网':id.startsWith('survey2015_')?'通勤抽样 · 2015县域':id.endsWith('DistanceKm')?'交通设施距离':id.startsWith('freight_')?'分方式货运':id.startsWith('health_')?'人口生命统计':id.startsWith('housing2010_')?'六普住房 · 2010':id.startsWith('livelihood_')?'住房与民生':id.startsWith('commute_')?'城市通勤':id.startsWith('countyEcon_')?'县域经济 · 2022':id.startsWith('yield')?'文明产出 · 格网估算':land.has(id)?'地形、气候与灾害':id.startsWith('theme_')?(window.CIV_THEMES.metrics[id.slice(6)]?.topic||'省级统计')+' · 省级':
        ['gdp','provinceGDP','provincePopulation','urbanization','secondaryShare','gdpPerCapita'].includes(id)&&id!=='gdp'?'省级经济与人口':
        id==='gdp'||id.startsWith('econ_')||id.startsWith('jobs_')?'地级城市 · 2018':
        ['plantMW','airportPax','portCargo','mineralSites'].includes(id)?'设施 · 点位汇总':'人口与社会';
      if(!groups.has(group))groups.set(group,[]);
      groups.get(group).push('<option value="'+h(id)+'">'+h(name)+'</option>');
    }
    return [...groups].map(([name,options])=>'<optgroup label="'+h(name)+'">'+options.join('')+'</optgroup>').join('');
  }
  $('layer-options').innerHTML=Object.entries(layerDefs).map(([key,label])=>`<label class="layer-row">${h(label)}<input type="checkbox" data-layer="${key}" ${['facilities','trade','freight','metros','roadNetwork','railNetwork'].includes(key)?'':'checked'}></label>`).join('')+`<label class="extra-lens">地图视角<select id="extended-lens">${lensOptions()}</select></label>`;
  const facilityKinds={power:'电厂',mine:'历史矿产地',airport:'民用机场',port:'港口',park:'国家公园',campus:'高校'};
  const availableKinds=new Set(atlas.rows('facility').map(f=>f.type));
  const kindSelect=document.createElement('label');kindSelect.className='extra-lens';
  kindSelect.innerHTML='设施类型<select id="facility-kind"><option value="all">所有设施</option>'+
    Object.entries(facilityKinds).filter(([k])=>availableKinds.has(k)).map(([k,label])=>'<option value="'+k+'">'+h(label)+'</option>').join('')+'</select>';
  $('layer-options').appendChild(kindSelect);
  $('facility-kind').onchange=e=>{
    document.querySelector('[data-layer="facilities"]').checked=true;
    map?.setLayers({facilities:true,facilityType:e.target.value});
  };
  $('extended-lens').onchange=e=>{setLens(e.target.value);$('layers').hidden=true;$('layers-toggle').setAttribute('aria-expanded','false')};
  all('[data-layer]').forEach(b=>b.onchange=()=>map?.setLayers({[b.dataset.layer]:b.checked}));
  all('[data-lens]').forEach(b=>b.onclick=()=>setLens(b.dataset.lens));
  $('sources-open').onclick=$('sources-bottom').onclick=()=>sources(sourceGroup);$('dialog-close').onclick=dismissDialog;
  $('dialog').addEventListener('cancel',e=>{e.preventDefault();dismissDialog()});
  $('dialog').addEventListener('click',e=>{if(e.target!==$('dialog'))return;const rect=$('dialog').getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)dismissDialog()});
  $('nav-advisors').onclick=showAdvisors;$('nav-map').onclick=showMap;$('nav-explorer').onclick=()=>showExplorer();document.querySelector('.brand').onclick=e=>{e.preventDefault();showMap()};
  $('zoom-in').onclick=()=>map?.zoomBy(1.45);$('zoom-out').onclick=()=>map?.zoomBy(1/1.45);$('zoom-home').onclick=()=>map?.reset();
  $('collapse-detail').onclick=()=>$('atlas').classList.add('detail-closed');$('open-detail').onclick=()=>$('atlas').classList.remove('detail-closed');
  $('layers-toggle').onclick=()=>{const show=$('layers').hidden;$('layers').hidden=!show;$('layers-toggle').setAttribute('aria-expanded',String(show))};
  $('legend-toggle').onclick=()=>{legend();const show=$('legend-content').hidden;$('legend-content').hidden=!show;$('legend-toggle').setAttribute('aria-expanded',String(show))};
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.map-tools')){$('layers').hidden=true;$('layers-toggle').setAttribute('aria-expanded','false')}});
  $('search-open').onclick=search;
  $('map-help').onclick=help;$('share-map').onclick=shareMap;
  all('.national-yields [data-report]').forEach(b=>b.onclick=()=>nationalReport(b.dataset.report));
  $('mini-toggle').onclick=()=>{const panel=$('mini-panel');panel.hidden=!panel.hidden;$('mini-toggle').setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)updateMinimap()};
  $('mini-atlas').onpointerdown=e=>{if(e.button===0){e.currentTarget.setPointerCapture(e.pointerId);miniMove(e)}};
  $('mini-atlas').onpointermove=e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))miniMove(e)};

  document.addEventListener('keydown',e=>{
    if($('dialog').open)return;
    if(e.key!=='Escape'&&(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||e.target.isContentEditable))return;
    if(e.key==='?'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();help();return}
    if(view==='map'&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
      if(e.key.toLowerCase()==='l'){
        const keys=all('[data-lens]').map(b=>b.dataset.lens),i=keys.indexOf(lens);
        setLens(keys[(i+(e.shiftKey?-1:1)+keys.length)%keys.length]);e.preventDefault();return;
      }
      if(e.key.toLowerCase()==='r'){document.querySelector('[data-layer="facilities"]').click();e.preventDefault();return}
    }
    if((e.key==='/'&&!e.ctrlKey&&!e.metaKey)||((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')){
      e.preventDefault();search();return;
    }
    if(e.key!=='Escape'||view!=='map')return;
    if(!$('layers').hidden){
      $('layers').hidden=true;$('layers-toggle').setAttribute('aria-expanded','false');
      $('layers-toggle').focus({preventScroll:true});
    }else if(!$('mini-panel').hidden){$('mini-toggle').click()}else if(!$('legend-content').hidden){
      $('legend-content').hidden=true;$('legend-toggle').setAttribute('aria-expanded','false');
      $('legend-toggle').focus({preventScroll:true});
    }else if(!$('atlas').classList.contains('detail-closed')){
      $('collapse-detail').click();$('open-detail').focus({preventScroll:true});
    }
  });
  if(window.innerWidth<=760)$('atlas').classList.add('detail-closed');
  try{map=new window.CivMap($('map'),{onSelect:renderSelection,onViewChange:updateScale});updateScale();legend()}
  catch(error){$('map').innerHTML='<p class="map-error">地图未能加载。请重新打开地图文件，或从数据图鉴浏览原始记录。</p>';console.error(error)}
  if(cities.has('wuhan'))renderSelection({type:'city',id:'wuhan'},false);
  if(map)readMapLink();
  $('grid-status').textContent=`${n(geo?.hexKm||25)} 公里六边形 · ${n(geo?.cells?.length||0,0)} 个地块`;
})();
