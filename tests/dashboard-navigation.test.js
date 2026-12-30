'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
let fixedNow = Date.parse('2026-11-18T10:00:00+08:00');
class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fixedNow])); }
    static now() { return fixedNow; }
}
const saved = new Map();
const localStorage = {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, String(value))
};
const requests = [];
let quoteAgeMs = 0;
let rejectIntraday = false;
let rejectRepo = false;
let quoteOverride = null;
let candleOverride = null;
let linkedBridge = null;
let storedBridge = null;
const savedPortfolio = { dca: [{ ticker: '006208', watchCriteria: {
    zoneMode: 'manual', activeZoneSource: 'manual_reassessment',
    manualReassessment: { manualZoneSource: 'MANUAL', manualAppliedAt: '2026-11-18T08:00:00.000Z',
        activeManualZone: { low: 203, high: 209 } }
} }], direct: [], lastUpdated: '2026-11-18T08:30:00.000Z' };
const quoteFor = symbol => ({
    date: '2026-11-18', symbol, name: '測試標的', lastUpdated: fixedNow - quoteAgeMs,
    lastPrice: 101, closePrice: 101, previousClose: 100, openPrice: 100,
    avgPrice: 100.5, isOpen: true, isContinuous: true,
    bids: [{ price: 100.9, size: 500 }], asks: [{ price: 101, size: 450 }],
    total: { tradeVolumeAtAsk: 9000, tradeVolumeAtBid: 7000, tradeVolume: 16000 }
});
const candles = { data: [
    { date: '2026-11-18T09:00:00+08:00', open: 100, high: 101, low: 99.8, close: 100.5, volume: 500, average: 100.2 },
    { date: '2026-11-18T09:05:00+08:00', open: 100.5, high: 101.2, low: 100.2, close: 101, volume: 600, average: 100.5 }
] };
async function fetchFixture(url, options) {
    requests.push({ url, key: options?.headers?.['X-API-KEY'] });
    if (url.includes('api.github.com/repos/dksbluesky/ETF_DCA-plan/contents/portfolio-data.json')) {
        if (rejectRepo) throw new Error('GitHub unavailable');
        return { ok: true, status: 200, json: async () => ({ encoding: 'base64',
            content: Buffer.from(JSON.stringify(savedPortfolio), 'utf8').toString('base64') }) };
    }
    if (rejectIntraday && url.includes('/intraday/')) throw new Error('fixture offline');
    const symbol = url.match(/\/([^/?]+)(?:\?|$)/)?.[1] || '006208';
    const payload = url.includes('/intraday/quote/') ? quoteOverride || quoteFor(symbol)
        : url.includes('/intraday/candles/') ? candleOverride || candles : { data: [] };
    return { ok: true, status: 200, json: async () => payload };
}
function page(file, search = '', hash = '') {
    const elements = new Map();
    const intervals = [];
    const windowEvents = {};
    const documentEvents = {};
    let reloads = 0;
    function element(id) {
        if (!elements.has(id)) elements.set(id, {
            value: '', textContent: '', innerHTML: '', className: '', href: '', hidden: false,
            disabled: false, checked: false, dataset: {}, style: {}, clientWidth: 660,
            parentElement: { dataset: {} }, options: [], listeners: {},
            classList: { add() {}, remove() {}, toggle() {} },
            addEventListener(type, callback) { this.listeners[type] = callback; },
            setAttribute(name, value) { this[name] = value; },
            appendChild(child) { this.options.push(child); },
            remove(index) { this.options.splice(index, 1); },
            focus() {}
        });
        return elements.get(id);
    }
    const timeframeButtons = [0, 60, 15, 5].map(period => {
        const button = element(`tf-${period}`);
        button.dataset.tf = String(period);
        return button;
    });
    element('opening-replay').value = 'current';
    element('opening-replay').options.push({ value: 'current' });
    element('settings-panel').hidden = true;
    const context = {
        Date: FixedDate, Intl, Number, Math, console, URLSearchParams, AbortController, atob, TextDecoder,
        setTimeout, clearTimeout, setInterval: callback => { intervals.push(callback); return intervals.length; }, clearInterval() {},
        localStorage, location: { search, hash, reload() { reloads++; } }, fetch: fetchFixture,
        document: { getElementById: element, createElement: () => ({ value: '', textContent: '' }),
            querySelectorAll: selector => selector === '[data-tf]' ? timeframeButtons : [], hidden: false,
            addEventListener(type, callback) { documentEvents[type] = callback; } },
        addEventListener(type, callback) { windowEvents[type] = callback; }, TarObiBridge: {
            STORAGE_KEY: 'etfDca.executionBridge.v1',
            DISMISSED_KEY: 'tarObi.executionBridge.dismissedBridgeId.v1',
            populateLinkedTicker() {}, handleSymbolInput() {}, getLinkedBridge() { return linkedBridge; },
            getAvailableReplacement() {
                return storedBridge && storedBridge.bridgeId !== linkedBridge?.bridgeId
                    && localStorage.getItem(this.DISMISSED_KEY) !== storedBridge.bridgeId ? storedBridge : null;
            },
            shouldReloadBridge(ticker) {
                return this.getAvailableReplacement()?.ticker === ticker
                    || (linkedBridge?.ticker === ticker
                        && storedBridge?.bridgeId === linkedBridge.bridgeId
                        && localStorage.getItem(this.DISMISSED_KEY) === linkedBridge.bridgeId);
            },
            readBridge() { return storedBridge; },
            disconnectBridge() {
                localStorage.setItem(this.DISMISSED_KEY, linkedBridge.bridgeId);
                linkedBridge = null;
            }
        }
    };
    context.window = context;
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(root, 'shared-market.js'), 'utf8'), context);
    vm.runInContext(fs.readFileSync(path.join(root, 'candle-inspector.js'), 'utf8'), context);
    vm.runInContext(fs.readFileSync(path.join(root, 'mtf-reference.js'), 'utf8'), context);
    vm.runInContext(fs.readFileSync(path.join(root, 'repo-zone-link.js'), 'utf8'), context);
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const scripts = [...html.matchAll(/<script>\s*([\s\S]*?)<\/script>/g)].map(match => match[1]);
    vm.runInContext(scripts.at(-1).replace(/\}\)\(\);\s*$/, 'window.dashboardTest = { aggregate, chartDisplayBars, drawChart, renderOpening, chartReadout, chartEndLabel }; })();'), context);
    return { html, context, element, intervals, windowEvents, documentEvents,
        get reloads() { return reloads; }, aggregate: context.dashboardTest?.aggregate, chartDisplayBars: context.dashboardTest?.chartDisplayBars,
        drawChart: context.dashboardTest?.drawChart,
        renderOpening: context.dashboardTest?.renderOpening, chartReadout: context.dashboardTest?.chartReadout, chartEndLabel: context.dashboardTest?.chartEndLabel };
}
function emit(target, type) {
    assert.ok(target.listeners[type], `missing ${type} listener`);
    return target.listeners[type]({ target, currentTarget: target, preventDefault() {} });
}
async function until(predicate) {
    for (let i = 0; i < 50; i++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 1));
    }
    assert.fail('page did not finish the mocked refresh');
}

