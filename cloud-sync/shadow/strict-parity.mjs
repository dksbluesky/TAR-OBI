import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const s=vm.createContext({Intl,Date,localStorage:{getItem:k=>k.includes('continuousValiditySeconds')?'90':null}});
s.window=s;
for(const f of ['shared-market.js','bridge-monitor.js'])vm.runInContext(readFileSync(new URL('../../'+f,import.meta.url),'utf8'),s);
vm.runInContext(`
const faId='006208',faEq=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-8;
const taipeiDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'});
const taipeiTime=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const faMarket=t=>{const d=new Date(t),h=taipeiTime.format(d);return h>='09:00'&&h<'13:30'};
`+readFileSync(new URL('./shadow.mjs',import.meta.url),'utf8')+';globalThis.tick=shadowTick;globalThis.read=shadowRead;',s);
const M=s.MarketData,N=s.TarObiBridgeMonitor,t0=Date.parse('2026-12-23T03:40:00Z');
const z={low:32.45,high:32.6,appliedAt:'2026-12-15T00:00:00Z'};
const bridge={version:'1.0',symbol:'006208',ticker:'006208',bridgeId:'synthetic',sourceApplication:'ETF_DCA-plan',activeZone:{low:z.low,high:z.high},zoneMode:'manual',entryMode:'confirmed',invalidationLevel:32.10,lifecycle:{status:'ACTIVE',expiresAt:'2026-12-22T05:30:00Z'},extensions:{marketContextV1:{manualOverride:true,invalidationLevel:32.1}},notificationState:{continuousValidity:{durationSeconds:90}}};
const quote=(t,px=32.55)=>({symbol:'006208',date:'2026-12-23',lastUpdated:t,lastPrice:px,openPrice:32.55,previousClose:32.55,avgPrice:32.55,bids:[{price:32.50,size:100}],asks:[{price:32.55,size:40}],total:{tradeVolumeAtAsk:700,tradeVolumeAtBid:300}});
const candles={symbol:'006208',data:Array.from({length:30},(_,i)=>({date:new Date(Date.parse('2026-12-23T01:00:00Z')+i*300000+8*3600000).toISOString().replace('Z','+08:00'),open:32.55,high:32.6,low:32.45,close:32.55,volume:100}))};
const tick=(sec,old,b=bridge,zone=z,q=quote(t0+sec*1000),c=candles)=>s.tick(b,q,c,zone,old,t0+sec*1000,t0+sec*1000,M,N);
const copy=x=>JSON.parse(JSON.stringify(x));
function localPath(b){
 let now=t0, backing=new Map();
 class Clock extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
 const c=vm.createContext({Intl,Date:Clock,localStorage:{
 getItem:k=>k.includes('continuousValiditySeconds')?'90':backing.get(k)||null,
 setItem:(k,v)=>backing.set(k,v)}});
 c.window=c;
 for(const f of ['shared-market.js','bridge-monitor.js'])vm.runInContext(readFileSync(new URL('../../'+f,import.meta.url),'utf8'),c);
 const n=c.TarObiBridgeMonitor,m=c.MarketData;
 const get=()=>JSON.parse(backing.get(n.STORAGE_KEY));
 backing.set(n.STORAGE_KEY,JSON.stringify(b));
 n.mount({bridgeApi:{validateBridge:()=>true,getLinkedBridge:get,refreshLinkedBridge:()=>{}}});
 return {get, actionAt(sec){now=t0+sec*1000;const b=get(); return n.finalActionContext(b,'ENTRY CONDITIONS MET',32.55,'live').action;}, capture(sec,q=quote(t0+sec*1000),forcedState,zone=z,complete=true){
  now=t0+sec*1000;
  const current=get();
  const when=m.timestampToMs(q.lastUpdated),cs={...candles,data:candles.data.filter(k=>Date.parse(k.date)+300000<=when)};
  const sum=a=>a.reduce((s,x)=>s+x.size,0),f=m.calculateTarObi(q.total.tradeVolumeAtAsk,q.total.tradeVolumeAtBid,sum(q.bids),sum(q.asks));
  let a=m.calculateEntryAssessment({current:q.lastPrice,bid:q.bids[0].price,ask:q.asks[0].price,vwap:m.getVwap(q),tick:m.inferTickSize(q),timestamp:when,session:'live',tar:m.getTarContext(f.detTarKey),obi:m.getObiContext(f.obiKey),openingContext:{previousClose:q.previousClose,openPrice:q.openPrice,marketDate:q.date,candles:cs},entryBasis:'combined',invalidationBasis:'match',volumeQuality:m.calculateVolumeQuality(cs,when,'live').quality,executionContext:{entryMode:current.entryMode,activeZone:current.activeZone,invalidationLevel:current.invalidationLevel}});
  if(forcedState)a={...a,state:forcedState};
  const stamp=new Date(when).toISOString();
  const res=n.captureCompletedAssessment({complete,ticker:'006208',evaluatedAt:stamp,currentPrice:q.lastPrice,assessment:a,marketSession:'live',verifiedZone:zone,confirmationSettings:{entryBasis:'combined',invalidationBasis:'match'}},new Date(now));
  const latest=get(),v=latest.notificationState?.continuousValidity;
  return {action:res.written?n.finalActionContext(latest,a.state,q.lastPrice,'live').action:null,seconds:v?.elapsedSeconds??null,state:res.written?a.state:res.reason,validity:v?.status,expiry:latest.lifecycle.expiresAt};
 }};
}
function compare(name,steps,br=bridge){
 const l=localPath(copy(br));let old=null;let out=[];
 for(let st of steps){let sec=st.sec,q=quote(t0+(st.quoteSec??sec)*1000,st.px??32.55),zone=st.zone??z;
  const local=l.capture(sec,q,undefined,zone),shadow=tick(sec,old,br,zone,q);
  old=shadow.next;
  out.push({sec,local,shadow:{action:shadow.result.finalAction,seconds:shadow.result.confirmationSeconds??null,state:shadow.result.assessmentState??shadow.result.reason,validity:shadow.result.confirmationStatus,expiry:shadow.result.sessionExpiresAt}});
 }
 for(const {local,shadow} of out) {
  assert.equal(local.action==='BUY_NOW',shadow.action==='BUY_NOW',name+' BUY NOW parity');
  if(local.action && shadow.action) assert.equal(local.action,shadow.action,name+' final action parity');
  if(shadow.seconds!==null && shadow.seconds!==undefined) assert.equal(local.seconds,shadow.seconds,name+' counter parity');
 }
 if(name==='normal')assert.equal(out.at(-1).local.action,'BUY_NOW');
 else assert.ok(out.every(x=>x.local.action!=='BUY_NOW'),name+' never BUY NOW');
 console.log('PASS '+name);
}
compare('normal',[{sec:0},{sec:30},{sec:60},{sec:90}]);
compare('missing slots',[{sec:0},{sec:90}]);
compare('duplicate',[{sec:0},{sec:30},{sec:60,quoteSec:30},{sec:90}]);
compare('outside zone and regain',[{sec:0},{sec:30},{sec:60,px:33},{sec:90},{sec:120}]);
compare('below invalidation',[{sec:0},{sec:30,px:32}]);
compare('repo zone mismatch',[{sec:0,zone:{...z,high:33}},{sec:30,zone:{...z,high:33}},{sec:60,zone:{...z,high:33}},{sec:90,zone:{...z,high:33}}]);
for(const status of ['PAUSED','COMPLETED'])compare(status,[{sec:0},{sec:90}],{...bridge,lifecycle:{...bridge.lifecycle,status}});

const strict=localPath(copy(bridge));
for(const sec of [0,30,60,90])strict.capture(sec);
assert.equal(strict.actionAt(90),'BUY_NOW');
assert.equal(strict.actionAt(136),'WAIT','proof expires when no fresh sample');
const interruption=localPath(copy(bridge));
for(const sec of [0,30])interruption.capture(sec);
interruption.capture(60,quote(t0+60000),undefined,z,false);
assert.equal(interruption.capture(90).seconds,0,'failed refresh resets');
const fast=localPath(copy(bridge));
for(const sec of [0,10,20,30,40,50,60,70,80])assert.notEqual(fast.capture(sec).action,'BUY_NOW');
assert.equal(fast.capture(90).action,'BUY_NOW','extra observations cannot shorten confirmation');
const oldBridge=copy(bridge);oldBridge.notificationState.continuousValidity={status:'LIVE',durationSeconds:90};
const migrated=localPath(oldBridge);assert.equal(migrated.actionAt(0),'WAIT','old unproven LIVE never reused');
console.log('PASS stale proof, failed refresh, fast polling and old state migration');
