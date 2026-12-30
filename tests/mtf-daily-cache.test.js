'use strict';
const assert=require('node:assert/strict');
const mtf=require('../mtf-reference');
const pending={};
global.fetch=url=>new Promise(resolve=>{pending[url.includes('/AAA?')?'AAA':'BBB']=resolve});
const a=mtf.loadDaily('fixture','AAA','2026-12-30','https://fixture/stock');
const b=mtf.loadDaily('fixture','BBB','2026-12-30','https://fixture/stock');
assert.equal(mtf.cachedDaily('AAA','2026-12-30').length,0);
pending.BBB({ok:true,json:async()=>({data:[{date:'2026-12-29',open:203,high:205.5,low:201.5,close:204,volume:500}]})});
pending.AAA({ok:true,json:async()=>({data:[{date:'2026-12-29',open:100,high:105,low:95,close:101,volume:500}]})});
const priorFive=Array.from({length:53},(_,i)=>({date:'2026-12-29',start:Date.parse('2026-12-29T09:00:00+08:00')+i*300000,minute:540+i*5,high:205,low:201,close:204}));
priorFive.push({date:'2026-12-29',start:Date.parse('2026-12-29T13:30:00+08:00'),minute:810,high:205,low:201,close:204});
Promise.all([a,b]).then(()=>{
 assert.equal(mtf.previousDay(mtf.cachedDaily('BBB','2026-12-30'),'2026-12-30',priorFive).high,205.5);
 assert.equal(mtf.previousDay(mtf.cachedDaily('AAA','2026-12-30'),'2026-12-30',priorFive).high,105);
 assert.equal(mtf.previousDay(mtf.cachedDaily('BBB','2026-12-30'),'2027-01-08',[]),null);
 assert.equal(mtf.previousDay([{...mtf.cachedDaily('BBB','2026-12-30')[0],date:'2026-12-28'}],'2026-12-30',priorFive),null);
 console.log('daily cache ticker and prior day checks passed');
}).catch(e=>{console.error(e);process.exitCode=1});
