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
assert.match(oneBar.evidence, /220\.60/);
assert.match(oneBar.pending, /Entry Assessment/);

const above = guide({ bars: [bar(0, 220.30), bar(1, 221.20, 800)], ema: 220.10,
    signals: [{ start: start + 300000, label: 'H2' }], currentPrice: 221.60, ...range });
assert.match(above.title, /5 分 · 本根完成 K 收過 OR30 上緣/);
assert.match(above.evidence, /221\.20.*1\.60 倍.*EMA20 220\.10.*H2.*現價 221\.60/);
assert.match(above.pending, /下一根完成 K.*220\.55.*未獲延續.*Entry Assessment/);
assert.doesNotMatch(above.title + above.pending, /\bBUY\b|\bSELL\b|\bSHORT\b/);

const returned = guide({ bars: [bar(0, 220.30), bar(1, 221.20, 800)], ema: 220.10,
    currentPrice: 219.50, ...range });
assert.equal(returned.title, above.title, 'current quote does not rewrite a completed-candle event');
assert.match(returned.pending, /現價已回到 OR30 上緣 220\.55 以下.*本週期 K 尚未完成/);
assert.doesNotMatch(returned.pending, /上破未延續/);

const inside = guide({ bars: [bar(0, 219.00, 500, 15), bar(1, 220.00, 600, 15)],
    ema: 219.50, period: 15, currentPrice: 219.80, ...range });
assert.match(inside.title, /15 分 · 收盤與高低點較前根抬高/);
assert.match(inside.evidence, /OR30 218\.45–220\.55.*本根收盤在區間內/);
const quoteOnlyBreak = guide({ bars: [bar(0, 219.00, 500, 15), bar(1, 220.00, 600, 15)],
    period: 15, currentPrice: 221.00, ...range });
assert.equal(quoteOnlyBreak.title, inside.title);
assert.match(quoteOnlyBreak.pending, /現價已高於 OR30 上緣.*完成 K 尚未確認上破/);

const below = guide({ bars: [bar(0, 219.00, 500, 60), bar(1, 218.00, 700, 60)],
    ema: 219.20, period: 60, currentPrice: 217.90, ...range });
assert.match(below.title, /60 分 · 本根完成 K 收低於 OR30 下緣/);
assert.match(below.pending, /下一根完成 K.*218\.45.*未獲延續/);
const belowQuoteReturned = guide({ bars: [bar(0, 219.00, 500, 60), bar(1, 218.00, 700, 60)],
    ema: 219.20, period: 60, currentPrice: 218.70, ...range });
assert.equal(belowQuoteReturned.title, below.title);
assert.match(belowQuoteReturned.pending, /現價已回到 OR30 下緣 218\.45 以上.*本週期 K 尚未完成/);

const upSequence = [bar(0, 223, 100), bar(1, 224, 200), bar(2, 225, 300)];
const downSequence = [bar(0, 228, 300), bar(1, 226, 200), bar(2, 225, 100)];
const rising = guide({ bars: upSequence, ema: 224, currentPrice: 225, ...range });
const falling = guide({ bars: downSequence, ema: 224, currentPrice: 225, ...range });
assert.match(rising.title, /收盤與高低點較前根抬高/);
assert.match(falling.title, /收盤與高低點較前根降低/);
assert.notEqual(rising.pending, falling.pending,
    'opposite completed-candle and volume sequences above the same OR30 level need distinct readings');
assert.doesNotMatch(rising.title + falling.title + rising.pending + falling.pending, /支撐|放量|高機率/);

assert.match(guide({ bars: [bar(0, 221.20), bar(1, 220.10)], ...range }).title,
    /前根在 OR30 上方，本根收回上緣以下/);
assert.match(guide({ bars: [bar(0, 218.00), bar(1, 218.90)], ...range }).title,
    /前根在 OR30 下方，本根收回下緣以上/);

const gap = guide({ bars: [bar(0, 219), bar(2, 220)], ema: 219.50, ...range });
assert.match(gap.title, /資料不足/);
const noEma = guide({ bars: [bar(0, 219), bar(1, 220)], period: 5, ...range });
assert.match(noEma.evidence, /EMA20 資料不足/);
console.log('price action guidance tests passed');
