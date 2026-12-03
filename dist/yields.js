/* Allocate published totals to the hexes in each reporting area. */
(() => {
  'use strict';

  function nonnegative(value) {
    return Number.isFinite(value) && value >= 0;
  }

  function groupWeights(areas, weights) {
    const groups = new Map();
    areas.forEach((area, index) => {
      const weight = weights[index];
      if (area == null || !nonnegative(weight)) return;
      if (!groups.has(area.id)) groups.set(area.id, {area, indexes: [], sum: 0});
      const group = groups.get(area.id);
      group.indexes.push(index);
      group.sum += weight;
    });
    return groups;
  }

  // Largest remainders keep whole people, tonnes or ten-thousand yuan additive.
  function allocate(groups, weights, totalFor, unitsPerValue) {
    const values = Array(weights.length).fill(null);
    for (const {area, indexes, sum} of groups.values()) {
      const total = totalFor(area);
      if (!nonnegative(total) || (sum === 0 && total > 0)) continue;
      const units = Math.round(total * unitsPerValue);
      const remainders = [];
      let remaining = units;
      for (const index of indexes) {
        const target = sum > 0 ? units * (weights[index] / sum) : 0;
        const whole = Math.floor(target);
        values[index] = whole / unitsPerValue;
        remaining -= whole;
        if (weights[index] > 0) remainders.push({index, fraction: target - whole});
      }
      remainders.sort((a, b) => b.fraction - a.fraction || a.index - b.index);
      for (let n = 0; n < remaining; n++) {
        const index = remainders[n].index;
        values[index] = (Math.round(values[index] * unitsPerValue) + 1) / unitsPerValue;
      }
    }
    return values;
  }

  window.buildCivYields = function ({geo, stats, surface, themes, grid, cellEconomy, cellProvince}) {
    const people = geo.cells.map((_, i) => grid?.people?.[i]);
    const crops = geo.cells.map((_, i) => {
      const cell = surface?.cells?.[i];
      // With 541 samples, percentages rounded to 0.1% give a unique integer count.
      if (!cell || !nonnegative(cell.crop) || !(cell.samples > 0 && cell.samples < 1000)) return null;
      return Math.round(cell.samples * cell.crop / 100);
    });
    const provinceCrop = groupWeights(cellProvince, crops);
    const provincePeople = groupWeights(cellProvince, people);
    const cityPeople = groupWeights(cellEconomy, people);
    const provinceGDP = new Map(stats.provinces.map(p => [p.id, p.gdp]));
    const grainTonnes = province => {
      const tenThousandTonnes = themes.provinces[province.id]?.grainOutput;
      return nonnegative(tenThousandTonnes) ? tenThousandTonnes * 10000 : null;
    };
    const yields = [
      {
        key: 'yieldFood', name: '粮食 · 地块粮食产量估算', unit: '吨',
        note: '国家统计局 2024 年各省全年粮食产量，按省内各格 2024 年 MODIS 耕地类样点数分摊。混合农田另列地类，不计入权重。同省各格相加等于省级公布值，格内实收产量可能不同。',
        values: allocate(provinceCrop, crops, grainTonnes, 1),
        stops: [0, 10000, 50000, 150000, 350000], palette: 'green'
      },
      {
        key: 'yieldGold', name: '金币 · 地块 GDP 估算', unit: '亿元',
        note: '2024 年各省现价 GDP，按省内各格 2020 年 JRC GHS-POP 居住人口占比分摊，以万元为分配单位。省内加总等于已收录省级 GDP，居住人口权重与经济活动实际发生地可能不同。',
        values: allocate(provincePeople, people, p => provinceGDP.get(p.id), 10000),
        stops: [0, 5, 30, 120, 500], palette: 'gold'
      }
    ];
    const employment = [
      ['production', 'yieldProduction', '产能', '采矿、制造、建筑', [0, 500, 2500, 10000, 40000], 'earth'],
      ['science', 'yieldScience', '科研', '信息传输、软件和信息技术服务，以及科学研究和技术服务', [0, 100, 500, 2500, 10000], 'people'],
      ['culture', 'yieldCulture', '文化', '文化、体育和娱乐', [0, 50, 200, 1000, 4000], 'earth']
    ];
    for (const [sector, key, label, industries, stops, palette] of employment) {
      yields.push({
        key, name: label + ' · 地块行业就业估算', unit: '人',
        note: '《中国城市统计年鉴2019》所载 2018 年全市城镇单位' + industries +
          '行业就业人数，按同市各格 2020 年 JRC GHS-POP 居住人口占比分摊。数值为按居住分布估算的就业人数，工作地点未观测。原表缺数的城市和无人口栅格的地块留空。',
        values: allocate(cityPeople, people, city => city.jobs?.[sector], 1),
        stops, palette
      });
    }
    return yields;
  };
})();
