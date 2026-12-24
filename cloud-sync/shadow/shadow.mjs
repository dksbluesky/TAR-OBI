// Read-only shadow of the linked TAR-OBI monitor, not an order or trade signal source.
// No changes to source Bridge, legacy monitor row, credentials or authorization.
const shadowId='006208-shadow-v2';
const shadowMode='SHADOW_SAME_RULES_30S_90S';
const shadowSettings=Object.freeze({interval:30,continuity:90,entryBasis:'combined',invalidationBasis:'match'});
const shadowUnavailable=(reason,asOf=null)=>({symbol:faId,mode:shadowMode,status:'UNAVAILABLE',finalAction:null,reason,asOf});
const shadowFingerprint=(b,z)=>JSON.stringify([b.bridgeId,b.activeZone,b.zoneMode,b.entryMode,b.invalidationLevel,b.starterEligible,b.starterExecuted,b.starterRisk,b.extensions?.marketContextV1,z.appliedAt,shadowSettings]);
const shadowZoneMatches=(b,z)=>!!z&&faEq(z.low,b?.activeZone?.low)&&faEq(z.high,b?.activeZone?.high);
function shadowBridge(b,z,now,N){
 if(!b||b.lifecycle?.status!=='ACTIVE'||!shadowZoneMatches(b,z))return null;
 if(!Number.isFinite(Date.parse(b.lifecycle.expiresAt)))return null;
 const duration=b.notificationState?.continuousValidity?.durationSeconds;
 if(duration!=null&&duration!==90)return null;
 return Date.parse(b.lifecycle.expiresAt)>now?b:N.rollActiveLifecycleForward(b,new Date(now));
}
function shadowTick(raw,q,c,z,old,slot,now,M,N){
 const fail=(reason,asOf=null)=>({result:shadowUnavailable(reason,asOf),next:null});
 if(!faMarket(now)||!faMarket(slot))return fail('MARKET_NOT_LIVE');
 const b=shadowBridge(raw,z,now,N);
 if(!b)return fail('BRIDGE_INACTIVE_OR_ZONE_OR_SETTINGS_CHANGED');
 const tm=M.timestampToMs(q?.lastUpdated||q?.lastTrade?.time||q?.closeTime);
 if(q?.symbol!==faId||c?.symbol!==faId||!Array.isArray(c.data)||q.date!==taipeiDate.format(new Date(now))
  ||!Number.isFinite(tm)||tm>now||now-tm>45000||M.getMarketSession(q,30000,new Date(now))!=='live')
  return fail('FRESH_MARKET_DATA_REQUIRED');
 const asOf=new Date(tm).toISOString(),f=shadowFingerprint(b,z);
 const validPrevious=old?.fingerprint===f&&old?.tradingDate===q.date;
 const delta=tm-(old?.quoteMs??0);
 if(validPrevious&&delta<=0)return fail(delta===0?'WAITING_FOR_DISTINCT_QUOTE':'OUT_OF_ORDER_QUOTE',asOf);
 const series={...c,data:c.data.filter(k=>typeof k.date==='string'&&k.date.startsWith(q.date)&&Date.parse(k.date)+300000<=tm)};
 const sum=xs=>(xs||[]).reduce((n,x)=>n+(Number(x.size)||0),0),tt=q.total||{};
 const flow=M.calculateTarObi(Number(tt.tradeVolumeAtAsk)||0,Number(tt.tradeVolumeAtBid)||0,sum(q.bids),sum(q.asks));
 if(!flow)return fail('MARKET_FLOW_MISSING',asOf);
 const px=q.lastPrice??q.closePrice;
 if(!Number.isFinite(px)||px<=0)return fail('PRICE_UNAVAILABLE',asOf);
 const tar=M.getTarContext(flow.detTarKey),obi=M.getObiContext(flow.obiKey),vwap=M.getVwap(q),vq=M.calculateVolumeQuality(series,tm,'live');
 const a=M.calculateEntryAssessment({current:px,bid:q.bids?.[0]?.price,ask:q.asks?.[0]?.price,vwap,tick:M.inferTickSize(q),timestamp:tm,session:'live',tar,obi,openingContext:{previousClose:q.previousClose,openPrice:q.openPrice,openTime:q.openTime,marketDate:q.date,candles:series},entryBasis:shadowSettings.entryBasis,invalidationBasis:shadowSettings.invalidationBasis,volumeQuality:vq.quality,executionContext:{entryMode:b.entryMode||'pending',starterEligible:b.starterEligible===true,starterExecuted:b.starterExecuted===true,starterRisk:b.starterRisk||null,activeZone:b.activeZone,invalidationLevel:b.invalidationLevel??null}});
 const norm=N.normalizeCompletedAssessment({complete:true,ticker:faId,evaluatedAt:asOf,currentPrice:px,assessment:a,marketSession:'live'});
 const zoneOK=N.linkedZoneGateEligible(b,norm),outside=N.priceOutsideBridgedZone(b,norm);
 const eligible=zoneOK&&!outside&&norm.assessmentState===N.ENTRY_STATE;
 // Require consecutive successful 30s slots AND distinct advancing exchange timestamps.
 const previous=validPrevious&&slot-old.slot===30000&&delta>0&&delta<=45000&&now-old.observedAt<=45000&&now>old.observedAt?old:null;
 const validity=outside?{status:'EXPIRED',startedAt:null,durationSeconds:90,elapsedSeconds:0,liveAt:null,reason:'price outside bridged Zone'}:N.strictValidity(previous?.validity,eligible,asOf,{slot,observedAt:now,fingerprint:N.strictFingerprint(b,z,shadowSettings)});
 if(validity.proof)validity.proof={...validity.proof,zoneAppliedAt:z.appliedAt,entryBasis:shadowSettings.entryBasis,invalidationBasis:shadowSettings.invalidationBasis};
 const wallStarted=validity.proof?.startSlot??null;
 const count=N.advanceEntryConfirmation(previous?.count,eligible?norm.assessmentState:'WAIT_FOR_CONFIRMATION',asOf);
 const final=N.finalActionContext({...b,notificationState:{continuousValidity:validity}},a.state,px,'live',now);
 const result={symbol:faId,mode:shadowMode,status:'READY',asOf,checkedAt:new Date(now).toISOString(),tradingDate:q.date,
  finalAction:final.action,reason:final.reason||a.blockingReason||a.factors?.[0]||null,assessmentState:a.state,confidence:a.confidence,
  signalMode:N.signalModeLabel(a.state),price:px,preferredEntryLow:a.lower,preferredEntryHigh:a.upper,maximumEntry:a.maximum,
  zoneInvalidation:final.zoneInvalidation,zoneGateEligible:zoneOK,confirmationStatus:validity.status,
  confirmationSeconds:validity.elapsedSeconds,intervalSeconds:30,requiredSeconds:90,lastCompleted5m:series.data.reduce((m,k)=>Math.max(m,Date.parse(k.date)+300000),0)||null,
  activeZone:{low:z.low,high:z.high},zoneAppliedAt:z.appliedAt,sessionExpiresAt:b.lifecycle.expiresAt,sessionRolled:b.lifecycle.expiresAt!==raw.lifecycle.expiresAt,
  engineRevision:'strict-30s-90s-v1'};
 return {result,next:{bridgeId:b.bridgeId,fingerprint:f,quoteMs:tm,tradingDate:q.date,slot,observedAt:now,validity,count,wallStarted}};
}
function faShared(env){
 let bridge,marketInputs;
 return {bridge:()=>bridge??=faBridge(env),market:()=>marketInputs??=Promise.all([
  loadJson(fetch,market+'intraday/quote/'+faId,{'X-API-KEY':env.FUGLE_API_KEY}),
  loadJson(fetch,market+'intraday/candles/'+faId+'?timeframe=5',{'X-API-KEY':env.FUGLE_API_KEY}),
  loadJson(fetch,zoneFile)])};
}
const shadowState=db=>db.prepare('SELECT slot,result_json,state_json FROM entry_watch_state WHERE id=?').bind(shadowId).first();
async function shadowSample(slot,env,shared){
 if(!env.ENTRY_WATCH_DB||!env.FUGLE_API_KEY||!faMarket(Date.now())||Date.now()-slot>15000)return;
 const db=env.ENTRY_WATCH_DB,row=await shadowState(db);if(row?.slot>=slot)return;
 let result=shadowUnavailable('NO_ACTIVE_ENTRY_WATCH'),next=null;
 try{
  const b=await shared.bridge();
  if(b?.lifecycle?.status==='ACTIVE'){
   const [q,c,p]=await shared.market();
   const t=shadowTick(b,q,c,activeZone(p,faId),row?.state_json?JSON.parse(row.state_json):null,slot,Date.now(),engineScope.MarketData,faMonitorScope.TarObiBridgeMonitor);
   result=t.result;next=t.next;
  }
 }catch{result=shadowUnavailable('SOURCE_READ_FAILED');next=null;}
 await db.prepare('INSERT INTO entry_watch_state (id,slot,result_json,state_json) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET slot=excluded.slot,result_json=excluded.result_json,state_json=excluded.state_json WHERE excluded.slot>entry_watch_state.slot').bind(shadowId,slot,JSON.stringify(result),next?JSON.stringify(next):null).run();
}
async function shadowRead(env,z,source,now){
 try{
  if(!env.ENTRY_WATCH_DB)return shadowUnavailable('STATE_STORAGE_NOT_CONFIGURED');
  if(!faMarket(now)||source?.freshness!=='live')return shadowUnavailable('MARKET_NOT_LIVE');
  const row=await shadowState(env.ENTRY_WATCH_DB);if(!row)return shadowUnavailable('NO_CLOUD_SAMPLE');
  const r=JSON.parse(row.result_json),state=row.state_json?JSON.parse(row.state_json):null;
  if(r.status!=='READY')return r;
  const age=now-Date.parse(r.asOf);
  if(!Number.isFinite(age)||age<0||age>45000||now-row.slot>45000||source.tradingDate!==r.tradingDate)return shadowUnavailable('FINAL_ACTION_STALE');
  const b=shadowBridge(await faBridge(env),z,now,faMonitorScope.TarObiBridgeMonitor);
  if(!b||shadowFingerprint(b,z)!==state?.fingerprint)return shadowUnavailable('ENTRY_WATCH_INACTIVE_OR_CHANGED');
  return r;
 }catch{return shadowUnavailable('SOURCE_READ_FAILED');}
}
