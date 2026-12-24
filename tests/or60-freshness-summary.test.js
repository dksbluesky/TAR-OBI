'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ctx = { console, Date, Intl, Number, Math };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'shared-market.js'), 'utf8'), ctx);
// 12/24 OR60: open 199.00, low 198.70, 10:00 close 200.10; dipped below open then recovered
const closes = [199.45,199.20,198.85,198.90,199.10,199.30,199.60,199.80,199.90,200.00,200.05,200.10];
const bars = closes.map((close,i)=>({ open: i?closes[i-1]:199.00, high: Math.max(close,199.5), low: i===2?198.70:Math.min(close,199.1), close, volume: 200+i*10, average: 199.2 }));
const r = ctx.MarketData.analyzeOpeningRules(bars, 199.00, 12);
assert.equal(r.summary, '曾跌破開盤價，已收復');
assert.ok(r.states.some(s=>s.includes('已站回')), r.states.join(','));
// freshness guards present on both pages + version bump
for (const f of ['index.html','daytrade-30m-playbook.html']) {
  const html = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.ok(html.includes('shared-market.js?v=or60-freshness-20261224'), f+' version');
  assert.ok(html.includes('refreshFailed = true'), f+' failed flag set');
  assert.ok(html.includes('refreshFailed = false'), f+' cleared only on success');
}
const play = fs.readFileSync(path.join(__dirname, '..', 'daytrade-30m-playbook.html'), 'utf8');
assert.ok(play.includes('render(lastRenderArgs[0], lastRenderArgs[1], new Date()'), 'toggle recomputes freshness with current time');
assert.ok(play.includes("refreshFailed || quoteTime >"), 'failed refresh forces stale');
const idx = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
assert.ok(idx.includes("refreshFailed ? 'stale'"), 'dashboard failed refresh forces stale');
console.log('or60-freshness-summary ok');
