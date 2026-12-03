// The probe reads the canvas render coordinates. All selections and gestures use browser input.
const assert = require('node:assert/strict');

async function installMapProbe(page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'CivMap', {
      configurable: true,
      set(MapClass) {
        class MeasuredMap extends MapClass {
          constructor(...args) {
            super(...args);
            window.measuredAtlas = this;
          }
        }
        Object.defineProperty(window, 'CivMap', {value: MeasuredMap, configurable: true});
      }
    });
  });
}

const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const camera = page => page.evaluate(() => {
  const m = window.measuredAtlas;
  return [m.center.x, m.center.y, m.metersPerPixel()];
});

async function drawerAnchor(page, touch) {
  if (!touch) {
    await page.locator('#collapse-detail').click();
    await frame(page);
  }
  const point = await page.evaluate(mobile => {
    const m = window.measuredAtlas, box = m.canvas.getBoundingClientRect();
    const points = mobile ? [[90, 414 - box.y]] : [];
    for (let y = m.height * .26; y < m.height * .53; y += 11) {
      for (let x = m.width * .28; x < m.width * .59; x += 13) points.push([x, y]);
    }
    for (const [px, py] of points) {
      const world = m.world(px, py), cell = m.nearCell(...world);
      const x = px + box.x, y = py + box.y;
      if (cell && m.provinceAt(...world, cell.province)?.code === cell.province &&
          !m.hitTest(px, py) && document.elementFromPoint(x, y) === m.canvas) {
        return {x, y, world, id: String(cell.index), scale: m.metersPerPixel()};
      }
    }
  }, touch);
  assert(point, '可见的裸土地格');
  if (touch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  const check = async () => {
    await frame(page);
    const observed = await page.evaluate(world => {
      const m = window.measuredAtlas, box = m.canvas.getBoundingClientRect();
      const [px, py] = m.pixel(...world), x = px + box.x, y = py + box.y;
      return {x, y, id: m.active?.id, scale: m.metersPerPixel(), visible: document.elementFromPoint(x, y) === m.canvas};
    }, point.world);
    assert.equal(observed.id, point.id);
    assert(observed.visible, '选中地块应在剩余画布内可见');
    assert(Math.hypot(point.x - observed.x, point.y - observed.y) < 1.5, JSON.stringify({point, observed}));
    assert(Math.abs(observed.scale - point.scale) < 1e-7, '抽屉变化应保持实际地图比例');
    return observed;
  };
  const seen = await check();
  console.log('  地块', point.id, '展开前后屏幕坐标', [point.x, point.y, seen.x, seen.y].map(Math.round).join(' '));
  await page.locator('#collapse-detail').click();
  await check();
  await page.locator('#open-detail').click();
  await check();
}

const desktopCases = [
  ['都市圈普通点击保持镜头，叠加 5 公里视角仍可读细格，后退恢复细格档案', async page => {
    await page.locator('#layers-toggle').click();
    for (const key of ['cities', 'wonders', 'facilities']) await page.locator('[data-layer="' + key + '"]').uncheck();
    await page.locator('[data-layer="metros"]').check();
    await page.locator('#layers-toggle').click();
    await frame(page);
    const before = await camera(page);
    const [x, y] = await page.evaluate(() => {
      const m = window.measuredAtlas, rect = m.canvas.getBoundingClientRect();
      const [px, py] = m.pixel(...m.geo.project(121.475, 31.234));
      return [px + rect.x, py + rect.y];
    });
    await page.mouse.click(x, y);
    await frame(page);
    assert.equal(await page.evaluate(() => window.measuredAtlas.active.id), 'fua-10097');
    assert.deepEqual(await camera(page), before);
    await page.locator('#layers-toggle').click();
    await page.locator('#extended-lens').selectOption('localPopulation');
    await frame(page);
    await page.mouse.click(x, y);
    await frame(page);
    const selected = await page.evaluate(() => {
      const a = window.measuredAtlas.active;
      return {id: a.id, type: a.type, fine: a.fine};
    });
    assert.equal(selected.type, 'hex');
    assert(selected.fine.pop > 0);
    assert.match(await page.locator('#dossier').innerText(), /5 公里人口细格/);
    assert.deepEqual(await camera(page), before);
    await page.locator('#dossier [data-pick^="province:"]').click();
    await page.goBack();
    await page.waitForFunction(() => window.measuredAtlas.active?.type === 'hex');
    assert.deepEqual(await page.evaluate(() => window.measuredAtlas.active.fine), selected.fine);
    assert.deepEqual(await camera(page), before);
    assert.match(await page.locator('#dossier').innerText(), /5 公里人口细格/);
  }],
  ['连续单击及双击同一错位避让地标，持续选中原地标', async page => {
    await frame(page);
    const point = await page.evaluate(() => {
      const m = window.measuredAtlas, box = m.canvas.getBoundingClientRect();
      const marks = m.hits.filter(h => h.a.type === 'wonder' && h.rect);
      for (const h of marks) {
        const [x, y] = m.pixel(h.a.x, h.a.y);
        if (Math.hypot(h.px - x, h.py - y) < 8) continue;
        const lx = box.x + (h.rect[0] + h.rect[2]) / 2, ly = box.y + (h.rect[1] + h.rect[3]) / 2;
        if (document.elementFromPoint(lx, ly) === m.canvas) return {x: lx, y: ly, id: h.a.id};
      }
    });
    assert(point, '可见的避让地标与文字');
    for (let i = 0; i < 2; i++) {
      await page.mouse.click(point.x, point.y);
      await frame(page);
      assert.equal(await page.evaluate(() => window.measuredAtlas.active.id), point.id);
    }
    const before = await camera(page);
    await page.mouse.dblclick(point.x, point.y);
    await frame(page);
    assert.equal(await page.evaluate(() => window.measuredAtlas.active.id), point.id);
    assert(Math.abs((await camera(page))[2] * 1.7 - before[2]) < 1e-7);
  }],
  ['桌面点击地块打开侧栏及反复展开收起均保持点击锚点', page => drawerAnchor(page, false)]
];

const mobileCases = [
  ['手机轻点地块展开底部档案及反复收起均保持点击锚点', page => drawerAnchor(page, true)],
  ['被手机档案覆盖的原点击位置移到可见画布内', async page => {
    await frame(page);
    const point = await page.evaluate(() => {
      const m = window.measuredAtlas, b = m.canvas.getBoundingClientRect();
      for (let y = m.height * .75; y > m.height * .61; y -= 6) {
        for (let x = m.width * .28; x < m.width * .8; x += 6) {
          const world = m.world(x, y), cell = m.nearCell(...world);
          if (cell && m.provinceAt(...world, cell.province)?.code === cell.province &&
              !m.hitTest(x, y) && document.elementFromPoint(x + b.x, y + b.y) === m.canvas) {
            return {x: x + b.x, y: y + b.y, world, id: String(cell.index)};
          }
        }
      }
    });
    assert(point, '抽屉覆盖区域中的地块');
    await page.touchscreen.tap(point.x, point.y);
    await frame(page);
    const seen = await page.evaluate(world => {
      const m = window.measuredAtlas, b = m.canvas.getBoundingClientRect();
      const [px, py] = m.pixel(...world);
      return {id: m.active?.id, x: px + b.x, y: py + b.y, bottom: b.bottom,
        visible: document.elementFromPoint(px + b.x, py + b.y) === m.canvas};
    }, point.world);
    assert.equal(seen.id, point.id);
    assert(point.y > seen.bottom && seen.y < seen.bottom && seen.visible, JSON.stringify({point, seen}));
    assert(Math.abs(seen.x - point.x) < 1.5);
  }],
  ['手指轻点伴随小幅滑动仍选中原标记', async page => {
    await frame(page);
    const point = await page.evaluate(() => {
      const m = window.measuredAtlas, b = m.canvas.getBoundingClientRect();
      const h = m.hits.find(h => h.a.type === 'city' && h.a !== m.active &&
        document.elementFromPoint(b.x + h.px, b.y + h.py) === m.canvas);
      return h && {x: b.x + h.px, y: b.y + h.py, id: h.a.id};
    });
    assert(point, '可点选城市图标');
    const client = await page.context().newCDPSession(page);
    try {
      for (const [type, dx, dy] of [['touchStart', 0, 0], ['touchMove', 4, 2], ['touchEnd', 0, 0]]) {
        await client.send('Input.dispatchTouchEvent', {type, touchPoints: type === 'touchEnd' ? [] : [{x: point.x + dx, y: point.y + dy}]});
      }
    } finally { await client.detach(); }
    await frame(page);
    assert.equal(await page.evaluate(() => window.measuredAtlas.active.id), point.id);
  }]
];

module.exports = {installMapProbe, desktopCases, mobileCases};
