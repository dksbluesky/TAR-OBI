(function (root) {
  'use strict';
  const valid = b => b && Number.isFinite(b.start) && Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close);
  const dailyCache = new Map();
  function priorSessionDate(five, marketDate) {
    const past = (five || []).filter(b => valid(b) && b.date < marketDate && Number.isInteger(b.minute) && b.minute >= 540 && b.minute <= 810);
    const date = past.map(b => b.date).sort().at(-1);
    if (!date) return null;
    const day = past.filter(b => b.date === date), regular = day.filter(b => b.minute < 810).sort((a,b) => a.minute-b.minute);
    if (regular.length !== 53 || regular.some((b,i) => b.minute !== 540+i*5) || day.filter(b => b.minute === 810).length !== 1) return null;
    return date;
  }
  function previousDay(bars, marketDate, fiveHistory, previousClose) {
    const verifiedDate = priorSessionDate(fiveHistory, marketDate);
    if (!verifiedDate) return null;
    const bar = (bars || []).find(b => valid(b) && b.daily === true && b.date === verifiedDate);
    const latestDaily = (bars || []).filter(b => b.daily === true && b.date < marketDate).map(b => b.date).sort().at(-1);
    if (!bar || latestDaily !== verifiedDate) return null;
    if (Number.isFinite(Number(previousClose)) && Number(previousClose) > 0 && Math.abs(bar.close - Number(previousClose)) > 0.01) return null;
    return { date: bar.date, high: bar.high, low: bar.low };
  }
  function invalidateDaily(symbol, marketDate) {
    const cacheKey = symbol + ':' + marketDate, old = dailyCache.get(cacheKey);
    if (old?.status === 'ready') dailyCache.set(cacheKey,{status:'unavailable',bars:[],retryAfter:Date.now()+300000});
  }
  function cachedDaily(symbol, marketDate) {
    const item = dailyCache.get(symbol + ':' + marketDate);
    return item?.status === 'ready' ? item.bars : [];
  }
  async function loadDaily(apiKey, symbol, marketDate, apiBase) {
    const cacheKey = symbol + ':' + marketDate, old = dailyCache.get(cacheKey);
    if (old && (old.status === 'ready' || old.status === 'loading' || Date.now() < old.retryAfter)) return old.promise || old.bars;
    const token = {};
    const entry = { status: 'loading', bars: [], retryAfter: 0, token };
    dailyCache.set(cacheKey, entry);
    const from = new Date(Date.parse(marketDate + 'T12:00:00+08:00') - 100 * 86400000).toISOString().slice(0,10);
    entry.promise = (async () => {
      try {
        const response = await fetch(apiBase + '/historical/candles/' + encodeURIComponent(symbol) + '?timeframe=D&from=' + from + '&to=' + marketDate + '&sort=asc', { headers: { 'X-API-KEY': apiKey }, cache: 'no-store' });
        if (!response.ok) throw Error('daily HTTP ' + response.status);
        const payload = await response.json();
        const bars = (Array.isArray(payload?.data) ? payload.data : []).map(b => {
          const date = String(b.date || '').slice(0,10), start = Date.parse(date + 'T00:00:00+08:00');
          const open = Number(b.open), high = Number(b.high), low = Number(b.low), close = Number(b.close), volume = Number(b.volume);
          return /^\d{4}-\d{2}-\d{2}$/.test(date) && date < marketDate && Number.isFinite(start) && [open,high,low,close,volume].every(Number.isFinite) && high >= Math.max(open,close) && low <= Math.min(open,close) && high >= low && volume >= 0
            ? { date,start,minute:0,open,high,low,close,volume,daily:true,complete:true } : null;
        }).filter(Boolean).sort((a,b) => a.start-b.start);
        if (!bars.length) throw Error('no completed daily candles');
        if (dailyCache.get(cacheKey)?.token === token) dailyCache.set(cacheKey,{status:'ready',bars,retryAfter:0});
        return bars;
      } catch (_) {
        if (dailyCache.get(cacheKey)?.token === token) dailyCache.set(cacheKey,{status:'unavailable',bars:[],retryAfter:Date.now()+300000});
        return [];
      }
    })();
    return entry.promise;
  }
  function endMs(bar, minutes) {
    if (!bar || !Number.isFinite(bar.start)) return NaN;
    return bar.start + Math.max(0, Math.min(minutes, 810 - bar.minute)) * 60000;
  }
  function closeLabel(bar, minutes) {
    const end = endMs(bar, minutes);
    return Number.isFinite(end) ? new Intl.DateTimeFormat('zh-TW', {timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(end)) : '—';
  }
  function completedGroups(bars, minutes, asOf) {
    const groups = new Map();
    for (const b of bars || []) {
      if (!valid(b) || b.minute < 540 || b.minute > 810 || b.minute % 5 || b.start + (b.minute === 810 ? 0 : 300000) > asOf) continue;
      const bucket = Math.floor((Math.min(b.minute, 809) - 540) / minutes);
      const key = b.date + ':' + bucket;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    }
    return [...groups.values()].map(group => {
      group.sort((a, b) => a.start - b.start);
      const first = group[0], end = Math.min(540 + (Math.floor((first.minute - 540) / minutes) + 1) * minutes, 810);
      const final = end === 810;
      const regular = group.filter(b => b.minute !== 810);
      const expected = final ? (805 - first.minute) / 5 : minutes / 5;
      if (group.length !== expected + (final ? 1 : 0) || regular.length !== expected || regular.some((b, i) => b.start !== first.start + i * 300000) || (final && group.at(-1).minute !== 810)) return null;
      if (first.start + (final ? end-first.minute : minutes) * 60000 > asOf) return null;
      return { ...first, high: Math.max(...group.map(b => b.high)), low: Math.min(...group.map(b => b.low)), close: group.at(-1).close, complete: true };
    }).filter(Boolean).sort((a, b) => a.start - b.start);
  }
  function assess(bars, prior, asOf) {
    const hour = completedGroups(bars, 60, asOf), quarter = completedGroups(bars, 15, asOf);
    const five = (bars || []).filter(b => valid(b) && b.minute >= 540 && b.minute < 810 && b.start + 300000 <= asOf).sort((a,b) => a.start-b.start);
    const result = { hour, quarter, five, prior, statuses: {} };
    const date = five.at(-1)?.date || bars?.[0]?.date;
    const start = date ? Date.parse(date + 'T09:00:00+08:00') : NaN;
    const elapsed = Number.isFinite(start) ? Math.min(4, Math.floor((asOf - start) / 3600000)) : 0;
    const expectedHour = asOf >= start + 270 * 60000 ? start + 240 * 60000 : elapsed > 0 ? start + (elapsed - 1) * 3600000 : NaN;
    const freshHour = hour.find(b => b.start === expectedHour), observedHour = hour.at(-1);
    const quarterIndex = Number.isFinite(start) ? Math.floor((asOf - start) / 900000) - 1 : -1;
    const expectedQuarter = quarterIndex >= 0 ? start + Math.min(17, quarterIndex) * 900000 : NaN;
    const freshQuarter = quarter.find(b => b.start === expectedQuarter), observedQuarter = quarter.at(-1);
    const expectedFive = Number.isFinite(start) ? start + (Math.floor((asOf-start)/300000)-1)*300000 : NaN;
    const freshFive = five.find(b => b.start === expectedFive), observedFive = five.at(-1);
    const previousFive = observedFive && five.find(b => b.date === observedFive.date && b.start === observedFive.start - 300000);
    const noData = bar => !bar ? {state:'EMPTY',reason:'今日尚無完整 K'} : {state:'DATA',reason:`${closeLabel(bar,bar===observedHour?60:bar===observedQuarter?15:5)} 已收完；前日參考資料不足，無法判定位置`};
    if (!prior) {
      result.statuses['1H'] = noData(observedHour); result.statuses['15M'] = noData(observedQuarter); result.statuses['5M'] = noData(observedFive);
      return result;
    }
    const location = close => close > prior.high ? '上破' : close < prior.low ? '下破' : '區間內';
    const hourLocation = observedHour && location(observedHour.close);
    const hourFresh = observedHour && freshHour === observedHour;
    result.statuses['1H'] = !observedHour ? noData(null) : {
      state:hourFresh ? hourLocation === '區間內' ? 'INVALID' : 'PASS' : 'STALE',
      reason:`${closeLabel(observedHour,60)} 已收完 · 收 ${observedHour.close}，相對前日高 ${prior.high} / 低 ${prior.low} 為${hourLocation}。${hourFresh ? '' : '較新時段 K 缺失；此為歷史觀察。'}`
    };
    const direction = hourFresh && hourLocation !== '區間內' ? (hourLocation === '上破' ? 'up' : 'down') : null;
    const quarterLocation = observedQuarter && location(observedQuarter.close);
    const quarterFresh = observedQuarter && freshQuarter === observedQuarter;
    const eligibleQuarter = direction && freshQuarter && freshQuarter.start >= freshHour.start + 3600000 && (direction === 'up' ? freshQuarter.close > prior.high : freshQuarter.close < prior.low);
    const priorQuarter = observedQuarter && quarter.find(b => b.start === observedQuarter.start - 900000 && b.date === observedQuarter.date);
    const baseline = direction && freshHour ? freshHour.close : priorQuarter?.close;
    const pullback = Number.isFinite(baseline) && observedQuarter && (quarterLocation === '上破' ? observedQuarter.close < baseline : quarterLocation === '下破' ? observedQuarter.close > baseline : false);
    result.statuses['15M'] = !observedQuarter ? noData(null) : {
      state:quarterFresh ? quarterLocation === '區間內' ? 'INVALID' : 'PASS' : 'STALE',
      reason:`${closeLabel(observedQuarter,15)} 已收完 · 收 ${observedQuarter.close}，相對前日高 ${prior.high} / 低 ${prior.low} 為${quarterLocation}${quarterLocation === '區間內' ? '，未站穩' : pullback ? '，回檔守住' : '，站穩'}；高 ${observedQuarter.high} / 低 ${observedQuarter.low}。${eligibleQuarter ? '' : '上層未成立，不構成進場訊號。'}${quarterFresh ? '' : '較新時段 K 缺失；此為歷史觀察。'}`
    };
    const fiveQuarter = eligibleQuarter && quarter.filter(b => b.start >= freshHour.start + 3600000 && b.start + 900000 <= asOf - 300000).at(-1);
    const fiveGate = fiveQuarter && (direction === 'up' ? fiveQuarter.close > prior.high : fiveQuarter.close < prior.low);
    const fiveLocation = previousFive && (observedFive.close > previousFive.high ? '上破' : observedFive.close < previousFive.low ? '下破' : '未突破');
    const fiveFresh = observedFive && freshFive === observedFive;
    result.statuses['5M'] = !observedFive ? noData(null) : !previousFive ? {state:'DATA',reason:`${closeLabel(observedFive,5)} 已收完 · 收 ${observedFive.close}；缺少同日相鄰完整 5M 比較 K`} : {
      state:fiveFresh ? fiveLocation === '未突破' ? 'INVALID' : 'PASS' : 'STALE',
      reason:`${closeLabel(observedFive,5)} 已收完 · 收 ${observedFive.close}，相對前根完整 5M 高 ${previousFive.high} / 低 ${previousFive.low}（含影線）為${fiveLocation}。${fiveGate && observedFive.start >= fiveQuarter.start + 900000 && observedFive.start < fiveQuarter.start + 1800000 ? '' : '上層未成立，不構成進場訊號。'}${fiveFresh ? '' : '較新時段 K 缺失；此為歷史觀察。'}僅為結構判讀，無自動交易`
    };
    result.referenceHour = direction ? freshHour : null;
    result.referenceQuarter = eligibleQuarter ? freshQuarter : null;
    result.referenceFiveQuarter = fiveGate ? fiveQuarter : null;
    result.referenceFive = fiveGate && fiveFresh && previousFive && observedFive.start >= fiveQuarter.start + 900000 && observedFive.start < fiveQuarter.start + 1800000 ? previousFive : null;
    return result;
  }
  root.TarObiMtf = { previousDay, priorSessionDate, cachedDaily, invalidateDaily, loadDaily, endMs, closeLabel, completedGroups, assess };
  if (typeof module !== 'undefined') module.exports = root.TarObiMtf;
})(typeof window === 'undefined' ? globalThis : window);
