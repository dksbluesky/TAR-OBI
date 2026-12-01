'use strict';

const assert = require('node:assert/strict');
const inspector = require('../candle-inspector.js');

const bars = [
    { start: 100, open: 10, high: 11, low: 9, close: 10.5 },
    { start: 200, open: 10.5, high: 12, low: 10, close: 11.5 }
];
const hits = bars.map((_, index) => ({
    index,
    attributes: {},
    getAttribute(name) { return name === 'data-candle-index' ? String(index) : this.attributes[name]; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    closest(selector) { return selector === '[data-candle-index]' ? this : null; }
}));
const svg = {
    contains(target) { return hits.includes(target); },
    querySelector(selector) { return hits[Number(selector.match(/\d+/)?.[0])] || null; }
};
const readout = { textContent: '', dataset: {} };
const describe = bar => `開 ${bar.open} 高 ${bar.high} 低 ${bar.low} 收 ${bar.close}`;

assert.equal((inspector.targets(2, 50, 20, 10, 250).match(/data-candle-index=/g) || []).length, 2);
inspector.bind(svg, readout, bars, { seriesKey: '006208:5', describe });
assert.match(readout.textContent, /開 10\.5 高 12 低 10 收 11\.5/, 'latest candle is visible before hovering');
svg.onpointermove({ target: hits[0] });
assert.match(readout.textContent, /開 10 高 11 低 9 收 10\.5/, 'hover selects the corresponding candle');
assert.equal(hits[0].attributes.fill, '#dbeafe80');
svg.onpointerdown({ target: hits[1] });
assert.equal(readout.dataset.start, '200', 'touch selects a candle');
assert.equal(hits[0].attributes.fill, 'transparent', 'the previous candle is no longer highlighted');
svg.onkeydown({ key: 'ArrowLeft', preventDefault() {} });
assert.equal(readout.dataset.start, '100', 'keyboard navigation selects the previous candle');
inspector.bind(svg, readout, bars, { seriesKey: '006208:5', describe });
assert.equal(readout.dataset.start, '100', 'a chart refresh preserves the selected candle');
inspector.bind(svg, readout, bars, { seriesKey: '006208:15', describe });
assert.equal(readout.dataset.start, '200', 'changing timeframe selects the latest candle');
inspector.bind(svg, readout, [], { empty: '等待 K 線' });
assert.equal(readout.textContent, '等待 K 線');
assert.equal(svg.onpointermove, null);

console.log('candle inspector tests passed');