(async () => {
    const dashboard = page('index.html', '?symbol=006208', '#settings');
    const day = '2026-11-18';
    const bars = Array.from({ length: 8 }, (_, index) => ({
        start: Date.parse(`${day}T09:00:00+08:00`) + index * 300000,
        date: day, minute: 540 + index * 5, open: 100, high: 101,
        low: 99, close: 100, volume: 100, average: 100
    }));
    const asOf = Date.parse(`${day}T09:40:00+08:00`);
    for (const [period, complete] of [[5, 8], [15, 2], [30, 1], [60, 0], [120, 0]]) {
        const groups = dashboard.aggregate(bars, period, day, asOf);
        assert.equal(groups.filter(group => group.complete && !group.sessionShort).length, complete,
            `${period}-minute trend uses only completed candles`);
    }
    const auctionDay = '2026-12-29';
    const sessionStart = Date.parse(auctionDay + 'T09:00:00+08:00');
    const regular = Array.from({ length: 53 }, (_, i) => ({ start: sessionStart + i * 300000,
        date: auctionDay, minute: 540 + i * 5, open: 204.35, high: 204.4, low: 204.2,
        close: 204.35, volume: 100, average: 204.35 }));
    const auction = { start: sessionStart + 270 * 60000, date: auctionDay, minute: 810,
        open: 204.3, high: 204.3, low: 204.3, close: 204.3, volume: 7, average: null };
    const at = minute => sessionStart + minute * 60000;
    const displayed = (period, timestamp, source = regular, auctionBar = auction) => {
        const all = dashboard.aggregate(source.filter(b => b.start + 300000 <= timestamp), period, auctionDay, timestamp);
        return dashboard.chartDisplayBars(all, source.filter(b => b.start + 300000 <= timestamp), auctionBar, period, auctionDay, timestamp);
    };
    assert.equal(displayed(5, at(269)).some(b => b.auction), false, 'auction is not visible before 13:30');
    for (const [period, finalMinute, volume] of [[15, 795, 207], [60, 780, 507]]) {
        const final = displayed(period, at(270)).find(b => b.minute === finalMinute);
        assert.equal(final.close, 204.3, `${period} final partial interval includes native auction close`);
        assert.equal(final.volume, volume);
        assert.equal(final.auctionIncluded, true);
        const missing = displayed(period, at(270), regular, null).find(b => b.minute === finalMinute);
        assert.equal(missing.complete, false, 'missing auction never verifies the final close');
        assert.match(dashboard.chartReadout(missing, period), /最終收盤未驗證/);
        assert.equal(displayed(period, at(270), regular.slice(0,-1)).find(b => b.minute === finalMinute).complete, false,
            'missing regular constituent never fabricates a final candle');
        assert.match(dashboard.chartReadout(displayed(period, at(270), regular.slice(0,-1)).find(b => b.minute === finalMinute), period), /尾盤 5 分 K 不完整/);
    }
    assert.equal(displayed(5, at(270)).at(-1).auction, true, 'native auction is visible at 13:30');
    assert.equal(displayed(5, at(275), [], null).length, 0, 'holiday or missing session has no fabricated bars');
    const fiveDisplay = displayed(5, at(275), [...regular, auction]);
    assert.equal(fiveDisplay.at(-2).minute, 800, '13:20 is last ordinary 5M candle');
    assert.equal(fiveDisplay.at(-1).auction, true);
    assert.match(dashboard.chartReadout(fiveDisplay.at(-1), 5), /13:30 · 收盤集合競價（獨立成交，非 5 分 K）/);
    assert.match(dashboard.chartReadout(fiveDisplay.at(-1), 5), /量 7 張/);
    assert.equal(displayed(5, at(275), regular, { ...auction, date: '2026-12-28' }).some(b => b.auction), false,
        'prior-session auction cannot be shown as today');
    const colorBars = bars.slice(0, 3).map((item, index) => ({ ...item, complete: true,
        open: index === 1 ? 101 : 100, close: index === 0 ? 101 : index === 1 ? 100 : 100 }));
    dashboard.drawChart(colorBars, new Map(), [], null, 100, null, null, 5, null);
    assert.match(dashboard.element('chart').innerHTML, /fill="#cb4f4f"/, 'a rising candle is red');
    assert.match(dashboard.element('chart').innerHTML, /fill="#149965"/, 'a falling candle is green');
    assert.match(dashboard.element('chart').innerHTML, /fill="#94a3b8"/, 'an unchanged candle is gray');
    dashboard.renderOpening({ date: day, openPrice: 101 }, bars.slice(0, 6).map((item, index) =>
        ({ ...item, close: index === 0 ? 100.5 : index === 5 ? 99.5 : 100 })), 'live');
    assert.equal(dashboard.element('opening-open').textContent, '100.00');
    assert.equal(dashboard.element('opening-rule-2-state').textContent, '跌破警示');
    assert.match(dashboard.element('opening-next').textContent, /最新完成 K 收於開盤價下方/);
    const firstDippedOpening = [
        { ...bars[0], open: 100, low: 99.9, close: 100.5 },
        { ...bars[1], open: 100.5, low: 100, close: 100.2 }
    ];
    dashboard.renderOpening({ date: day, openPrice: 100 }, firstDippedOpening, 'live');
    assert.match(dashboard.html, /首根收漲，後續回檔守住開盤價/);
    assert.equal(dashboard.element('opening-rule-1-state').textContent, '後續回檔守住，觀察再攻');
    assert.match(dashboard.element('opening-rule-1-evidence').textContent, /首根低點 99\.90 曾低於開盤價 100\.00/);
    const overlappingOpening = [
        [224.00, 224.85, 223.60, 223.80],
        [223.80, 224.10, 222.40, 222.50],
        [222.50, 223.10, 222.30, 222.80],
        [222.80, 223.20, 222.70, 223.00],
        [223.00, 223.40, 222.90, 223.20],
        [223.20, 223.60, 223.10, 223.35]
    ].map(([open, high, low, close], index) => ({
        start: Date.parse(`${day}T09:00:00+08:00`) + index * 300000,
        date: day, minute: 540 + index * 5, open, high, low, close,
        volume: 500, average: close
    }));
    dashboard.renderOpening({ date: day, openPrice: 224 }, overlappingOpening, 'live');
    assert.equal(dashboard.element('opening-rule-2-state').textContent, '不適用');
    assert.equal(dashboard.element('opening-rule-3-state').textContent, '反彈受阻');
    assert.match(dashboard.element('opening-read').textContent, /先跌後反彈受阻/);
    assert.match(dashboard.element('opening-next').textContent, /第三條已出現/);
    assert.equal(dashboard.element('opening-rule-2-state').parentElement.dataset.tone, 'neutral');
    assert.equal(dashboard.element('opening-rule-3-state').parentElement.dataset.tone, 'alert');
    const regainedOpening = [
        [203.70, 204.00, 203.50, 203.60],
        [203.60, 203.65, 202.90, 203.55],
        [203.55, 203.65, 203.30, 203.45],
        [203.45, 203.60, 203.20, 203.50],
        [203.50, 203.68, 203.40, 203.60],
        [203.60, 205.65, 203.60, 204.80]
    ].map(([open, high, low, close], index) => ({
        start: Date.parse(`${day}T09:00:00+08:00`) + index * 300000,
        date: day, minute: 540 + index * 5, open, high, low, close,
        volume: 100, average: close
    }));
    dashboard.renderOpening({ date: day, openPrice: 203.70 }, regainedOpening, 'live');
    assert.equal(dashboard.element('opening-rule-2-state').textContent, '不適用');
    assert.equal(dashboard.element('opening-rule-3-state').textContent, '反彈已站回開盤價');
    assert.match(dashboard.element('opening-rule-3-evidence').textContent, /09:30 完成 K 收 204\.80，高於開盤價 203\.70.*未發生「反彈過不了開盤價」/);
    assert.equal(dashboard.element('opening-read').textContent, '先跌後反彈站回開盤價');
    assert.match(dashboard.element('opening-next').textContent, /09:30 完成 K 收 204\.80.*開盤價 203\.70.*不屬於反彈受阻/);
    const volumeHistory = ['2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16', '2026-11-17']
        .flatMap(date => Array.from({ length: 6 }, (_, index) => ({ date, minute: 540 + index * 5, volume: 200 })));
    const openingSummary = dashboard.element('opening-read').textContent;
    dashboard.renderOpening({ date: day, openPrice: 203.70 }, regainedOpening, 'live', volumeHistory);
    assert.match(dashboard.element('opening-volume-context').textContent, /09:00–09:30.*600 張.*1,200 張，0\.50 倍/);
    assert.equal(dashboard.element('opening-read').textContent, openingSummary,
        'below-average volume does not replace the opening price assessment');
    dashboard.element('opening-replay').value = '2';
    dashboard.renderOpening({ date: day, openPrice: 203.70 }, regainedOpening, 'live', volumeHistory);
    assert.match(dashboard.element('opening-volume-context').textContent, /09:00–09:10.*200 張.*400 張，0\.50 倍/,
        'replay compares the same elapsed opening minutes');
    dashboard.element('opening-replay').value = 'current';
    dashboard.renderOpening({ date: day, openPrice: 203.70 }, regainedOpening, 'live', volumeHistory.slice(0, -1));
    assert.match(dashboard.element('opening-volume-context').textContent, /無法比較/,
        'a missing historical opening candle cannot be silently skipped');
    assert.equal(dashboard.element('opening-rule-3-state').textContent, '反彈已站回開盤價');
    assert.equal(dashboard.element('symbol').value, '006208');
    assert.match(dashboard.html, /id="settings-api-key"/);
    assert.match(dashboard.html, /id="zone-sync"[^>]*>[^<]*同步 Active Zone<\/button><button id="settings-toggle"/);
    await emit(dashboard.element('zone-sync'), 'click');
    assert.match(dashboard.element('zone-link-status').textContent, /GitHub 區間已連結.*203\.00–209\.00/);
    assert.equal(JSON.parse(saved.get('tarObi.repoActiveZoneLink.v1')).ticker, '006208');
    assert.equal(JSON.parse(saved.get('p_cache')).dca[0].watchCriteria.manualReassessment.activeManualZone.low, 203);
    const repoCalls = () => requests.filter(request => request.url.includes('api.github.com/repos/dksbluesky/ETF_DCA-plan')).length;
    assert.equal(repoCalls(), 1);
    linkedBridge = { bridgeId: 'bridge-current', ticker: '006208', activeZone: { low: 203, high: 209 } };
    storedBridge = linkedBridge;
    await emit(dashboard.element('zone-sync'), 'click');
    assert.equal(repoCalls(), 2, 'sync checks GitHub even when a Bridge exists');
    assert.match(dashboard.element('zone-link-status').textContent, /與 GitHub 區間一致/);
    linkedBridge = { bridgeId: 'bridge-old', ticker: '006208', activeZone: { low: 238, high: 243 } };
    storedBridge = linkedBridge;
    rejectRepo = true;
    await emit(dashboard.element('zone-sync'), 'click');
    assert.deepEqual(linkedBridge.activeZone, { low: 238, high: 243 }, 'a failed fetch keeps the old Bridge');
    rejectRepo = false;
    await emit(dashboard.element('zone-sync'), 'click');
    assert.equal(repoCalls(), 4);
    assert.match(dashboard.element('zone-link-status').textContent,
        /GitHub Active Zone 203\.00–209\.00 已啟用.*舊 Bridge 238\.00–243\.00 已停用/);
    assert.equal(saved.get('tarObi.executionBridge.dismissedBridgeId.v1'), 'bridge-old');
    assert.equal(linkedBridge, null, 'the old Bridge is no longer used for entry assessment');
    assert.deepEqual(storedBridge.activeZone, { low: 238, high: 243 }, 'old Bridge storage remains recoverable');
    const reopenedWithMismatch = page('index.html', '?symbol=006208');
    assert.match(reopenedWithMismatch.element('zone-link-status').textContent, /舊 Bridge 238\.00–243\.00 已停用/,
        'a reopened dashboard keeps the GitHub zone authoritative');
    storedBridge = { bridgeId: 'bridge-new', ticker: '006208', activeZone: { low: 203, high: 209 } };
    reopenedWithMismatch.context.document.hidden = true;
    reopenedWithMismatch.windowEvents.storage({ key: 'etfDca.executionBridge.v1' });
    assert.equal(reopenedWithMismatch.reloads, 0, 'a hidden page waits until it is visible');
    reopenedWithMismatch.context.document.hidden = false;
    reopenedWithMismatch.documentEvents.visibilitychange();
    assert.equal(reopenedWithMismatch.reloads, 1);
    reopenedWithMismatch.windowEvents.focus();
    assert.equal(reopenedWithMismatch.reloads, 1, 'one Bridge replacement triggers only one reload');
    linkedBridge = null;
    await emit(dashboard.element('source-form'), 'submit');
    assert.match(dashboard.element('status').textContent, /設定.*Fugle API Key/);
    assert.equal(dashboard.element('settings-panel').hidden, false);
    emit(dashboard.element('settings-toggle'), 'click');
    assert.equal(dashboard.element('settings-panel').hidden, true);
    emit(dashboard.element('settings-toggle'), 'click');
    assert.equal(dashboard.element('settings-panel').hidden, false);
    dashboard.element('settings-api-key').value = 'fixture-key';
    emit(dashboard.element('settings-form'), 'submit');
    await until(() => dashboard.element('price').textContent === '101.00');
    emit(dashboard.element('tf-5'), 'click');
    assert.match(dashboard.element('chart').innerHTML, /現價 101\.00/, 'live chart labels the current price');
    const completedAt = (hour, minute) => ({start:Date.parse(`2026-11-18T${hour}:${minute}:00+08:00`),minute:Number(hour)*60+Number(minute),date:'2026-11-18',open:100,high:102,low:99,close:101,volume:1,complete:true});
    assert.match(dashboard.chartReadout(completedAt('09','00'),60), /^10:00 · 60 分 已收完 K/);
    assert.match(dashboard.chartReadout(completedAt('10','00'),15), /^10:15 · 15 分 已收完 K/);
    assert.match(dashboard.chartReadout(completedAt('10','15'),5), /^10:20 · 5 分 已收完 K/);
    assert.match(dashboard.chartReadout(completedAt('13','00'),60), /^13:30 · 60 分 已收完 K/);
    assert.match(dashboard.chartReadout(completedAt('13','30'),5), /^13:30 · 5 分 已收完 K/);
    const forming = {...completedAt('10','15'),complete:false};
    assert.match(dashboard.chartReadout(forming,5), /10:15–10:20 · 5 分 未完成 K/);
    assert.doesNotMatch(dashboard.chartReadout(forming,5), /　收 /);
    assert.equal(saved.get('fugle_api_key'), 'fixture-key');
    assert.equal(saved.get('fugle_symbol'), '006208');
    assert.ok(requests.some(request => request.url.includes('/intraday/quote/006208') && request.key === 'fixture-key'));
    await until(() => dashboard.element('status').textContent.includes('歷史 K 不可用'));
    const historicalRequests = () => requests.filter(request => request.url.includes('/historical/candles/')).length;
    assert.equal(historicalRequests(), 2);
    dashboard.intervals[0]();
    await until(() => requests.filter(request => request.url.includes('/intraday/quote/006208')).length === 2);
    assert.equal(historicalRequests(), 2, 'live refresh uses the historical retry window');
    await until(() => dashboard.element('refresh').disabled === false);
    assert.equal(dashboard.element('entry-stale').hidden, true);
    dashboard.element('mtf-status').innerHTML = '<span>1H PASS</span>';
    rejectIntraday = true;
    await emit(dashboard.element('source-form'), 'submit');
    rejectIntraday = false;
    assert.equal(dashboard.element('market-session').textContent, 'STALE');
    assert.doesNotMatch(dashboard.element('mtf-status').innerHTML, /PASS/);
    assert.match(dashboard.element('mtf-levels').textContent, /過期/);
    for (const id of ['tar-obi-stale', 'entry-stale', 'structure-stale'])
        assert.equal(dashboard.element(id).hidden, false, `${id} marks retained data as stale`);
    assert.match(dashboard.element('source-time').textContent, /上次資料/);
    assert.match(dashboard.html, /\.time\{text-align:left\}/, 'quote time remains visible on mobile');
    const marketStructureHtml = fs.readFileSync(path.join(root, 'daytrade-30m-playbook.html'), 'utf8');
    assert.match(marketStructureHtml, /href="\.\/index\.html" class="[^"]*whitespace-nowrap[^"]*">← Back to Dashboard/);
    dashboard.element('symbol').value = '0050';
    emit(dashboard.element('symbol'), 'input');
    assert.match(dashboard.element('calculator-link').href, /calculator\.html\?symbol=0050/);
    assert.match(dashboard.element('entry-link').href, /entry-assessment\.html\?symbol=0050/);
    assert.match(dashboard.element('structure-link').href, /daytrade-30m-playbook\.html\?symbol=0050/);
    assert.doesNotMatch(dashboard.element('structure-link').href, /fixture-key/);
    emit(dashboard.element('calculator-link'), 'click');
    assert.equal(saved.get('fugle_symbol'), '0050');

    const calculator = page('calculator.html', '?symbol=0050');
    assert.doesNotMatch(calculator.html, /id="api-key-input"/);
    calculator.context.onload();
    assert.equal(calculator.element('symbol-display').textContent, '0050');
    await emit(calculator.element('fetch-btn'), 'click');
    assert.ok(requests.some(request => request.url.includes('/intraday/quote/0050') && request.key === 'fixture-key'));
    assert.match(calculator.element('api-status').textContent, /0050/);
    const reopened = page('index.html');
    assert.equal(reopened.element('symbol').value, '0050');
    assert.equal(reopened.element('settings-api-key').value, '', 'the stored key is not copied into the input');
    await until(() => reopened.element('price').textContent === '101.00');

    quoteAgeMs = 100000;
    saved.set('fugle_interval', '30');
    const thirtySecondDashboard = page('index.html');
    await until(() => thirtySecondDashboard.element('market-session').textContent === 'STALE');
    saved.set('fugle_interval', '60');
    const sixtySecondDashboard = page('index.html');
    await until(() => sixtySecondDashboard.element('market-session').textContent === 'LIVE');

    quoteAgeMs = 0;
    fixedNow = Date.parse('2026-12-03T09:30:05+08:00');
    const openingCandles = [
        [219.25, 219.25, 218.80, 218.90],
        [218.90, 219.00, 218.45, 218.70],
        [218.70, 219.00, 218.60, 218.80],
        [218.80, 219.20, 218.70, 219.10],
        [219.10, 219.20, 219.10, 219.20],
        [219.20, 220.55, 219.20, 220.55]
    ].map(([open, high, low, close], index) => ({
        date: `2026-12-03T09:${String(index * 5).padStart(2, '0')}:00+08:00`,
        open, high, low, close, volume: 450, average: index === 5 ? 220.60 : close
    }));
    candleOverride = { data: openingCandles };
    for (const [current, expected] of [
        [221.60, '現價在 OR30 上方'], [219.50, 'OR30 區間內'],
        [220.55, 'OR30 區間內'], [218.45, 'OR30 區間內'],
        [218.00, '現價在 OR30 下方']
    ]) {
        quoteOverride = { ...quoteFor('006208'), date: '2026-12-03', lastPrice: current, closePrice: current, openPrice: 219.25 };
        const positionPage = page('index.html', '?symbol=006208');
        await until(() => positionPage.element('price').textContent === current.toFixed(2));
        assert.equal(positionPage.element('structure-detail').textContent, 'OR30 218.45–220.55');
        assert.equal(positionPage.element('structure-state').textContent, expected,
            `current quote ${current} and OR30 position must describe the same render`);
        assert.match(positionPage.element('overall-message').textContent, new RegExp(expected));
        if (current === 221.60) {
            assert.equal(positionPage.element('opening-rule-3-state').textContent, '反彈已站回開盤價');
            assert.match(positionPage.element('opening-rule-3-evidence').textContent, /220\.55.*219\.25.*未發生/);
            assert.match(positionPage.element('opening-next').textContent, /220\.55.*219\.25.*不屬於反彈受阻/);
            assert.match(positionPage.element('opening-progress-text').textContent, /6\/6/);
            assert.match(positionPage.element('opening-progress-text').textContent, /截至 09:30/);
            assert.match(positionPage.element('structure-message').textContent, /現價高於 OR30 上緣 220\.55.*尚待完成 K 確認/);
        }
    }
    fixedNow = Date.parse('2026-12-03T09:35:05+08:00');
    candleOverride = { data: [...openingCandles, {
        date: '2026-12-03T09:30:00+08:00', open: 220.55, high: 221.30,
        low: 220.50, close: 221.20, volume: 800, average: 221.00
    }] };
    quoteOverride = { ...quoteFor('006208'), date: '2026-12-03', lastPrice: 219.50, closePrice: 219.50, openPrice: 219.25 };
    const returnedPage = page('index.html', '?symbol=006208');
    await until(() => returnedPage.element('price').textContent === '219.50');
    assert.equal(returnedPage.element('structure-state').textContent, 'OR30 區間內',
        'a completed breakout cannot override a current quote back inside OR30');
    assert.match(returnedPage.element('structure-message').textContent, /先前完成 K 上破.*現價已回到區間內/);
    emit(returnedPage.element('tf-5'), 'click');
    assert.match(returnedPage.element('pattern-title').textContent, /^5 分 · 本根完成 K 收過 OR30 上緣$/);
    assert.equal(returnedPage.element('pattern-pending').textContent, '下一步條件：無法判定（缺少：EMA20）。');
    emit(returnedPage.element('tf-15'), 'click');
    assert.match(returnedPage.element('pattern-title').textContent, /^15 分 · 收盤與高低點較前根抬高$/,
        'Price Action follows the selected completed 15-minute candles');
    emit(returnedPage.element('tf-60'), 'click');
    assert.match(returnedPage.element('pattern-title').textContent, /^60 分 · .*$/,
        'the completed hourly selection is available');
    console.log('dashboard settings, ticker navigation, and calculator shared-key tests passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
