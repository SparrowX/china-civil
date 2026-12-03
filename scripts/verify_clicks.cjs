#!/usr/bin/env node
// npm install --no-save playwright && npx playwright install chromium
// node scripts/verify_clicks.cjs [path/to/index.html]
// Set CHROMIUM_EXECUTABLE for a locally installed browser. Set CHROMIUM_SINGLE_PROCESS=1
// for environments where Chromium cannot spawn its normal child processes.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const mapCases = require('./verify_map_clicks.cjs');

const target = process.argv[2] || path.join(__dirname, '../index.html');
const entry = /^https?:\/\//i.test(target) ? target : pathToFileURL(path.resolve(target)).href;
const desktop = {viewport: {width: 1440, height: 920}};
const mobile = {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 1};
let passed = 0, failed = 0;
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const title = page => page.locator('#dossier .city-title h2').innerText();
const scale = page => page.locator('#scale-line').evaluate(el => [el.style.width, el.previousElementSibling.textContent]);
const atlasSearch = page => page.getByRole('searchbox', {name: '检索当前图鉴'});
const activeView = (page, view) => page.locator('#nav-' + view + '[aria-current="page"]').waitFor();

async function citySearch(page) {
  await page.locator('#nav-explorer').click();
  await page.locator('[data-cx-type="city"]').click();
  await atlasSearch(page).click();
  await page.keyboard.insertText('武汉');
  await page.locator('tr[data-cx-row] .cx-name').filter({hasText: '武汉'}).waitFor();
}

