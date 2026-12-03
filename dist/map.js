/* China Civilization Atlas. All geometry is projected in kilometres; canvas units are CSS pixels. */
(() => {
  'use strict';
  const TAU = 2 * Math.PI;
  const ROOT3 = Math.sqrt(3);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const mix = (a, b, amount) => a.map((c, i) => c + (b[i] - c) * amount);
  const serif = '"Songti SC", "Noto Serif CJK SC", "STSong", Georgia, serif';
  const sans = '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", "Noto Sans CJK SC", system-ui, sans-serif';
  const cityOrder = ['wuhan','beijing','shanghai','urumqi','lhasa','chongqing','xian','guangzhou',
    'harbin','kunming','chengdu','hongkong','taipei','lanzhou','hohhot','nanjing','shenyang',
    'changsha','hangzhou','shenzhen','guiyang','nanning','haikou','jinan','fuzhou','xining'];
  const cityRank = new Map(cityOrder.map((id, i) => [id, i]));
  const historicSites = ['whc-438','whc-707','whc-437','whc-440','whc-1414','whc-1003','whc-640',
    'whc-637','whc-703','whc-779','whc-811','whc-912','whc-1113','whc-1213','whc-881'];
  const siteRank = new Map(historicSites.map((id, i) => [id, i]));
  const countryNames = [
    [102.3,46.7,'蒙　古'],[95.7,57.5,'俄罗斯'],[142,47,'俄罗斯'],[65.7,46.3,'哈萨克斯坦'],
    [78.3,22.8,'印　度'],[96.2,21.2,'缅　甸'],[127.2,36,'韩国'],[138.3,36.5,'日　本'],
    [100.7,15.2,'泰国'],[107.7,15.0,'越南'],[127,40.1,'朝鲜'],[84.5,28.4,'尼泊尔']
  ];
  const landNames = [
    [82.7,38.6,'塔里木盆地',-.035],[88.6,32.7,'青 藏 高 原',-.075],[112.6,43,'内蒙古高原',-.23],
    [102.2,38.4,'河西走廊',.22],[108.1,36.6,'黄土高原',.07],[129.1,46.8,'东北平原',-.22],
    [118.5,27.5,'武夷山',-.5],[99,30,'横断山脉',-.92],[91.9,28.3,'喜马拉雅山脉',.08]
  ];
  const seaNames = [[124.6,26.8,'东　海',-.16],[115.7,16.4,'南　海',0],
    [123.1,34.8,'黄　海',-.12],[132.2,38.9,'日本海',-.3]];
  const palettes = {
    gdp: [[184,157,105],[222,194,112],[212,147,63],[158,89,46],[106,53,41]],
    population: [[210,208,153],[164,193,139],[108,162,133],[65,124,116],[38,86,93]],
    elevation: [[128,163,108],[187,185,125],[209,169,113],[177,134,109],[221,217,194]],
    density: [[218,207,154],[177,186,132],[126,163,122],[81,131,114],[46,91,98]],
    urbanization: [[212,203,151],[175,188,140],[126,169,146],[81,140,141],[53,99,125]],
    secondaryShare: [[210,192,152],[197,173,141],[178,145,137],[151,117,132],[107,86,120]],
    gdpPerCapita: [[230,211,158],[212,177,104],[187,137,81],[151,103,79],[104,75,76]]
  };
  const binStops = {
    gdp:[0,20000,45000,80000,130000],population:[0,2000,4000,7000,10000],
    elevation:[0,500,1600,3400,5300],density:[0,100,300,600,1200],gdpPerCapita:[0,55000,85000,125000,185000],urbanization:[0,40,60,75,90],secondaryShare:[0,20,30,40,50]
  };
  const toRGB = (c, step=3) => 'rgb('+c.map(v => clamp(Math.round(v/step)*step,0,255)).join(',')+')';
  const missingElevation=toRGB([140,144,122],1), missingMetric=toRGB([139,145,128],1);
  const normalize = value => String(value??'').trim();
  function metricOf(province, lens) {
    if (!province) return null;
    if(lens==='secondaryShare')return province.shares?.[1] ?? null;
    const value = province[lens==='population'?'pop':lens];
    return value == null || !Number.isFinite(+value) ? null : +value;
  }
  function ramp(stops, colors, value) {
    if(value<=stops[0]) return colors[0];
    for(let i=1;i<stops.length;i++){
      if(value<=stops[i]) return mix(colors[i-1], colors[i], (value-stops[i-1])/(stops[i]-stops[i-1]));
    }
    return colors[colors.length-1];
  }
  function hash(x,y) {
    const t=Math.sin(x*.02713+y*.03747)*43758.5453;
    return t-Math.floor(t);
  }
  function terrainBand(e) {
    if (e==null||!Number.isFinite(+e)) return '海拔缺测';
    if(e<0) return '海平面以下';
    if(e<500) return '低海拔地带';
    if(e<1500) return '中低海拔地带';
    if(e<3500) return '高海拔地带';
    return '极高海拔地带';
  }
  function geoPath(lines, closed) {
    const path = new Path2D();
    for (const line of lines||[]) {
      if (!line || line.length<2 || !Array.isArray(line[0])) continue;
      path.moveTo(line[0][0],line[0][1]);
      for(let i=1;i<line.length;i++) path.lineTo(line[i][0], line[i][1]);
      if(closed) path.closePath();
    }
    return path;
  }
  function interiorPoint(rings) {
    // A horizontal cut through a ring has alternating outside/inside intervals.
    const ys=rings[0].map(point=>point[1]);
    const y=(Math.min(...ys)+Math.max(...ys))/2, crossings=[];
    for(const ring of rings){
      let a=ring[ring.length-1];
      for(const b of ring){
        if((a[1]>y)!==(b[1]>y))crossings.push(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]));
        a=b;
      }
    }
    crossings.sort((a,b)=>a-b);
    let best=0;
    for(let i=2;i<crossings.length;i+=2){
      if(crossings[i+1]-crossings[i]>crossings[best+1]-crossings[best])best=i;
    }
    return [(crossings[best]+crossings[best+1])/2,y];
  }
  function addHex(path,x,y,r) {
    const a = r*ROOT3/2;
    path.moveTo(x,y-r);path.lineTo(x+a,y-r/2);path.lineTo(x+a,y+r/2);
    path.lineTo(x,y+r);path.lineTo(x-a,y+r/2);path.lineTo(x-a,y-r/2);path.closePath();
  }
  function polygon(ctx,points,fill,stroke,width=1){
    ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);
    for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]); ctx.closePath();
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
  }
  function line(ctx,points,stroke,width=1){
    ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);
    for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0],points[i][1]);
    ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
  }
  function stampBlock(ctx,x,y,w,h,d,tone='#d4b67d'){
    polygon(ctx,[[x-w,y],[x,y+2.3],[x,y+2.3-h],[x-w,y-h]],tone,'#495044',.65);
    polygon(ctx,[[x,y+2.3],[x+d,y],[x+d,y-h],[x,y+2.3-h]],'#756a51','#495044',.65);
    polygon(ctx,[[x-w,y-h],[x+w/4,y-h-2.2],[x+d,y-h],[x,y+2.3-h]],'#efe1a9','#495044',.65);
  }
  function roof(ctx,x,y,w){
    polygon(ctx,[[x-w,y+2],[x-w*.42,y-.3],[x-1.5,y-4],[x+1,y-4.6],[x+w*.55,y-.6],[x+w,y+.1],[x+1,y+4],[x-w*.75,y+3]],
      '#737b66','#3e514a',.75);
    line(ctx,[[x-w,y+2],[x+1,y+3.9],[x+w,y+.15]],'#eee3b5',1);
  }
  function cityPennant(ctx,active){
    polygon(ctx,[[-4.8,2.2],[-.9,-.7],[4.8,1.2],[1.2,4.3]],'#b5ad78','#465544',.6);
    stampBlock(ctx,0,1.7,3.1,3.7,2.8,'#d4b67e');
    polygon(ctx,[[-3.6,-1.9],[-.3,-4.5],[3.3,-2.8],[.3,-.5]],'#859481','#405244',.6);
    line(ctx,[[.4,-3],[.4,-9.3]],'#374c42',1);
    polygon(ctx,[[.6,-9.1],[5.2,-8.2],[4.1,-6.6],[.6,-7]], active?'#dbad62':'#b57a55','#5c5844',.48);
  }
  function wonderStamp(ctx,icon){
    ctx.save();
    ctx.lineCap='round';ctx.lineJoin='round';
    ctx.fillStyle='rgba(40,47,31,.22)';ctx.beginPath();ctx.ellipse(1,3,10,3.2,-.13,0,TAU);ctx.fill();
    if(icon==='cave'){
      polygon(ctx,[[-9,3],[-8,-5],[-4,-9],[0,-8],[4,-10],[8,-6],[7,2],[1,4]],'#b89a70','#686852',.75);
      polygon(ctx,[[2,-8],[5,-9],[7,-6],[6,1],[3,2]],'#9a805f');
      polygon(ctx,[[-8,-5],[-4,-9],[0,-8],[-1,-6],[-4,-6]],'#dcc294');
      for(const x of [-6,-2.2,2]){
        ctx.fillStyle='#5f5947';ctx.beginPath();ctx.arc(x,-.7,1.25,Math.PI,TAU);ctx.lineTo(x+1.25,1.2);ctx.lineTo(x-1.25,1.2);ctx.fill();
      }
      line(ctx,[[-8,2.7],[2,3.4],[7,1.7]],'#e2c395',.8);
    } else if(icon==='wetland'){
      polygon(ctx,[[-9,1],[-4,-3],[1,-4],[9,-1],[5,3],[-1,4]],'#89b3a0','#557969',.75);
      line(ctx,[[-7,1],[-4,1.5],[-2,.8],[1,1.2]],'#d0d9b5',.85);
      for(const x of [-5,-3,3]){
        line(ctx,[[x+1,1],[x,-5]],'#566f50',.95);line(ctx,[[x,-5],[x-.45,-6.4]],'#a8875d',1.2);
      }
    } else if(icon==='mountain'){
      polygon(ctx,[[-9,3],[-4,-3],[-2,-8],[0,-6],[2,-12],[5,-3],[8,2],[2,4]],'#879077','#435948',.85);
      polygon(ctx,[[-6,1],[-2,-8],[0,-6],[2,-12],[3,-6],[2,-7],[0,-3],[-1,-4],[-3,0]],'#eeebc8');
      polygon(ctx,[[2,-12],[3,-6],[7,1],[2,3],[4,0]],'#657358');
    } else if(icon==='bridge'){
      line(ctx,[[-8,2],[8,-1]],'#485952',1.5);line(ctx,[[-5,2],[-5,-5]],'#e7d0a2',1.5);
      line(ctx,[[4,0],[4,-6.9]],'#e7d0a2',1.5);
      line(ctx,[[-9,1],[-5,-5],[-2,-1],[1,-2],[4,-7],[8,-2]],'#e6c590',.8);
    } else if(icon==='dam'){
      polygon(ctx,[[-9,-4],[2,-6],[8,-4],[6,1],[-4,3],[-8,2]],'#b6b6a2','#53685e',.8);
      for(const x of [-5,-2,1,4])line(ctx,[[x,-4],[x-1,1]],'#e3d9ae',.85);
      line(ctx,[[-9,4],[-4,3],[-1,4],[3,2],[7,1]],'#8fc3b7',1.5);
    } else if(icon==='airport'){
      polygon(ctx,[[0,-9],[1,-3],[7,1],[7,2],[1,0],[1,3],[3,5],[0,4],[-2,5],[-1,2],[-1,0],[-7,3],[-7,2],[-1,-3]],'#e0d6aa','#546558',.75);
    } else if(icon==='port'){
      polygon(ctx,[[-8,0],[-1,-3],[8,-2],[5,2],[-3,4]],'#8d6850','#43594f',.8);
      line(ctx,[[-3,-2],[-3,-8],[3,-9],[5,-6]],'#e7bd80',1.4);
      line(ctx,[[-3,-7],[2,-8],[2,-5]],'#4f5b4e',.8);
    } else if(icon==='station'){
      stampBlock(ctx,0,2,6,4.8,5.5);roof(ctx,0,-3.4,7.7);
      for(const x of [-4,-1.6])line(ctx,[[x,-.7],[x,1]],'#5b6555',.9);
    } else if(icon==='wall'){
      polygon(ctx,[[-10,-1],[-6,-2],[-2,0],[3,-4],[7,-5],[9,-3],[3,-2],[-1,3],[-7,1],[-10,2]],'#c9b47f','#51574b',.85);
      stampBlock(ctx,-6,1,2.5,5,2.2);stampBlock(ctx,4,-1,2.6,5.5,2.2);
      [-7,-5.5,3,4.6].forEach((x,i)=>line(ctx,[[x,(i>1?-7.5:-5.5)],[x,(i>1?-6.1:-4.1)]],'#f4dba0',1));
    } else if(icon==='telescope'){
      polygon(ctx,[[-1,-3],[2,-5],[0,1],[4,3],[-5,3]],'#a6b3a4','#526157',.8);
      ctx.translate(0,-6);ctx.rotate(-.5);ctx.beginPath();ctx.ellipse(0,0,7,3,0,0,Math.PI);ctx.fillStyle='#b6c5b5';ctx.fill();ctx.strokeStyle='#5c705f';ctx.stroke();
      line(ctx,[[-7,0],[6,0],[1,-3],[-6,0]],'#eee6bd',.9);
    } else if(icon==='university'||icon==='ruins'){
      stampBlock(ctx,0,2,6,4.8,5);roof(ctx,0,-3,7);line(ctx,[[-4,-1],[-4,1]],'#7e634d',1);line(ctx,[[-1,0],[-1,2]],'#7e634d',1);
    } else if(icon==='garden'||icon==='village'){
      stampBlock(ctx,-3,2,4,3.4,3);roof(ctx,-3,-1.8,5.6);
      stampBlock(ctx,3,0,4,3.4,3);roof(ctx,3,-3.8,5.6);
    } else if(icon==='palace'){
      stampBlock(ctx,0,2,6.8,4,6.2,'#c28f67');roof(ctx,0,-2.8,9);
      stampBlock(ctx,0,-4,3,2.7,3);roof(ctx,0,-7,5.5);
    } else {
      stampBlock(ctx,0,2.7,4.3,5,3.8,'#c8996e');roof(ctx,0,-2,6);
      stampBlock(ctx,0,-3,2.6,3.2,2.4,'#d4ae7a');roof(ctx,0,-6,4.7);
      line(ctx,[[0,-9],[0,-12]],'#4e5848',.85);
    }
    ctx.restore();
  }

  class CivMap {
    constructor(container,options={}) {
      this.host = typeof container==='string'?document.querySelector(container):container;
      this.options=options;
      this.geo=window.CIV_GEO;
      if(!this.host||!this.geo) throw new Error('地图缺少容器或地理数据。');
      this.canvas=document.createElement('canvas');
      this.canvas.tabIndex=0;
      this.canvas.setAttribute('role','application');
      this.canvas.setAttribute('aria-label','中华文明交互地图。方向键平移，加减键缩放，Home 键查看全国。');
      this.canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none;cursor:grab;outline-offset:-3px;';
      this.host.append(this.canvas);
      this.ctx=this.canvas.getContext('2d',{alpha:false});
      this.homeZoom=1;
      this.zoom=1;
      this.lens='terrain';
      this.layers={metros:false,facilities:false,facilityType:'all',freight:false,cities:true,wonders:true,borders:true,rivers:true,labels:true,grid:true};
      this.raf=null;this.width=0;this.height=0;this.focused=false;
      this.pointers=new Map();this.hits=[];this.drag=null;this.pinch=null;
      this.colorCache=new Map();
      this.provinceStats = new Map((window.CIV_STATS?.provinces||[]).map(p=>[normalize(p.id),p]));
      this.atlas=window.CivAtlas;
      this.cities=(window.CIV_STATS?.cities||[]).map(r=>this.anchor(r,'city'));
      this.places=(window.CIV_PLACES?.items||[]).map(r=>this.anchor(r,'wonder'));
      this.extraAnchors = new Map();
      for(const type of ['prefecture','facility']){
        const points=this.atlas.rows(type).filter(r=>Number.isFinite(r.lon)&&Number.isFinite(r.lat))
          .map(r=>this.anchor(r,type));
        if(type==='facility'){
          const order={park:0,airport:1,port:2,campus:3,mine:4,power:5};
          const size=a=>a.record.passengers??a.record.cargoWanTonnes??a.record.capacityMW??0;
          points.sort((a,b)=>(order[a.record.type]-order[b.record.type])||size(b)-size(a));
        }
        this.extraAnchors.set(type,points);
      }
      this.active = this.cities.find(c=>c.id==='wuhan'||c.record.name==='武汉') || null;
      this.initializeGeo();
      this.bindEvents();
      this.resizeObserver=new ResizeObserver(()=>this.resize());
      this.resizeObserver.observe(this.host);
      this.resize();
    }
    anchor(record,type) {
      const lon=Number(record.lon), lat=Number(record.lat);
      const [x,y]=this.geo.project(lon,lat);
      const locality=String(record.location||'').split(' · ')[0];
      const named=type==='wonder'&&locality.length>=2?this.geo.provinces.find(p=>p.name.startsWith(locality)):null;
      return {id:String(record.id),type,lon,lat,x,y,record,province:record.provinceId||named?.code||null};
    }
    initializeGeo(){
      const g=this.geo;
      this.provinces=(g.provinces||[]).map(p=>({...p,path:geoPath(p.rings,true)}));
      this.provinceById=new Map(this.provinces.map(p=>[normalize(p.code),p]));
      this.national=new Path2D();
      for(const p of this.provinces)this.national.addPath(p.path);
      this.outline=g.outline?.length?geoPath(g.outline,true):null;
      this.land=geoPath(g.land,true);this.rivers=geoPath(g.rivers,false);
      this.dashes=geoPath(g.dashes,false);
      this.grid=new Path2D();
      this.r=g.radius||25/ROOT3;
      this.widthKm=this.r*ROOT3;this.heightKm=this.r*1.5;
      this.buckets=new Map();
      this.cells=(g.cells||[]).map((a,index)=>{
        const [x,y,province,elevation,shade]=a;
        const [lon,lat]=g.unproject(x,y);
        const c={index,x,y,province:normalize(province),elevation,shade:shade||0,lon,lat,
          noise:hash(x,y),tint:this.tint(lon,lat)};
        if(x!=null&&y!=null){
          const key=[Math.floor(x/52),Math.floor(y/52)].join(',');
          if(!this.buckets.has(key))this.buckets.set(key,[]);
          this.buckets.get(key).push(c);
        }
        return c;
      });
      this.relief=new Map();this.peaks=[];
      for(const c of this.cells) {
        const {x,y}=c;
        const east=this.nearCell(x+this.widthKm,y,5);
        const nw=this.nearCell(x-this.widthKm*.5,y-this.heightKm,5);
        const se=this.nearCell(x+this.widthKm*.5,y+this.heightKm,5);
        const sw=this.nearCell(x-this.widthKm*.5,y+this.heightKm,5);
        const e=c.elevation??0, near=[east,nw,se,sw].filter(a=>a?.elevation!=null);
        const ridge=near.length?e-near.reduce((v,o)=>v+o.elevation,0)/near.length:0;
        c.rough=near.length?Math.max(e,...near.map(a=>a.elevation))-Math.min(e,...near.map(a=>a.elevation)):0;
        c.light=clamp(((se?.elevation??e)-(nw?.elevation??e))/1000+((east?.elevation??e)-e)/1800,-1,1);
        if(e>800 && ridge>Math.max(80,230-c.noise*140) && c.rough>260 && c.noise>.24) this.peaks.push(c);
        const h=this.r*ROOT3*.5;
        this.grid.moveTo(x-h,y-this.r*.5);this.grid.lineTo(x,y-this.r);
        this.grid.lineTo(x+h,y-this.r*.5);this.grid.lineTo(x+h,y+this.r*.5);
      }
      this.backgroundPaths=this.backgroundTerrain();
      this.citySorted=[...this.cities].sort((a,b)=>(cityRank.get(a.id)??80)-(cityRank.get(b.id)??80)||(b.record.pop??0)-(a.record.pop??0));
      this.placeSorted=[...this.places].sort((a,b)=>(siteRank.get(a.id)??50)-(siteRank.get(b.id)??50)||
        (Number(a.record.year)||2500)-(Number(b.record.year)||2500));
      const sums=new Map();
      for(const c of this.cells){
        const t=sums.get(c.province)||{x:0,y:0,n:0};t.x+=c.x;t.y+=c.y;t.n++;sums.set(c.province,t);
      }
      this.provinceLabels=this.provinces.map(p=>{
        const t=sums.get(normalize(p.code));
        let center=t&&[t.x/t.n,t.y/t.n];
        if(!center||!this.ctx.isPointInPath(p.path,...center,'evenodd'))center=interiorPoint(p.rings);
        p.center=center;
        const text=p.name.replace(/壮族自治区|回族自治区|维吾尔自治区|特别行政区|自治区|省|市$/g,'');
        return {x:center[0],y:center[1],text,angle:0,kind:'province',n:t?.n||0};
      }).sort((a,b)=>b.n-a.n);
      this.labels=[...countryNames.map(a=>this.label(a,'country')),...landNames.map(a=>this.label(a,'land')),...seaNames.map(a=>this.label(a,'sea'))];
      const longitudeBands=[75,85,95,105,115,125,135];const latitudeBands=[15,25,35,45,55];
      this.graticule=new Path2D();
      for(const lon of longitudeBands)for(let lat=5;lat<=66;lat+=1){
        const pt=g.project(lon,lat);if(lat===5)this.graticule.moveTo(...pt);else this.graticule.lineTo(...pt);
      }
      for(const lat of latitudeBands)for(let lon=48;lon<=155;lon+=1){
        const pt=g.project(lon,lat);if(lon===48)this.graticule.moveTo(...pt);else this.graticule.lineTo(...pt);
      }
    }
    label(a,kind){const [x,y]=this.geo.project(a[0],a[1]);return{x,y,text:a[2],angle:a[3]||0,kind};}
    tint(lon,lat) {
      if(!this.tintGrid&&window.CIV_TINT)this.tintGrid={...window.CIV_TINT,decoded:atob(window.CIV_TINT.values)};
      const t=this.tintGrid;
      if(!t)return [.43,.52];
      const i=Math.round((lon-t.west)/t.step),j=Math.round((t.north-lat)/t.step);
      if(i<0||j<0||i>=t.cols||j>=t.rows)return [.43,.52];
      const v=t.decoded.charCodeAt(j*t.cols+i);return [(v>>4)/15,(v&15)/15];
    }
    backgroundTerrain(){
      const groups=new Map(), spacing=50, r=spacing/ROOT3;
      const b=this.geo.bounds;
      const minX=b[0]-3500,maxX=b[2]+3500,minY=b[1]-2400,maxY=b[3]+2000;
      for(let row=Math.floor(minY/(r*1.5)); row<maxY/(r*1.5)+1; row++){
        const y=row*r*1.5, offset=(Math.abs(row)%2)*spacing/2;
        for(let col=Math.floor(minX/spacing); col<maxX/spacing+1; col++){
          const x=col*spacing+offset;const [lon,lat]=this.geo.unproject(x,y);
          if(!(lon>=55&&lon<=150&&lat>=4&&lat<=61))continue;
          const [d,l]=this.tint(lon,lat);
          const land=mix([103,119,101],[152,145,121],d*.83+l*.16);
          const grain=(l-.5)*19+(hash(x,y)-.5)*3.2;
          const weight=clamp(Math.min(lon-55,150-lon,lat-4,61-lat)/4.2,0,1);
          const key=toRGB(mix([135,146,130],land.map(v=>v+grain),weight),3);
          if(!groups.has(key))groups.set(key,new Path2D());
          addHex(groups.get(key),x,y,r*1.013);
        }
      }
      return groups;
    }
    nearCell(x,y,maxDist=this.r*1.12){
      const gx=Math.floor(x/52),gy=Math.floor(y/52);
      let best=null,dist=maxDist*maxDist;
      for(let col=gx-1;col<=gx+1;col++) for(let row=gy-1;row<=gy+1;row++){
        const group=this.buckets.get(col+','+row);
        if(!group)continue;
        for(const c of group){const d=(x-c.x)**2+(y-c.y)**2;if(d<=dist){best=c;dist=d;}}
      }
      return best;
    }
    tileColor(c,lens){
      const layer=this.atlas.lenses[lens];
      if(layer){
        const value=this.atlas.value(lens,c.index);
        if(value==null)return missingMetric;
        if(layer.classes)return layer.classes[value]||missingMetric;
        if(!layer.rgb)layer.rgb=layer.colors.map(s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)));
        return toRGB(ramp(layer.stops,layer.rgb,value),3);
      }
      const e=c.elevation, [dry,luma]=c.tint;
      let rgb;
      if(lens==='terrain'){
        const d=clamp(dry*.82+luma*.18,0,1);
        const humid=mix([83,131,86],[152,177,105],clamp(luma*1.75,0,1));
        const arid=mix([176,144,89],[232,196,129],clamp(luma*1.25,0,1));
        rgb=mix(humid,arid,d);
        if(e>550)rgb=mix(rgb,[156,147,111],Math.min(.3,(e-550)/4200));
        if(e>2800)rgb=mix(rgb,[172,146,123],clamp((e-2800)/3600,0,.46));
        if(e>4600)rgb=mix(rgb,[235,228,198],clamp((e-4600)/1550,0,.94));
      }else if(lens==='elevation'){
        if(e==null)return missingElevation;
        rgb=ramp(binStops.elevation,palettes.elevation,Math.max(0,e));
      }else{
        const val=metricOf(this.provinceStats.get(c.province),lens);
        if(val==null)return missingMetric;
        rgb=ramp(binStops[lens],palettes[lens],val);
      }
      const terrain=lens==='terrain'||lens==='elevation';
      const relief=terrain?(c.light*23+c.shade*12):c.light*4;
      const grain=c.noise*(terrain?7:3.8)-(terrain?3.5:1.9);
      return toRGB(rgb.map(v=>v+relief+grain),terrain?6:3);
    }
    tilePaths(lens){
      if(this.colorCache.has(lens))return this.colorCache.get(lens);
      const groups=new Map();
      for(const c of this.cells) {
        const key=this.tileColor(c,lens);
        if(!groups.has(key))groups.set(key,new Path2D());
        addHex(groups.get(key),c.x,c.y,this.r*1.017);
      }
      if(this.colorCache.size>=4)this.colorCache.delete(this.colorCache.keys().next().value);
      this.colorCache.set(lens,groups);return groups;
    }
    resize(){
      const rect=this.host.getBoundingClientRect();
      const w=Math.round(rect.width),h=Math.round(rect.height);
      if(!w||!h)return;
      const dpr=clamp(window.devicePixelRatio||1,1,2);
      const closed=this.host.closest('.atlas')?.classList.contains('detail-closed');
      const panelChanged=this.width>0&&this.panelClosed!==closed;
      this.panelClosed=closed;
      if(w===this.width && h===this.height && dpr===this.dpr)return;
      let anchor,screen,scale;
      if(panelChanged){
        anchor=this.lastPick||this.active||this.center;
        screen=this.pixel(anchor.x,anchor.y);
        if(!this.visible(...screen,0)){anchor=this.center;screen=[this.width/2,this.height/2]}
        if(w<this.width)screen[0]=clamp(screen[0],Math.min(18,w/2),Math.max(w/2,w-24));
        if(h<this.height)screen[1]=clamp(screen[1],Math.min(20,h/2),Math.max(h/2,h-48));
        scale=this.base*this.zoom;
      }
      this.width=w;this.height=h;this.dpr=dpr;
      this.canvas.width=Math.round(w*dpr);this.canvas.height=Math.round(h*dpr);
      const [west,north,east,south]=this.geo.bounds;
      const marginX=w<600?17:Math.min(52,w*.055);
      const top=h<460?20:Math.min(52,h*.065),bottom=h<460?43:Math.min(72,h*.087);
      this.base=Math.min((w-2*marginX)/(east-west), (h-top-bottom)/(south-north));
      this.home={x:(west+east)/2,y:(north+south)/2+(bottom-top)/this.base/2};
      if(panelChanged){
        this.zoom=clamp(scale/this.base,.65,13);
        this.center={x:anchor.x-(screen[0]-w/2)/(this.base*this.zoom),y:anchor.y-(screen[1]-h/2)/(this.base*this.zoom)};
        this.focused=true;
      }else if(!this.center||!this.focused)this.center={...this.home};
      this.pattern=null;this.update();
    }
    getZoom(){return this.zoom;}
    metersPerPixel(){return 1000/(this.base*this.zoom);}
    getLegend(){
      const layer=this.atlas.lenses[this.lens];
      if(layer){
        const marks=layer.classes?Object.entries(layer.classes).map(([label,color])=>({label,color})):
          layer.stops.map((s,i)=>({color:layer.colors[i],label:s.toLocaleString('zh-CN',{maximumFractionDigits:2})+' '+layer.unit}));
        return [...marks,{color:missingMetric,label:'缺少记录'}];
      }
      if(this.lens==='terrain')return [{color:'#8ca468',label:'植被色调'},{color:'#c9ad76',label:'干旱色调'},{color:'#dbd4b5',label:'高山色调'}];
      const labels={
        elevation:['0','500','1,600','3,400','5,300+ 米'],
        gdp:['0','2','4.5','8','13+ 万亿元'],
        population:['0','2,000','4,000','7,000','10,000+ 万人'],
        density:['0','100','300','600','1,200+ 人/km²'],
        gdpPerCapita:['0','5.5','8.5','12.5','18.5+ 万元'],
        urbanization:['0','40','60','75','90+ %'],secondaryShare:['0','20','30','40','50+ %']
      };
      const ramp=palettes[this.lens].map((color,i)=>({color:toRGB(color,1),label:labels[this.lens][i]}));
      return [...ramp,this.lens==='elevation'?{color:missingElevation,label:'海拔缺测'}:{color:missingMetric,label:'暂无统计数据'}];
    }
    update(notify=true){
      if(notify && this.base)this.options.onViewChange?.({zoom:this.zoom,kmPerPixel:this.metersPerPixel()/1000});
      if(this.raf==null)this.raf=requestAnimationFrame(()=>{this.raf=null;this.draw();});
    }
    world(px,py){return [this.center.x+(px-this.width/2)/(this.base*this.zoom),this.center.y+(py-this.height/2)/(this.base*this.zoom)];}
    pixel(x,y){const scale=this.base*this.zoom;return [(x-this.center.x)*scale+this.width/2,(y-this.center.y)*scale+this.height/2];}
    visible(px,py,margin=20){return px>=-margin&&py>=-margin&&px<=this.width+margin&&py<=this.height+margin;}
    worldTransform(){
      const ctx=this.ctx,k=this.base*this.zoom;
      ctx.setTransform(this.dpr*k,0,0,this.dpr*k,this.dpr*(this.width/2-this.center.x*k),this.dpr*(this.height/2-this.center.y*k));
    }
    screenTransform(){this.ctx.setTransform(this.dpr,0,0,this.dpr,0,0);}
    draw(){
      if(!this.width||!this.center)return;
      const ctx=this.ctx,k=this.base*this.zoom,w=this.width,h=this.height;
      const key=[this.lens,this.layers.grid,this.layers.borders,this.layers.rivers,this.layers.metros,this.layers.roadNetwork,this.layers.railNetwork].join('|');
      let c=this.ground;
      const box=()=>{
        if(!c)return null;
        const [x,y]=this.pixel(c.x,c.y),f=k/c.k;
        return {x:x-c.w*f/2,y:y-c.h*f/2,w:c.w*f,h:c.h*f,f};
      };
      let b=box();
      const activeGesture=this.pointers.size>0 || performance.now()<(this.wheelUntil||0);
      const uncovered=b && (b.x>1||b.y>1||b.x+b.w<w-1||b.y+b.h<h-1);
      const farOutside=b && (b.x>w*.35||b.y>h*.35||b.x+b.w<w*.65||b.y+b.h<h*.65);
      const detail=b && (b.f>1.32||b.f<.77);
      if(!c || c.key!==key || c.hostW!==w || c.hostH!==h || farOutside || (!activeGesture&&(uncovered||detail))){
        c=this.makeGround(key);b=box();
      }
      this.screenTransform();
      ctx.fillStyle='#355f76';ctx.fillRect(0,0,w,h);
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='medium';
      ctx.drawImage(c.canvas,b.x,b.y,b.w,b.h);
      this.worldTransform();this.drawActiveGeometry();this.screenTransform();
      this.hits=[];this.occupied=[];this.drawFreight();this.drawTrade();
      this.drawMarkers();
      if(this.layers.labels)this.drawText();
      const shade=ctx.createRadialGradient(w*.49,h*.46,Math.min(w,h)*.28,w*.5,h*.48,Math.max(w,h)*.76);
      shade.addColorStop(0,'rgba(24,44,35,0)');shade.addColorStop(1,'rgba(24,44,35,.115)');
      ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
    }
    makeGround(key){
      const w=this.width,h=this.height,ctx=this.ctx,dpr=this.dpr;
      const padX=Math.ceil(w*.26),padY=Math.ceil(h*.26);
      const cache=this.ground?.canvas||document.createElement('canvas');
      const cw=w+padX*2,ch=h+padY*2;
      const quality=Math.min(dpr,1.65,2500/cw);
      cache.width=Math.ceil(cw*quality);cache.height=Math.ceil(ch*quality);
      this.width=cw;this.height=ch;this.dpr=quality;this.ctx=cache.getContext('2d',{alpha:false});
      try{this.drawGround();this.screenTransform();this.drawPaper();}
      finally{this.width=w;this.height=h;this.dpr=dpr;this.ctx=ctx;}
      this.ground={canvas:cache,x:this.center.x,y:this.center.y,k:this.base*this.zoom,w:cw,h:ch,key,hostW:w,hostH:h};
      return this.ground;
    }
    drawGround(){
      const ctx=this.ctx,k=this.base*this.zoom, w=this.width, h=this.height;
      this.screenTransform();ctx.clearRect(0,0,w,h);ctx.lineJoin='round';ctx.lineCap='round';
      const sea=ctx.createLinearGradient(0,0,w*.8,h);
      sea.addColorStop(0,'#355d72');sea.addColorStop(.54,'#355f76');sea.addColorStop(1,'#25485d');
      ctx.fillStyle=sea;ctx.fillRect(0,0,w,h);
      this.worldTransform();
      ctx.globalAlpha=.22;
      [[104,'#5a8881'],[76,'#a3b6a2'],[62,'#689287'],[35,'#bbc5a8'],[23,'#88aa98']].forEach(([v,color])=>{
        ctx.lineWidth=v;ctx.strokeStyle=color;ctx.stroke(this.land);
      });ctx.globalAlpha=1;
      ctx.fillStyle='#879282';ctx.fill(this.land,'evenodd');
      ctx.save();ctx.clip(this.land,'evenodd');
      for(const [color,path] of this.backgroundPaths){ctx.fillStyle=color;ctx.fill(path);}
      ctx.restore();
      ctx.lineWidth=.75/k;ctx.strokeStyle='rgba(216,218,190,.43)';ctx.stroke(this.land);
      ctx.lineWidth=.55/k;ctx.strokeStyle='rgba(213,224,195,.17)';ctx.setLineDash([2.4/k,6/k]);ctx.stroke(this.graticule);ctx.setLineDash([]);
      if(this.outline){
        ctx.lineWidth=5.3/k;ctx.strokeStyle='rgba(45,53,40,.26)';ctx.stroke(this.outline);
        ctx.lineWidth=2.4/k;ctx.strokeStyle='#cec9a3';ctx.stroke(this.outline);
      }
      ctx.fillStyle=this.lens==='elevation'?missingElevation:'#a5a67e';ctx.fill(this.national);
      ctx.save();ctx.clip(this.national);
      if(this.atlas.lenses[this.lens]?.fine)this.drawFineGrid();
      else for(const [color,path] of this.tilePaths(this.lens)){ctx.fillStyle=color;ctx.fill(path);}
      if(this.lens!=='terrain'&&this.lens!=='elevation'&&!this.atlas.lenses[this.lens]){
        ctx.fillStyle=missingMetric;
        for(const p of this.provinces){
          if(metricOf(this.provinceStats.get(normalize(p.code)),this.lens)==null)ctx.fill(p.path,'evenodd');
        }
      }
      if(this.layers.grid){
        ctx.lineWidth=clamp(.5/k,.55,1.8);ctx.strokeStyle=this.lens==='terrain'?'rgba(81,83,51,.18)':'rgba(72,79,58,.15)';
        ctx.stroke(this.grid);
      }
      if(this.lens==='terrain'||this.lens==='elevation')this.drawPeaks();
      ctx.restore();
      for(const [flag,mode] of [['roadNetwork','road'],['railNetwork','rail']]){
        if(!this.layers[flag])continue;
        this.transportPaths??={};
        this.transportPaths[mode]??=geoPath(window.CIV_TRANSPORT_NETWORK.network[mode].lines,false);
        ctx.lineWidth=(mode==='road'?.9:1.2)/k;
        ctx.strokeStyle=mode==='road'?'#a2633e':'#533f5f';ctx.stroke(this.transportPaths[mode]);
      }
      if(this.layers.metros){
        if(!this.metroOutline){
          this.metroOutline=new Path2D();
          for(const m of this.atlas.rows('metro'))this.metroOutline.addPath(geoPath(m.rings.map(r=>r.map(([lon,lat])=>this.geo.project(lon,lat))),true));
        }
        ctx.fillStyle='rgba(109,69,128,.16)';ctx.fill(this.metroOutline,'evenodd');
        ctx.strokeStyle='#745476';ctx.lineWidth=.8/k;ctx.stroke(this.metroOutline);
      }
      if(this.layers.borders){
        ctx.lineWidth=1.65/k;ctx.strokeStyle='rgba(235,227,181,.43)';
        for(const p of this.provinces)ctx.stroke(p.path);
        ctx.setLineDash([2.4/k,2.1/k]);ctx.lineWidth=.75/k;ctx.strokeStyle='rgba(67,75,53,.66)';
        for(const p of this.provinces)ctx.stroke(p.path);ctx.setLineDash([]);
      }
      if(this.layers.rivers){
        if(!this.lakes)this.lakes=geoPath(this.geo.lakes,true);
        ctx.fillStyle='#679795';ctx.fill(this.lakes,'evenodd');
        ctx.lineWidth=clamp(.67/k,1.1,6);ctx.strokeStyle='rgba(207,214,179,.54)';ctx.stroke(this.lakes);
        ctx.lineWidth=clamp(2.25/k,2,12);ctx.strokeStyle='rgba(223,225,183,.55)';ctx.stroke(this.rivers);
        ctx.lineWidth=clamp(1.18/k,1.1,7.3);ctx.strokeStyle='rgba(68,126,126,.82)';ctx.stroke(this.rivers);
      }
      if(this.outline){ctx.lineWidth=.9/k;ctx.strokeStyle='rgba(83,85,56,.84)';ctx.stroke(this.outline);}
      if(this.layers.borders && this.geo.dashes?.length){
        ctx.lineWidth=1.1/k;ctx.strokeStyle='rgba(219,222,184,.73)';ctx.stroke(this.dashes);
      }
    }
    drawFineGrid(){
      const grid=window.CIV_CITY_GRID,layer=this.atlas.lenses[this.lens],values=layer.values||grid.people;
      this.localRasters??=new Map();
      if(!this.localRasters.has(this.lens)){
        const canvas=document.createElement('canvas');canvas.width=grid.width;canvas.height=grid.height;
        const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(grid.width,grid.height);
        const colors=layer.colors.map(s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)));
        const cache=new Map();const nodata=[139,145,128];
        for(let i=0;i<values.length;i++){
          const value=values[i];
          let rgb=cache.get(value);
          if(!rgb){rgb=value<0?nodata:ramp(layer.stops,colors,value);cache.set(value,rgb)}
          pixels.data.set(rgb,i*4);pixels.data[i*4+3]=255;
        }
        ctx.putImageData(pixels,0,0);this.localRasters.set(this.lens,canvas);
      }
      const ctx=this.ctx;ctx.save();ctx.imageSmoothingEnabled=false;
      ctx.drawImage(this.localRasters.get(this.lens),grid.x0,grid.y0,grid.width*grid.spacing,grid.height*grid.spacing);ctx.restore();
    }
    drawPaper(){
      if(!this.pattern){
        const p=document.createElement('canvas');p.width=128;p.height=128;
        const pc=p.getContext('2d'),d=pc.createImageData(p.width,p.height);
        let random=541;
        for(let i=0;i<d.data.length;i+=4){
          random=(Math.imul(random,1664525)+1013904223)>>>0;
          const v=(random>>>24)>128?249:41;d.data[i]=v;d.data[i+1]=v;d.data[i+2]=v-8;d.data[i+3]=2+(random>>>20)%9;
        }
        pc.putImageData(d,0,0);this.pattern=this.ctx.createPattern(p,'repeat');
      }
      this.ctx.fillStyle=this.pattern;this.ctx.fillRect(0,0,this.width,this.height);
    }
    drawPeaks(){
      const ctx=this.ctx,k=this.base*this.zoom;
      ctx.save();ctx.lineJoin='round';
      for(const c of this.peaks){
        const [px,py]=this.pixel(c.x,c.y);if(!this.visible(px,py,20))continue;
        const r=clamp(19+c.rough*.012,20,38)*(c.noise*.32+.86);
        const h=r*(.73+c.noise*.28);
        const x=c.x,y=c.y;
        const light=c.elevation>4200?'#eae6cc':'#c3c092';
        const dark=c.elevation>4200?'#837f72':'#758266';
        polygon(ctx,[[x-r,y+r*.23],[x-r*.50,y-r*.08],[x-r*.19,y-h*.55],[x+r*.03,y-h],
          [x+r*.23,y-h*.61],[x+r*.44,y-h*.34],[x+r*.72,y-r*.10],[x+r,y+r*.16],
          [x+r*.31,y+r*.04],[x-r*.11,y+r*.16]],dark);
        polygon(ctx,[[x-r,y+r*.23],[x-r*.46,y-r*.14],[x-r*.2,y-h*.56],[x+r*.03,y-h],
          [x+r*.08,y-h*.5],[x-r*.1,y-h*.31],[x-r*.08,y-h*.18],[x-r*.4,y-.01*r]],
          light);
        if(c.elevation>4100){
          polygon(ctx,[[x-r*.35,y-h*.36],[x+r*.03,y-h],[x+r*.22,y-h*.64],[x+r*.37,y-h*.46],
            [x+r*.14,y-h*.55],[x+r*.1,y-h*.43],[x,y-h*.62],[x-r*.12,y-h*.45],
            [x-r*.13,y-h*.54]],'#f0eccd');
        }
        if(k>.30){line(ctx,[[x-r*.44,y],[x-r*.1,y-h*.38]],'rgba(84,85,65,.38)',.65/k);}
      }ctx.restore();
    }
    showRegion(id,type='prefecture',{focus=true}={}){
      const boundary=type==='observedMetro'?window.CIV_COMMUTE_BOUNDARIES?.byId[id]:null;
      const originalRings=type==='metro'?this.atlas.row(type,id)?.rings:boundary?.rings;
      if(originalRings?.length) {
        const rings=originalRings.map(ring=>ring.map(([lon,lat])=>this.geo.project(lon,lat)));
        let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;
        for(const ring of rings)for(const [x,y] of ring){west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y)}
        this.regionId=id;this.regionType=type;this.regionPath=geoPath(rings,true);this.regionCounties=[];
        const [lon,lat]=this.geo.unproject((west+east)/2,(south+north)/2);
        if(focus)this.focus(lon,lat,.76*Math.min(this.width/Math.max(15,east-west),this.height/Math.max(15,north-south))/this.base);
        return;
      }
      const areaCells=type==='county'||type==='observedMetro'?this.atlas.cellCounty:this.atlas.cellPref;
      const members=type==='observedMetro'?new Set(this.atlas.row(type,id)?.censusIds):new Set([id]);
      const points=this.cells.filter(c=>members.has(areaCells[c.index]?.id));
      this.regionId=id;this.regionType=type;this.regionPath=null;
      this.regionCounties=type==='prefecture'?this.atlas.rows('county').filter(r=>r.prefectureId===id&&r.locationPrecision==='county'&&Number.isFinite(r.lon)).map(r=>this.anchor(r,'county')):[];
      if(!points.length){
        const r=this.atlas.row(type,id);
        if(focus&&Number.isFinite(r?.lon)&&Number.isFinite(r?.lat))this.focus(r.lon,r.lat,6);
        return;
      }
      const xs=points.map(c=>c.x),ys=points.map(c=>c.y);
      const w=Math.max(...xs)-Math.min(...xs)+2*this.r,h=Math.max(...ys)-Math.min(...ys)+2*this.r;
      const [lon,lat]=this.geo.unproject((Math.max(...xs)+Math.min(...xs))/2,(Math.max(...ys)+Math.min(...ys))/2);
      this.regionPath=new Path2D();
      for(const c of points)addHex(this.regionPath,c.x,c.y,this.r*.98);
      if(focus)this.focus(lon,lat,Math.min(this.width/w,this.height/h)*.73/this.base);
    }
    drawActiveGeometry(){
      const a=this.active;if(!a)return;
      const ctx=this.ctx,k=this.base*this.zoom;
      if(this.regionPath&&(a.type===this.regionType||a.type==='countyLedger'||a.type==='countyEconomy')&&a.id===this.regionId){
        ctx.fillStyle='rgba(240,208,116,.2)';ctx.fill(this.regionPath,'evenodd');
        ctx.strokeStyle='rgba(116,78,39,.55)';ctx.lineWidth=1/k;ctx.stroke(this.regionPath);
      }
      if(a.type==='province'){
        const p=this.provinceById.get(normalize(a.id));if(!p)return;
        ctx.fillStyle='rgba(244,216,134,.14)';ctx.fill(p.path);
        ctx.lineWidth=3/k;ctx.strokeStyle='#374f46';ctx.stroke(p.path);
        ctx.lineWidth=1.4/k;ctx.strokeStyle='#f1d37f';ctx.stroke(p.path);
      }else if(a.type==='hex'){
        const path=new Path2D();
        if(a.fine&&this.atlas.lenses[this.lens]?.fine){const g=window.CIV_CITY_GRID;path.rect(a.fine.x,a.fine.y,g.spacing,g.spacing)}
        else addHex(path,a.x,a.y,this.r);
        ctx.fillStyle='rgba(255,228,149,.47)';ctx.fill(path);
        ctx.lineWidth=3.5/k;ctx.strokeStyle='#344e45';ctx.stroke(path);
        ctx.lineWidth=1.7/k;ctx.strokeStyle='#ffe4a4';ctx.stroke(path);
      }
    }
    collides(rect,pad=1) {
      return this.occupied.some(r=>r[0]<rect[2]+pad&&r[2]>rect[0]-pad&&r[1]<rect[3]+pad&&r[3]>rect[1]-pad);
    }
    drawFreight(){
      const rail=window.CIV_RAIL, selected=this.active;
      if(!this.layers.freight || !rail || !selected)return;
      const origin=rail.ids.indexOf(selected.type==='province'?selected.id:selected.province);
      if(origin<0)return;
      const start=this.provinceById.get(rail.ids[origin])?.center;
      if(!start)return;
      const from=this.pixel(...start);
      const lanes=rail.matrix[origin].map((v,i)=>({v,i})).filter(r=>r.i!==origin&&r.v>0).sort((a,b)=>b.v-a.v).slice(0,5);
      const ctx=this.ctx;ctx.save();ctx.lineCap='round';
      for(const {v,i} of lanes){
        const target=this.provinceById.get(rail.ids[i])?.center;
        if(!target)continue;
        const end=this.pixel(...target);
        ctx.beginPath();ctx.moveTo(...from);ctx.lineTo(...end);
        ctx.lineWidth=1+4*Math.sqrt(v/lanes[0].v);ctx.strokeStyle='rgba(115,66,33,.72)';ctx.stroke();
        ctx.beginPath();ctx.arc(...end,3,0,TAU);ctx.fillStyle='#793f27';ctx.fill();
      }
      ctx.restore();
    }
    drawTrade(){
      const data=window.CIV_TRADE_VALUE,selected=this.active;
      if(!this.layers.trade||!data||!selected)return;
      const id=selected.type==='province'?selected.id:selected.province;
      const centre=this.provinceById.get(id)?.center;
      if(!centre)return;
      const lanes=data.years[data.year].corridors.filter(c=>(c.a===id||c.b===id)&&c.total>0).slice(0,5);
      const ctx=this.ctx,from=this.pixel(...centre);
      ctx.save();ctx.strokeStyle='#476781';ctx.lineCap='round';ctx.setLineDash([5,3]);
      for(const lane of lanes){
        const other=this.provinceById.get(lane.a===id?lane.b:lane.a)?.center;
        if(!other)continue;
        ctx.lineWidth=1+4*Math.sqrt(lane.total/lanes[0].total);
        ctx.beginPath();ctx.moveTo(...from);ctx.lineTo(...this.pixel(...other));ctx.stroke();
      }
      ctx.restore();
    }
    drawMarkers(){
      const selected=this.active;
      const present=(a)=>a&&((a.type==='city'&&this.layers.cities)||(a.type==='wonder'&&this.layers.wonders));
      if(present(selected)||window.CivRecords.names[selected?.type])this.placeMarker(selected,true);
      const z=this.zoom;
      const cities=this.citySorted,places=this.placeSorted;
      const area=this.width*this.height;
      const cityLimit=Math.ceil(Math.max(10,area/33000)*Math.pow(z,1.15));
      const placeLimit=Math.ceil(Math.max(10,area/40000)*Math.pow(z,1.4));
      const majorCount=Math.min(7,cities.length);
      const seq=[];
      if(this.layers.cities&&this.regionType==='prefecture'&&this.active?.id===this.regionId)seq.push(...this.regionCounties);
      if(this.layers.cities)seq.push(...cities.slice(0,majorCount));
      if(this.layers.wonders)seq.push(...places.slice(0,Math.min(8,placeLimit)));
      if(this.layers.cities)seq.push(...cities.slice(majorCount,cityLimit));
      if(this.layers.wonders)seq.push(...places.slice(8,placeLimit));
      if(z>=2.2){
        if(this.layers.cities)seq.push(...cities.slice(cityLimit));
        if(this.layers.wonders)seq.push(...places.slice(placeLimit));
      }
      if(this.layers.facilities){
        const kind=this.layers.facilityType;
        const sites=this.extraAnchors.get('facility').filter(a=>!(this.layers.wonders&&a.record.existingPlaceId&&kind==='all'));
        seq.push(...(kind==='all'?sites:sites.filter(a=>a.record.type===kind)));
      }
      if(this.layers.cities&&z>=2.1)seq.push(...this.extraAnchors.get('prefecture'));
      for(const a of seq){if(selected?.id===a.id&&selected?.type===a.type)continue;this.placeMarker(a,false);}
    }
    placeMarker(a,active){
      const ctx=this.ctx, [anchorX,anchorY]=this.pixel(a.x,a.y);let px=anchorX,py=anchorY;
      if(!this.visible(px,py,16))return;
      const picked=this.pickedMarker;
      const placement=active&&picked?.a===a&&Math.abs(picked.scale-this.base*this.zoom)<1e-8?picked:null;
      if(placement){px+=placement.dx;py+=placement.dy}
      const city=['city','metro','observedMetro','commute','county','countyLedger','countyEconomy','prefecture','economy'].includes(a.type),name=String(a.record?.name??'');
      const markerSize=city?5:(this.zoom>1.25?13:12);
      const pennant=city&&!active&&(cityRank.get(a.id)??100)<12;
      const markerBox=(x,y)=>[x-markerSize,pennant?y-10:y-markerSize*(city?1:1.28),x+(pennant?6:markerSize),y+markerSize*(city?1:.52)];
      let dot=markerBox(px,py);
      if(!active&&this.collides(dot,2)){
        if(city || (siteRank.get(a.id)??99)>13)return;
        const spots=[[0,-17],[-13,-13],[14,-14],[-16,7],[15,7]];
        const offset=spots.find(([dx,dy])=>!this.collides(markerBox(px+dx,py+dy),1.6));
        if(!offset)return;px+=offset[0];py+=offset[1];dot=markerBox(px,py);
      }
      if(px!==anchorX||py!==anchorY)line(ctx,[[anchorX,anchorY],[(px+anchorX)*.5,py+6],[px,py+2]],'rgba(69,78,57,.8)',.8);
      this.occupied.push(dot);
      ctx.save();ctx.translate(px,py);
      if(active){
        const glow=ctx.createRadialGradient(0,0,2,0,0,24);glow.addColorStop(0,'rgba(249,217,120,.46)');glow.addColorStop(1,'rgba(235,211,133,0)');
        ctx.fillStyle=glow;ctx.beginPath();ctx.arc(0,0,24,0,TAU);ctx.fill();
        ctx.strokeStyle='#fff1ba';ctx.lineWidth=1.3;ctx.beginPath();ctx.arc(0,0,10.5,0,TAU);ctx.stroke();
        ctx.setLineDash([2,3]);ctx.strokeStyle='rgba(56,75,56,.78)';ctx.beginPath();ctx.arc(0,0,12.3,0,TAU);ctx.stroke();ctx.setLineDash([]);
      }
      if(pennant){
        ctx.save();ctx.translate(0,1);ctx.scale(1.12,1.12);cityPennant(ctx,false);ctx.restore();
      }else if(a.type==='facility'){
        ctx.fillStyle=a.record.type==='power'?'#ab713a':a.record.type==='port'?'#286879':a.record.type==='mine'?'#816248':a.record.type==='park'?'#3d7958':'#647888';
        ctx.strokeStyle='#fff1c9';ctx.lineWidth=1;
        if(a.record.coordinatePrecision==='city'){
          ctx.beginPath();ctx.arc(0,0,4,0,TAU);ctx.strokeStyle='#644e39';ctx.stroke();
        }else{ctx.fillRect(-4,-4,8,8);ctx.strokeRect(-4,-4,8,8)}
      }else if(city){
        const r=active?5.5:3.4;
        ctx.fillStyle=active?'#755b35':'#404b37';ctx.beginPath();ctx.arc(0,0,r+.95,0,TAU);ctx.fill();
        ctx.fillStyle=active?'#f6ce75':'#e7d8a7';ctx.beginPath();ctx.arc(0,0,r,0,TAU);ctx.fill();
        ctx.fillStyle=active?'#4c5c45':'#596344';ctx.beginPath();ctx.arc(0,0,active?2.45:1.45,0,TAU);ctx.fill();
      }else{
        ctx.save();ctx.scale(markerSize/9.4,markerSize/9.4);wonderStamp(ctx,a.record.icon);ctx.restore();
      }ctx.restore();
      const drawLabel=active || (this.layers.labels && (city || this.zoom>=2.05 || (siteRank.get(a.id)??99)<4));
      let rect=null,labelSide=null,bulletHit=active?13:city?9:12;
      if(drawLabel&&name){
        const target=active?name:(city?name:name.replace(/历史建筑群|及周围寺庙|文化景观|自然保护区/g,''));
        const size=active?14:city?clamp(12.2+Math.log2(this.zoom)*.9,12,15):11.7;
        ctx.font=(active?'700 ':'600 ')+size+'px '+sans;
        const banner=a.type==='city';
        const pop=banner&&Number.isFinite(a.record.pop)?Math.round(a.record.pop)+'万':'';
        const tab=pop?Math.ceil(ctx.measureText(pop).width)+7:0;
        const tw=ctx.measureText(target).width, height=active?24:banner?19:15, gap=active&&!placement?.side?12:city?7.5:13.7;
        const labelW=(active?tw+18:banner?tw+12:tw+2)+tab;
        const sides=active?['right','left','below','above']:['right','left','above','below'];
        if(placement?.side)sides.unshift(sides.splice(sides.indexOf(placement.side),1)[0]);
        for(const side of sides) {
          let x=px+gap,y=py-height/2;
          if(side==='left')x=px-gap-labelW;
          if(side==='above'||side==='below'){x=px-labelW/2;y=side==='above'?py-gap-height:py+gap;}
          const box=[x,y,x+labelW,y+height];
          if(box[0]<2||box[1]<2||box[2]>this.width-2||box[3]>this.height-2)continue;
          if(!active&&this.collides(box,.75))continue;
          rect=box;labelSide=side;this.occupied.push(box);
          ctx.textAlign='left';ctx.textBaseline='middle';
          if(active||banner){
            const left=x, top=y, right=x+labelW, bottom=y+height;
            polygon(ctx,[[left+3,top],[right-3,top],[right,top+3],[right,bottom-3],[right-3,bottom],
              [left+3,bottom],[left,bottom-3],[left,top+3]],active?'#253647':'#192e3c',active?'#ffe19a':'#b89f67',active?1.6:1);
            if(pop){
              const colors=['#466b54','#835249','#486c85','#765986','#77612f'];
              ctx.fillStyle=colors[(Number.parseInt(a.record.provinceId,10)/10000|0)%colors.length]||colors[0];
              ctx.fillRect(x+1,y+1,tab,height-2);ctx.fillStyle='#fff5d8';ctx.fillText(pop,x+4,y+height/2+.6);
            }
            ctx.fillStyle='#f9e9b7';ctx.fillText(target,x+tab+(active?9:6),y+height/2+.6);
          }else{
            ctx.strokeStyle=city?'rgba(238,233,190,.94)':'rgba(241,233,196,.92)';
            ctx.lineWidth=3.2;ctx.lineJoin='round';ctx.strokeText(target,x+1,y+height/2+.6);
            ctx.fillStyle=city?'#303d2f':'#514d37';ctx.fillText(target,x+1,y+height/2+.6);
          }
          break;
        }
      }
      this.hits.push({a,px,py,r:bulletHit,rect,glyph:dot,side:labelSide,dx:px-anchorX,dy:py-anchorY,scale:this.base*this.zoom});
    }
    drawText(){
      const ctx=this.ctx;
      const economic=this.lens!=='terrain'&&this.lens!=='elevation';
      const available=(economic||this.zoom>=2.6)?[...this.provinceLabels,...this.labels]:this.labels;
      for(const l of available){
        const [x,y]=this.pixel(l.x,l.y);
        if(!this.visible(x,y,-20))continue;
        if(l.kind==='land'&&(this.lens!=='terrain'&&this.lens!=='elevation'))continue;
        const size=l.kind==='province'?clamp(13.1+Math.log2(this.zoom),12,16):l.kind==='country'?clamp(14.4+Math.log2(this.zoom),13,20):
          l.kind==='sea'?clamp(15+Math.log2(this.zoom),14,21):clamp(12.7+Math.log2(this.zoom),12,17);
        ctx.font=(l.kind==='land'?'600 ':'500 ')+size+'px '+serif;
        const tw=ctx.measureText(l.text).width,box=[x-tw/2,y-size/2,x+tw/2,y+size/2];
        if(this.collides(box,4))continue;this.occupied.push(box);
        ctx.save();ctx.translate(x,y);ctx.rotate(l.angle);ctx.textAlign='center';ctx.textBaseline='middle';
        if(l.kind==='province'){
          ctx.fillStyle='rgba(49,62,47,.89)';ctx.strokeStyle='rgba(235,229,188,.85)';ctx.lineWidth=3.1;ctx.strokeText(l.text,0,0);
        }else if(l.kind==='sea'){ctx.fillStyle='rgba(207,230,212,.83)';ctx.shadowColor='rgba(38,83,84,.75)';ctx.shadowBlur=1.6;}
        else if(l.kind==='country'){ctx.fillStyle='rgba(54,70,55,.80)';ctx.strokeStyle='rgba(198,203,167,.40)';ctx.lineWidth=2.6;ctx.strokeText(l.text,0,0);}
        else {ctx.fillStyle='rgba(75,73,48,.71)';ctx.strokeStyle='rgba(224,214,165,.66)';ctx.lineWidth=2.7;ctx.strokeText(l.text,0,0);}
        ctx.fillText(l.text,0,0);ctx.restore();
      }
    }
    setLens(lens) {
      const aliases={pop:'population',relief:'terrain',gold:'gdp',economy:'gdp',people:'population'};
      lens=aliases[lens]||lens;
      if(lens!=='terrain'&&!Object.hasOwn(palettes,lens)&&!this.atlas.lenses[lens])return;
      this.lens=lens;this.update(false);
    }
    setLayers(layers){Object.assign(this.layers,layers);this.update(false);}
    select(selection,{focus=false,notify=true}={}){
      this.pickedMarker=null;
      if(!selection){this.active=null;this.regionId=null;this.regionType=null;this.regionPath=null;this.update();return;}
      const type=selection.type,id=normalize(selection.id);
      let a;
      if(type==='city')a=this.cities.find(i=>i.id===id);
      if(window.CivRecords.names[type]){
        const rec=this.atlas.row(type,id);
        if(rec&&Number.isFinite(rec.lon)&&Number.isFinite(rec.lat))a=this.anchor(rec,type);
      }
      if(type==='wonder'||type==='university'||type==='infrastructure')a=this.places.find(i=>i.id===id);
      if(type==='hex'){
        const c=selection.x!=null?this.nearCell(selection.x,selection.y):this.cells[Number(id)];
        if(c)a=this.hexSelection(c);
      }
      if(type==='province'){
        const p=this.provinceById.get(id);
        if(p){
          const mid=p.center;
          const [lon,lat]=this.geo.unproject(...mid);
          a={type,id,x:mid[0],y:mid[1],lon,lat,province:id,record:this.provinceStats.get(id)||{id,name:p.name}};
        }
      }
      if(!a)return;
      if(focus&&a.id!==this.regionId){this.regionId=null;this.regionType=null;this.regionPath=null}
      const changed=a.type!==this.active?.type||a.id!==this.active?.id;
      this.active=a;
      if(focus && (type==='metro'||type==='observedMetro'))this.showRegion(id,type);
      else if(focus)this.focus(a.lon,a.lat,Math.max(type==='province'?1.8:(type==='county'||type==='countyLedger'||type==='countyEconomy')?4:2.8,this.zoom));
      else this.update(false);
      const selected=this.publicSelection(a);
      if(notify && changed)this.options.onSelect?.(selected);
      return selected;
    }
    publicSelection(a){
      if(!a)return null;
      let c=a.type==='hex'?this.cells[a.index??Number(a.id)]:this.nearCell(a.x,a.y,this.r*2);
      const province=a.province||this.provinceAt(a.x,a.y,c?.province)?.code||null;
      if(c && c.province!==province)c=null;
      return {...a,province,provinceId:province,
        elevation:c?.elevation??null,terrainBand:terrainBand(c?.elevation)};
    }
    hexSelection(c){return {id:String(c.index),type:'hex',record:c,x:c.x,y:c.y,lon:c.lon,lat:c.lat,province:c.province,index:c.index};}
    focus(lon,lat,zoom=this.zoom){
      if(!Number.isFinite(+lon)||!Number.isFinite(+lat))return;
      this.lastPick=null;
      const [x,y]=this.geo.project(+lon,+lat);
      this.center={x,y};this.zoom=clamp(zoom,.65,13);this.focused=true;this.update();
    }
    zoomBy(factor,px=this.width/2,py=this.height/2){
      if(!this.center||!(factor>0))return;
      const [x,y]=this.world(px,py);this.zoom=clamp(this.zoom*factor,.65,13);
      this.center={x:x-(px-this.width/2)/(this.zoom*this.base),y:y-(py-this.height/2)/(this.zoom*this.base)};
      this.focused=true;this.boundPan();this.update();
    }
    captureView(){
      const a=this.active,placement=this.pickedMarker;
      return {center:{...this.center},zoom:this.zoom,focused:this.focused,
        regionType:this.regionType||null,regionId:this.regionId||null,
        lastPick:this.lastPick?{...this.lastPick}:null,
        selection:a?{type:a.type,id:a.id,fine:a.fine?{...a.fine}:null,
          marker:placement&&placement.a===a?{dx:placement.dx,dy:placement.dy,side:placement.side,scale:placement.scale}:null}:null};
    }
    restoreView(state){
      if(!state||!Number.isFinite(state.center?.x)||!Number.isFinite(state.center?.y)||!Number.isFinite(state.zoom))return;
      if(state.regionId&&state.regionType)this.showRegion(state.regionId,state.regionType,{focus:false});
      else{this.regionId=null;this.regionType=null;this.regionPath=null;this.regionCounties=[]}
      const a=this.active,selection=state.selection;
      if(a&&selection?.type===a.type&&selection.id===a.id){
        if(a.type==='hex'){
          if(selection.fine)a.fine={...selection.fine};else delete a.fine;
        }
        this.pickedMarker=selection.marker?{a,...selection.marker}:null;
      }
      this.lastPick=state.lastPick?{...state.lastPick}:null;
      this.center={...state.center};this.zoom=state.zoom;this.focused=state.focused;this.update();
      return this.publicSelection(a);
    }
    reset(){this.lastPick=null;this.regionId=null;this.regionType=null;this.regionPath=null;this.zoom=1;this.center={...this.home};this.focused=false;this.update();}
    boundPan(){
      const b=this.geo.bounds;
      this.center.x=clamp(this.center.x,b[0]-1900,b[2]+1900);
      this.center.y=clamp(this.center.y,b[1]-1500,Math.max((this.geo.fullBounds||b)[3],b[3]+1750));
    }
    provinceAt(x,y,candidateId){
      const ctx=this.ctx;ctx.save();ctx.setTransform(1,0,0,1,0,0);
      const candidate=this.provinceById.get(normalize(candidateId));
      const p=candidate&&ctx.isPointInPath(candidate.path,x,y,'evenodd')?candidate:
        this.provinces.find(p=>ctx.isPointInPath(p.path,x,y,'evenodd'));
      ctx.restore();return p;
    }
    pick(px,py) {
      const [x,y]=this.world(px,py);
      this.lastPick={x,y};
      const marker=this.markerAt(px,py);
      const fine=this.atlas.lenses[this.lens]?.fine;
      if(marker&&!(fine&&marker.a.type==='metro'&&this.layers.metros)) {
        this.pickedMarker=marker;this.active=marker.a;this.update(false);this.options.onSelect?.(this.publicSelection(this.active));return;
      }
      const c=this.nearCell(x,y);
      if(this.layers.metros&&!fine){
        const m=this.atlas.metroAt(...this.geo.unproject(x,y));
        if(m){this.select({type:'metro',id:m.id});return}
      }
      const p=this.provinceAt(x,y,c?.province);
      if(c && p && normalize(p.code)===c.province){
        this.active=this.hexSelection(c);
        if(fine){
          const g=window.CIV_CITY_GRID;
          const gx=g.x0+g.spacing*Math.floor((x-g.x0)/g.spacing),gy=g.y0+g.spacing*Math.floor((y-g.y0)/g.spacing);
          this.active.fine={x:gx,y:gy,pop:g.value(x,y)};
        }
        this.update(false);this.options.onSelect?.(this.publicSelection(this.active));return;
      }
      // Islands smaller than a cell can still open their province.
      if(p)this.select({type:'province',id:p.code});
    }
    markerAt(x,y){
      const inside=r=>r&&x>=r[0]&&x<=r[2]&&y>=r[1]&&y<=r[3];
      let nearest=null,distance=Infinity;
      for(const h of this.hits){
        if(inside(h.rect)||inside(h.glyph))return h;
        const d=(x-h.px)**2+(y-h.py)**2;
        if(d<h.r*h.r&&d<distance){nearest=h;distance=d}
      }
      return nearest;
    }
    hitTest(x,y){return this.markerAt(x,y)?.a||null}
    bindEvents(){
      const c=this.canvas, coord=e=>{const b=c.getBoundingClientRect();return{x:e.clientX-b.left,y:e.clientY-b.top};};
      const beginPinch=()=>{
        const [a,b]=[...this.pointers.values()];
        this.pinch={dist:Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)),zoom:this.zoom,anchor:this.world((a.x+b.x)/2,(a.y+b.y)/2)};
        this.drag=null;
      };
      const pan=(d,p)=>{
        const dx=p.x-d.at.x,dy=p.y-d.at.y;
        if(!d.moved&&Math.hypot(dx,dy)<=d.tolerance)return;
        d.moved=true;this.center={x:d.center.x-dx/(this.base*this.zoom),y:d.center.y-dy/(this.base*this.zoom)};
        this.focused=true;this.boundPan();
      };
      c.addEventListener('pointerdown',e=>{
        if(e.button!==0)return;
        const p=coord(e);this.pointers.set(e.pointerId,p);c.setPointerCapture(e.pointerId);
        if(this.pointers.size===1){
          this.drag={at:p,center:{...this.center},moved:false,id:e.pointerId,tolerance:e.pointerType==='touch'?8:3};
          c.style.cursor='grabbing';
        }else if(this.pointers.size===2){
          beginPinch();
        }
      });
      c.addEventListener('pointermove',e=>{
        const p=coord(e);
        if(!this.pointers.has(e.pointerId)){c.style.cursor=this.hitTest(p.x,p.y)?'pointer':'grab';return;}
        this.pointers.set(e.pointerId,p);
        if(this.pinch&&this.pointers.size>=2){
          const [a,b]=[...this.pointers.values()],cx=(a.x+b.x)/2,cy=(a.y+b.y)/2,k=Math.hypot(b.x-a.x,b.y-a.y)/this.pinch.dist;
          this.zoom=clamp(this.pinch.zoom*k,.65,13);
          this.center={x:this.pinch.anchor[0]-(cx-this.width/2)/(this.base*this.zoom),
            y:this.pinch.anchor[1]-(cy-this.height/2)/(this.base*this.zoom)};
          this.focused=true;this.boundPan();this.update();return;
        }
        const d=this.drag;if(!d||e.pointerId!==d.id)return;
        pan(d,p);if(d.moved)this.update();
      });
      const up=e=>{
        if(!this.pointers.has(e.pointerId))return;
        const d=this.drag;
        if(d?.id===e.pointerId&&e.type==='pointerup')pan(d,coord(e));
        const tap=e.type==='pointerup'&&d?.id===e.pointerId&&!d.moved?d.at:null;
        this.pointers.delete(e.pointerId);
        this.drag=null;this.pinch=null;
        if(this.pointers.size>=2)beginPinch();
        else if(this.pointers.size===1){
          const [id,at]=this.pointers.entries().next().value;this.drag={id,at,center:{...this.center},moved:true};
        }
        if(tap)this.pick(tap.x,tap.y);else this.update(false);
        c.style.cursor=this.pointers.size?'grabbing':'grab';
      };
      c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);c.addEventListener('lostpointercapture',up);
      c.addEventListener('wheel',e=>{
        e.preventDefault();const p=coord(e),delta=e.deltaMode===1?e.deltaY*14:e.deltaY;
        this.wheelUntil=performance.now()+160;clearTimeout(this.wheelTimer);
        this.wheelTimer=setTimeout(()=>this.update(false),175);
        this.zoomBy(Math.exp(-clamp(delta,-130,130)*.0028),p.x,p.y);
      },{passive:false});
      c.addEventListener('dblclick',e=>{const p=coord(e);this.zoomBy(1.7,p.x,p.y);});
      c.addEventListener('keydown',e=>{
        const distance=(e.shiftKey?160:64)/(this.base*this.zoom);
        if(e.metaKey||e.ctrlKey||e.altKey)return;
        if(e.key==='ArrowLeft'||e.key.toLowerCase()==='a')this.center.x-=distance;
        else if(e.key==='ArrowRight'||e.key.toLowerCase()==='d')this.center.x+=distance;
        else if(e.key==='ArrowUp'||e.key.toLowerCase()==='w')this.center.y-=distance;
        else if(e.key==='ArrowDown'||e.key.toLowerCase()==='s')this.center.y+=distance;
        else if(e.key==='+'||e.key==='='){this.zoomBy(1.35);e.preventDefault();return;}
        else if(e.key==='-'||e.key==='_'){this.zoomBy(1/1.35);e.preventDefault();return;}
        else if(e.key==='Home'){this.reset();e.preventDefault();return;}
        else return;
        e.preventDefault();this.focused=true;this.boundPan();this.update();
      });
    }
  }
  window.CivMap=CivMap;
})();
