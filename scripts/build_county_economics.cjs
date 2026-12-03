/* Rebuild 2022 county observations from pinned numeric transcriptions. Run with
   node scripts/build_county_economics.cjs [source-cache-directory]. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.join(__dirname,'..');
const cache = process.argv[2] || path.join(os.tmpdir(),'chinaciv-county-economics');
const release = 'b202e9e11b56aec97b6c5b0ea455e28fc5bddbed';
const repo = 'https://github.com/RolinW/China-s-population-and-GDP';
const codeRelease = 'e2c2b2e1fb4ce1fb76e879aa0b80e229adaf950c';
const treeURL = 'https://raw.githubusercontent.com/RolinW/China-s-population-and-GDP/'+release+'/data/processed/tree.js';
const codeURL = 'https://raw.githubusercontent.com/yescallop/areacodes/'+codeRelease+'/data/2022.txt';
function readSource(name,url,sha) {
  fs.mkdirSync(cache,{recursive:true});
  const file=path.join(cache,name);
  const bytes=fs.existsSync(file)?fs.readFileSync(file):execFileSync('curl',['--fail','--silent','--show-error','--location','--max-time','90',url],{maxBuffer:4*1024*1024});
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha,name);
  if(!fs.existsSync(file)) fs.writeFileSync(file,bytes);
  return bytes.toString('utf8');
}
const script=readSource('pinned-tree.js',treeURL,'8399d422bee2ba8d8b89bf84f40b8ca9cb50bff1874da524178aaf38ea62a04d');
const tree=JSON.parse(script.split('window.TREE = ')[1].trim().replace(/;$/,''));
const codeText=readSource('codes2022.txt',codeURL,'8838dc837ad0ff784031cf59069957fae90f37de92ca87598882f1e84a159705');
const codes=new Map(codeText.trim().split(/\r?\n/).map(line=>line.trim().split(/\s+/)));
const provinceNames=new Map();
for(const [code,name] of codes) {
  const key=code.slice(0,2)+'/'+name;
  if(!provinceNames.has(key)) provinceNames.set(key,[]);
  provinceNames.get(key).push(code);
}
global.window=global;
require(path.join(root,'dist/data/census.js'));
const census=new Map(CIV_CENSUS.counties.map(r=>[r.id,r]));
const metrics={
  gdp:{label:'地区生产总值',unit:'亿元'},primaryValue:{label:'第一产业增加值',unit:'亿元'},secondaryValue:{label:'第二产业增加值',unit:'亿元'},
  tertiaryValue:{label:'第三产业增加值',unit:'亿元'},registeredPopulation:{label:'户籍人口（原表精度）',unit:'万人'}
};
const sources=[
  {id:'county-ledger-2022',title:'RolinW · 2022 年各县年鉴数值转录',url:repo+'/blob/'+release+'/data/processed/tree.js',note:'仅摘取具名县域统计值。原作者说明县域表来自县域统计年鉴，人口为户籍口径。未打包原项目或年鉴全文。'},
  {id:'county-book-2022',title:'国家统计局农村社会经济调查司 ·《中国县域统计年鉴2023（县市卷）》书目',url:'https://cnki.istiz.org.cn/CSYDMirror/area/Yearbook/Single/N2024030156?z=D19',note:'收录 2022 年全国 2,000 多个县域单位，县域数据仅覆盖部分市辖区。'},
  {id:'county-codes-2022',title:'2022 年县级行政区划代码清册',url:'https://github.com/yescallop/areacodes/blob/'+codeRelease+'/data/2022.txt',note:'源表有新名称对应旧码的记录，按同省唯一全名核对六位代码。'},
  {id:'county-kunshan-2022',title:'昆山市 · 2022 年生产总值与三次产业复核',url:'https://xczx.cctv.cn/special/flk/sfxjihe/jss/kss/index.shtml'},
  {id:'county-jianyang-2022',title:'简阳市统计局 · 2022 年统计公报（转引）',url:'https://www.zgcounty.com/wap/news/40847.html'}
];
const rows=[];
let residuals=0,placeholders=0;
for(const province of tree.children) for(const prefecture of province.children) for(const r of prefecture.children) {
  if(r.level==='residual'){residuals++;continue}
  assert.equal(r.level,'county');
  if([r.gdp,r.p1,r.p2,r.p3,r.pop].every(v=>v===0)){placeholders++;continue}
  let id=r.code;
  if(codes.get(id)!==r.name){
    const matches=provinceNames.get(province.code.slice(0,2)+'/'+r.name)||[];
    assert.equal(matches.length,1,r.code+' '+r.name);
    id=matches[0];
  }
  for(const val of [r.gdp,r.p1,r.p2,r.p3,r.pop]) assert.ok(Number.isFinite(val)&&val>=0,r.name);
  assert.ok(r.gdp>0 && Math.abs(r.gdp-r.p1-r.p2-r.p3)<0.021,r.name);
  const row={id,sourceCode:r.code,name:r.name,provinceId:province.code,year:2022,censusId:census.get(id)?.name===r.name?id:null,
    gdp:r.gdp,primaryValue:r.p1,secondaryValue:r.p2,tertiaryValue:r.p3,registeredPopulation:r.pop||null};
  if(r.name==='阿拉山口市') {
    // The 10,000-person source precision cannot resolve the population shown as zero.
    row.note='户籍人口的原表精度为整万人，此行源数为 0，留为空值。第一产业为源表两位小数的记录。';
  }
  if(r.name==='昆山市') row.sources=['county-kunshan-2022'];
  if(r.name==='简阳市') row.sources=['county-jianyang-2022'];
  rows.push(row);
}
rows.sort((a,b)=>a.id.localeCompare(b.id));
assert.equal(rows.length,2056);
assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
assert.equal(residuals,267);
assert.equal(placeholders,1);
const methodology='2022 年价县域生产总值及三次产业增加值（亿元），户籍人口按原表保留整万人。剔除未单列市辖区的上级差额估计及全零占位。与七普跨年连接要求六位代码和县名一致；区划变化记录在独立县域经济表中保留。';
const data={year:2022,rows,metrics,sources,methodology};
fs.writeFileSync(path.join(root,'dist/data/county-economics.js'),'window.CIV_COUNTY_ECONOMICS='+JSON.stringify(data)+';\n');
console.log(rows.length+' counties, '+rows.filter(r=>r.censusId).length+' exact census matches, '+rows.filter(r=>r.id!==r.sourceCode).length+' codes reconciled.');