async function runDevice(options, cases, mapScenarios) {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_EXECUTABLE,
    args: process.env.CHROMIUM_SINGLE_PROCESS === '1' ? ['--no-zygote', '--single-process', '--in-process-gpu'] : []});
  try {
    const context = await browser.newContext({...options, offline: entry.startsWith('file:')});
    context.setDefaultTimeout(6500);
    for (const [name, run] of [...cases, ...mapScenarios]) {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        if (mapScenarios.some(([, scenario]) => scenario === run)) await mapCases.installMapProbe(page);
        await page.goto(entry);
        await page.locator('#map canvas').waitFor();
        await run(page);
        assert.deepEqual(errors, [], '页面脚本异常');
        console.log('通过', name);
        passed++;
      } catch (error) {
        failed++;
        console.error('失败', name, String(error.message));
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
}

const desktopCases = [
  ['从武汉市查看同规模地区，再退出城市档案',async page=>{
    await page.locator('[data-city-statistics]').click();
    const peers=page.locator('#dialog details').filter({has:page.getByText('比较人口相近的地区',{exact:true})});
    await peers.locator('summary').click();
    const links=peers.locator('[data-pick]');
    assert.equal(await links.count(),5);
    const actual=await links.evaluateAll(rows=>rows.map(row=>row.dataset.pick.split(':')[1]));
    const expected=await page.evaluate(()=>{
      const rows=window.CivAtlas.rows('prefecture'),wuhan=rows.find(r=>r.name==='武汉市');
      return rows.filter(r=>r!==wuhan&&Number.isFinite(r.pop)).sort((a,b)=>Math.abs(a.pop-wuhan.pop)-Math.abs(b.pop-wuhan.pop)||String(a.id).localeCompare(String(b.id))).slice(0,5).map(r=>String(r.id));
    });
    assert.deepEqual(actual,expected);
    const name=(await links.first().innerText()).split(' · ')[0];
    await links.first().click();assert.equal(await title(page),name);
    await page.keyboard.press('Escape');assert(await page.locator('#open-detail').isVisible());
  }],
  ['数值区间筛选、散点和清除',async page=>{
    await page.locator('#nav-explorer').click();await page.locator('.cx-limits summary').click();
    await page.getByLabel('数值筛选指标').selectOption('pop');
    const total=await page.locator('.cx-count').innerText();await page.getByLabel('最小值',{exact:true}).fill('10000');
    const count=Number((await page.locator('.cx-count').innerText()).split('/')[0]);
    assert.ok(count>0&&count<10);assert.equal(await page.locator('tr[data-cx-row]').count(),count);
    await page.getByLabel('最大值',{exact:true}).fill('9000');assert.equal(await page.locator('tr[data-cx-row]').count(),0);
    assert.equal(await page.locator('.cx-dot').count(),0);
    await page.getByRole('button',{name:'清除条件'}).click();assert.equal(await page.locator('.cx-count').innerText(),total);
  }],
  ['全国金币报告可查看省份排名并定位',async page=>{
    await page.getByRole('button',{name:/全国 GDP/}).click();
    await page.locator('#dialog [data-national-region]').first().click();
    assert.match(await page.locator('#panel-label').innerText(),/地方志/);
  }],
  ['帮助快捷键、搜索与输入隔离',async page=>{
    await page.keyboard.press('?');await page.getByRole('heading',{name:'操作帮助'}).waitFor();
    await page.keyboard.press('Escape');await page.keyboard.press('Control+k');
    await page.locator('#query').fill('l?r');assert.equal(await page.locator('#query').inputValue(),'l?r');
  }],
  ['小地图移动视野并保留比例',async page=>{
    await page.locator('#zoom-in').click();await page.locator('#mini-toggle').click();
    const rect=page.locator('#mini-view'),x=await rect.getAttribute('x'),before=await scale(page);
    await page.locator('#mini-atlas').click({position:{x:30,y:25}});await frame(page);
    assert.notEqual(await rect.getAttribute('x'),x);assert.deepEqual(await scale(page),before);
  }],
  ['重开地图链接恢复城市及视角并导出PNG',async page=>{
    await citySearch(page);await page.locator('.cx-name').filter({hasText:'武汉'}).first().click();
    await page.locator('[data-lens="elevation"]').click();await page.locator('#share-map').click();
    const url=await page.locator('#map-url').inputValue();assert.ok(new URL(url).hash);
    const download=page.waitForEvent('download');await page.locator('#save-map-image').click();
    const file=await download;
    assert.match(file.suggestedFilename(),/\.png$/);
    const bytes=require('node:fs').readFileSync(await file.path());
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert(bytes.readUInt32BE(16)>100 && bytes.readUInt32BE(20)>100);
    await page.locator('#dialog-close').click();await page.locator('[data-lens="terrain"]').click();
    await page.locator('#nav-explorer').click();await page.goto(url);
    await activeView(page,'map');assert.equal(await page.locator('#extended-lens').inputValue(),'elevation');
    await page.goto('about:blank');await page.goto(url);await page.locator('#map canvas').waitFor();
    assert.match(await title(page),/武汉/);assert.equal(await page.locator('#extended-lens').inputValue(),'elevation');
  }],
  ['桌面首屏完整显示地图、底部控件与档案滚动区', async page => {
    const rect = await page.locator('#map canvas').boundingBox();
    const lens = await page.locator('[data-lens="terrain"]').boundingBox();
    const viewport = page.viewportSize();
    console.log(`  桌面视口 ${viewport.width}×${viewport.height}，画布顶部 ${rect.y}、高度 ${Math.round(rect.height)} CSS 像素`);
    assert(rect.y >= 0 && rect.y + rect.height <= viewport.height + 1, JSON.stringify(rect));
    assert(lens.y >= 0 && lens.y + lens.height <= viewport.height + 1, JSON.stringify(lens));
  }],
  ['地图放大、缩小、全国视野', async page => {
    const initial = await scale(page);
    await page.locator('#zoom-in').click();
    assert.notDeepEqual(await scale(page), initial);
    await page.locator('#zoom-out').click();
    assert.deepEqual(await scale(page), initial);
    await page.locator('#zoom-in').click();
    await page.locator('#zoom-home').click();
    assert.deepEqual(await scale(page), initial);
  }],
  ['拖动后地图移动，档案仍为原记录', async page => {
    const selection = await title(page);
    const map = page.locator('#map canvas');
    const rect = await map.boundingBox();
    const x = Math.round(rect.x + rect.width * .55), y = Math.round(rect.y + Math.min(rect.height, page.viewportSize().height - rect.y) * .46);
    const clip = {x: x - 60, y: y - 60, width: 120, height: 120};
    const before = await page.screenshot({clip});
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 110, y + 65, {steps: 8});
    await page.mouse.up();
    await page.mouse.move(5, 5);
    await frame(page);
    assert(!before.equals(await page.screenshot({clip})), '拖动前后的地图片段应不同');
    assert.equal(await title(page), selection);
  }],
  ['图层复选、地图视角、收起及重开档案', async page => {
    await page.locator('#layers-toggle').click();
    const grid = page.locator('input[data-layer="grid"]');
    const initial = await grid.isChecked();
    await grid.click();
    assert.notEqual(await grid.isChecked(), initial);
    await grid.click();
    await page.locator('#layers-toggle').click();
    await page.locator('[data-lens="elevation"]').click();
    assert.equal(await page.locator('[data-lens="elevation"]').getAttribute('aria-pressed'), 'true');
    await page.locator('#collapse-detail').click();
    await page.locator('#open-detail').click();
    assert(!await page.locator('#atlas').evaluate(el => el.classList.contains('detail-closed')));
  }],
  ['搜索框无结果、Escape 关闭、搜索结果定位', async page => {
    await page.locator('#search-open').click();
    await page.keyboard.insertText('zzzzzzzzzz');
    assert.match(await page.locator('#results').innerText(), /未找到/);
    await page.keyboard.press('Escape');
    assert(!await page.locator('#dialog').isVisible());
    await page.locator('#search-open').click();
    await page.keyboard.insertText('成都');
    await page.locator('#results button').first().click();
    await activeView(page, 'map');
    assert.match(await title(page), /成都/);
  }],
  ['数据来源切换类别、关闭后留在原页', async page => {
    await page.locator('#nav-explorer').click();
    await page.locator('#sources-open').click();
    await page.locator('#dialog [data-src]').last().click();
    assert(await page.locator('#dialog').isVisible());
    await page.locator('#dialog-close').click();
    assert(!await page.locator('#dialog').isVisible());
    await activeView(page, 'explorer');
  }],
  ['浏览器后退关闭搜索弹窗，保留顾问专题', async page => {
    await page.locator('#nav-advisors').click();
    await page.locator('[data-topic="culture"]').click();
    await page.locator('#search-open').click();
    await page.locator('#query').waitFor();
    await page.goBack();
    await page.locator('#dialog').waitFor({state: 'hidden'});
    await activeView(page, 'advisors');
    assert.equal(await page.locator('[data-topic="culture"]').getAttribute('aria-pressed'), 'true');
  }],
  ['逐一点击所有图鉴类别并检查列表', async page => {
    await page.locator('#nav-explorer').click();
    const tabs = page.locator('[data-cx-type]');
    const count = await tabs.count();
    assert(count >= 15);
    for (const tab of await tabs.all()) {
      await tab.click();
      assert.equal(await tab.getAttribute('aria-pressed'), 'true');
      assert(await page.locator('#explorer tr[data-cx-row]').count() > 0, await tab.innerText());
    }
    console.log('  图鉴类别', count);
  }],
  ['逐一点击所有顾问专题并检查排名', async page => {
    await page.locator('#nav-advisors').click();
    const tabs = page.locator('[data-topic]');
    const count = await tabs.count();
    assert(count >= 14);
    for (const tab of await tabs.all()) {
      await tab.click();
      assert.equal(await tab.getAttribute('aria-pressed'), 'true');
      assert(await page.locator('.cx-advisors [data-rank]').count() > 0, await tab.innerText());
    }
    console.log('  顾问专题', count);
  }],
  ['更换散点图坐标轴、查看点位提示并定位同名城市', async page => {
    await citySearch(page);
    const axis = page.locator('[data-cx-axis="x"]');
    assert.equal(await axis.inputValue(), 'pop');
    await axis.focus();
    await axis.press('g'); // Browser-native select typeahead selects GDP.
    assert.equal(await axis.inputValue(), 'gdp');
    assert.equal(await page.locator('[data-cx-axis="y"]').inputValue(), 'pop');
    const mark = page.locator('.cx-dot[aria-label*="武汉"] circle.cx-dot-mark');
    await mark.hover();
    assert.match(await page.locator('.cx-tooltip:visible').innerText(), /武汉/);
    await mark.click();
    await activeView(page, 'map');
    assert.match(await title(page), /武汉/);
  }],
  ['翻页改变记录、排序、点击数值留在图鉴', async page => {
    await page.locator('#nav-explorer').click();
    await page.locator('[data-cx-type="county"]').click();
    const row = page.locator('tr[data-cx-row]').first();
    const first = await row.getAttribute('data-cx-row');
    await page.locator('[data-page="1"]').click();
    assert.notEqual(await row.getAttribute('data-cx-row'), first);
    await page.locator('[data-page="-1"]').click();
    assert.equal(await row.getAttribute('data-cx-row'), first);
    await page.locator('[data-cx-sort="name"]').click();
    assert.equal(await page.locator('th:has([data-cx-sort="name"])').getAttribute('aria-sort'), 'ascending');
    await row.locator('td').first().click();
    await activeView(page, 'explorer');
  }],
  ['点名称定位，浏览器后退保留搜索和滚动，前进恢复同一档案', async page => {
    await citySearch(page);
    const name = page.locator('tr[data-cx-row] .cx-name').first();
    await name.scrollIntoViewIfNeeded();
    const scroll = await page.locator('#explorer .cx-explorer').evaluate(el => el.scrollTop);
    await name.click();
    await activeView(page, 'map');
    assert.match(await title(page), /武汉/);
    await page.goBack();
    await activeView(page, 'explorer');
    assert.equal(await atlasSearch(page).inputValue(), '武汉');
    assert(Math.abs(await page.locator('#explorer .cx-explorer').evaluate(el => el.scrollTop) - scroll) <= 2);
    await page.goForward();
    await activeView(page, 'map');
    assert.match(await title(page), /武汉/);
  }],
  ['两次访问图鉴停在不同滚动位置，连续后退和前进逐次还原', async page => {
    await page.setViewportSize({width: 1120, height: 640});
    await page.locator('#nav-explorer').click();
    const pane = page.locator('#explorer .cx-explorer');
    const max = await pane.evaluate(el => el.scrollHeight - el.clientHeight);
    assert(max > 60, `图鉴应可滚动，实测 ${max}`);
    const box = await pane.boundingBox();
    const top = () => pane.evaluate(el => el.scrollTop);
    async function scroll(delta) {
      const prior = await top();
      await page.mouse.move(box.x + 8, box.y + 150);
      await page.mouse.wheel(0, delta);
      await page.waitForFunction(old => document.querySelector('#explorer .cx-explorer').scrollTop > old + 10, prior);
      return top();
    }
    const first = await scroll(Math.round(max / 3));
    await page.locator('#nav-advisors').click();
    await page.locator('#nav-explorer').click();
    const second = await scroll(Math.round(max * .55));
    assert(second > first + 10);
    await page.locator('#nav-map').click();
    await page.goBack();
    await activeView(page, 'explorer');
    assert(Math.abs(await top() - second) <= 2);
    await page.goBack();
    await activeView(page, 'advisors');
    await page.goBack();
    await activeView(page, 'explorer');
    assert(Math.abs(await top() - first) <= 2);
    await page.goForward();
    await activeView(page, 'advisors');
    await page.goForward();
    await activeView(page, 'explorer');
    assert(Math.abs(await top() - second) <= 2);
    console.log('  图鉴两次访问的滚动位置', first, second);
  }],
  ['地图选搜索结果，浏览器后退恢复先前的档案、视角和缩放', async page => {
    await page.locator('[data-lens="elevation"]').click();
    await page.locator('#zoom-in').click();
    const originalScale = await scale(page), originalTitle = await title(page);
    await page.locator('#search-open').click();
    await page.keyboard.insertText('成都');
    await page.locator('#results button').first().click();
    assert.match(await title(page), /成都/);
    await page.goBack();
    await page.waitForFunction(expected => document.querySelector('#dossier .city-title h2')?.textContent === expected, originalTitle);
    assert.deepEqual(await scale(page), originalScale);
    assert.equal(await page.locator('[data-lens="elevation"]').getAttribute('aria-pressed'), 'true');
    assert(!await page.locator('#dialog').isVisible());
  }],
  ['地图返回按钮回到原图鉴结果', async page => {
    await citySearch(page);
    await page.locator('tr[data-cx-row] .cx-name').first().click();
    await page.locator('#back-to-origin').click();
    await activeView(page, 'explorer');
    assert.equal(await atlasSearch(page).inputValue(), '武汉');
    assert.equal(await page.locator('[data-cx-type="city"]').getAttribute('aria-pressed'), 'true');
  }],
  ['顾问排名定位与比较全部记录，后退回原专题', async page => {
    await page.locator('#nav-advisors').click();
    await page.locator('[data-topic="energy"]').click();
    const rank = page.locator('.cx-advisors [data-rank]').first();
    const name = (await rank.getAttribute('title')).replace('在地图上查看', '');
    await rank.click();
    await activeView(page, 'map');
    assert((await title(page)).includes(name));
    await page.locator('#back-to-origin').click();
    await activeView(page, 'advisors');
    await page.locator('.cx-advisors [data-browse]').click();
    await activeView(page, 'explorer');
    assert(await page.locator('#explorer tr[data-cx-row]').count() > 0);
    await page.goBack();
    await activeView(page, 'advisors');
    assert.equal(await page.locator('[data-topic="energy"]').getAttribute('aria-pressed'), 'true');
  }],
  ['主导航保留顾问专题与图鉴筛选', async page => {
    await citySearch(page);
    await page.locator('#nav-advisors').click();
    await page.locator('[data-topic="energy"]').click();
    await page.locator('#nav-explorer').click();
    assert.equal(await atlasSearch(page).inputValue(), '武汉');
    await page.locator('#nav-advisors').click();
    assert.equal(await page.locator('[data-topic="energy"]').getAttribute('aria-pressed'), 'true');
  }]
];

