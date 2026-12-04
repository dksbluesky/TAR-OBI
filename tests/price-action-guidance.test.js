'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'shared-market.js'), 'utf8'), context);
const guide = context.window.MarketData.analyzePriceActionGuidance;
const start = Date.parse('2026-12-03T09:30:00+08:00');
const bar = (index, close, volume = 500, period = 5) => ({
    start: start + index * period * 60000, open: close, high: close + 0.5,
    low: close - 0.5, close, volume
});
const range = { rangeLow: 218.45, rangeHigh: 220.55 };

const oneBar = guide({ bars: [bar(0, 220.60)], ema: 220, period: 120, ...range });
assert.match(oneBar.title, /120 分 · 價格行為資料不足/);
assert.match(oneBar.pending, /Entry Assessment/);

const above = guide({ bars: [bar(0, 220.30), bar(1, 221.20, 800)], ema: 220.10,
    signals: [{ start: start + 300000, label: 'H2' }], currentPrice: 221.60, ...range });
assert.match(above.title, /5 分 · 完成 K 站上 OR30 上緣/);
assert.match(above.evidence, /221\.20.*EMA20 220\.10.*1\.60 倍.*H2.*現價 221\.60/);
assert.match(above.pending, /220\.55.*收回其下.*Entry Assessment/);
assert.doesNotMatch(above.title + above.pending, /\bBUY\b|\bSELL\b|\bSHORT\b/);

const returned = guide({ bars: [bar(0, 220.30), bar(1, 221.20, 800)], ema: 220.10,
    currentPrice: 219.50, ...range });
assert.match(returned.title, /曾上破，現價已回落/);
assert.match(returned.pending, /新的完成 K 重新收在 220\.55 上方/);
assert.match(guide({ bars: [bar(0, 220.30), bar(1, 221.20, 800)], ema: 220.10,
    currentPrice: 220.55, ...range }).title, /現價已回落/);

const inside = guide({ bars: [bar(0, 219.00, 500, 15), bar(1, 220.00, 600, 15)],
    ema: 219.50, period: 15, currentPrice: 219.80, ...range });
assert.match(inside.title, /15 分 · OR30 區間內/);
assert.match(inside.pending, /220\.55.*218\.45/);
assert.match(guide({ bars: [bar(0, 219.00, 500, 15), bar(1, 220.00, 600, 15)],
    period: 15, currentPrice: 221.00, ...range }).title, /現價暫時越界/);

const below = guide({ bars: [bar(0, 219.00, 500, 60), bar(1, 218.00, 700, 60)],
    ema: 219.20, period: 60, currentPrice: 217.90, ...range });
assert.match(below.title, /60 分 · 完成 K 跌破 OR30 下緣/);
assert.match(below.pending, /218\.45 上方.*Entry Assessment/);
assert.match(guide({ bars: [bar(0, 219.00, 500, 60), bar(1, 218.00, 700, 60)],
    ema: 219.20, period: 60, currentPrice: 218.70, ...range }).title, /曾跌破，現價已回到下緣上方/);
assert.match(guide({ bars: [bar(0, 219.00, 500, 60), bar(1, 218.00, 700, 60)],
    ema: 219.20, period: 60, currentPrice: 218.45, ...range }).title, /曾跌破，現價觸及下緣/);

const gap = guide({ bars: [bar(0, 219), bar(2, 220)], ema: 219.50, ...range });
assert.match(gap.title, /資料不足/);
const noEma = guide({ bars: [bar(0, 219), bar(1, 220)], period: 5, ...range });
assert.match(noEma.evidence, /EMA20 資料不足/);
console.log('price action guidance tests passed');