const mobileCases = [
  ['手机打开全国人口报告、小地图与分享',async page=>{
    await page.locator('#map-help').tap();
    await page.locator('#dialog [data-report="pop"]').tap();
    await page.getByRole('heading',{name:'全国人口',exact:true}).waitFor();
    assert.ok(await page.locator('#dialog [data-national-region]').count()>20);
    await page.locator('#dialog-close').tap();
    await page.locator('#mini-toggle').tap();await page.locator('#mini-atlas').tap({position:{x:25,y:32}});
    await page.locator('#mini-toggle').tap();await page.locator('#share-map').tap();
    assert.ok(new URL(await page.locator('#map-url').inputValue()).hash.includes('at='));
  }],
  ['手机触控打开和关闭搜索，地图仍可缩放', async page => {
    await page.locator('#search-open').tap();
    assert(await page.locator('#query').isVisible());
    await page.locator('#dialog-close').tap();
    const before = await scale(page);
    await page.locator('#zoom-in').tap();
    assert.notDeepEqual(await scale(page), before);
  }],
  ['手机双指放大，两指分次抬起后仍停留在地图', async page => {
    const before = await scale(page);
    const cdp = await page.context().newCDPSession(page);
    const fingers = (left, right) => [{id: 1, x: left, y: 310}, {id: 2, x: right, y: 310}];
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints});
    await touch('touchStart', fingers(154, 234).slice(0, 1));
    await touch('touchStart', fingers(154, 234));
    for (const delta of [12, 24, 36, 50]) await touch('touchMove', fingers(154 - delta, 234 + delta));
    await touch('touchEnd', fingers(104, 284).slice(0, 1));
    await touch('touchEnd', []);
    await cdp.detach();
    await frame(page);
    assert.notDeepEqual(await scale(page), before);
    assert(await page.locator('#atlas').evaluate(el => el.classList.contains('detail-closed')));
    await activeView(page, 'map');
  }],
  ['手机轻触数值留在表格，轻触名称定位，返回图鉴', async page => {
    await page.locator('#nav-explorer').tap();
    const row = page.locator('tr[data-cx-row]').first();
    await row.locator('td').first().tap();
    await activeView(page, 'explorer');
    const name = await row.locator('.cx-name').innerText();
    await row.locator('.cx-name').tap();
    await activeView(page, 'map');
    assert((await title(page)).includes(name.trim()));
    await page.locator('#back-to-origin').tap();
    await activeView(page, 'explorer');
  }]
];

(async () => {
  await runDevice(desktop, desktopCases, mapCases.desktopCases);
  await runDevice(mobile, mobileCases, mapCases.mobileCases);
  console.log(`合计 ${passed} 项通过，${failed} 项失败`);
  process.exitCode = failed ? 1 : 0;
})().catch(error => {console.error(error); process.exitCode = 1;});
