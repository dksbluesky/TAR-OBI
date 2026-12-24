// Apply only to the exported e657db66 worker (active version recorded 2026-12-24).
// No authorization, binding, endpoint, lifecycle, or data-source changes.
export function patchStrictWorker(source, oldEngine, newEngine, oldShadow, newShadow) {
 const lf=s=>s.replace(/\r\n/g,'\n').trimEnd();
 const replace=(from,to)=>{if(source.split(from).length!==2)throw Error('Expected one exact anchor: '+from.slice(0,100));source=source.replace(from,to);};
 const wrapper="})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {";
 const embed=s=>lf(s).replace(wrapper,'})(faMonitorScope, function (root) {');
 replace(embed(oldEngine),embed(newEngine));
 replace(lf(oldShadow),lf(newShadow));
 replace("const f=JSON.stringify([b.bridgeId,b.activeZone,b.zoneMode,b.entryMode,b.invalidationLevel,b.starterEligible,b.starterExecuted,b.starterRisk,b.extensions?.marketContextV1]);",
  "const f=N.strictFingerprint(b,z,shadowSettings);");
 replace("if(old?.fingerprint===f&&age===0){result=faUnavailable('WAITING_FOR_DISTINCT_QUOTE',asOf);next=old;}",
  "if(old?.fingerprint===f&&age===0){result=faUnavailable('WAITING_FOR_DISTINCT_QUOTE',asOf);next=null;}");
 replace("const zoneOK=N.linkedZoneGateEligible(b,norm),eligible=zoneOK&&norm.assessmentState===N.ENTRY_STATE;\n      const prior=old?.fingerprint===f&&age>0&&age<=45000?old.validity:null;\n      const validity=N.advanceContinuousValidity(prior,eligible,asOf);\n      const final=N.finalActionContext({...b,notificationState:{continuousValidity:validity}},a.state,px,'live');",
  "const zoneOK=N.linkedZoneGateEligible(b,norm),outside=N.priceOutsideBridgedZone(b,norm),eligible=zoneOK&&!outside&&norm.assessmentState===N.ENTRY_STATE;\n      const prior=old?.fingerprint===f&&age>0&&age<=45000?old.validity:null;\n      const validity=outside?{status:'EXPIRED',startedAt:null,durationSeconds:90,elapsedSeconds:0,liveAt:null,reason:'price outside bridged Zone'}:N.strictValidity(prior,eligible,asOf,{slot,observedAt:n,fingerprint:f});\n      if(validity.proof)validity.proof={...validity.proof,zoneAppliedAt:z.appliedAt,entryBasis:shadowSettings.entryBasis,invalidationBasis:shadowSettings.invalidationBasis};\n      const final=N.finalActionContext({...b,notificationState:{continuousValidity:validity}},a.state,px,'live',n);");
 replace("if(!faActive(b)||b.bridgeId!==state?.bridgeId)return out(faUnavailable('ENTRY_WATCH_INACTIVE_OR_CHANGED'));",
  "if(!faActive(b)||b.bridgeId!==state?.bridgeId)return out(faUnavailable('ENTRY_WATCH_INACTIVE_OR_CHANGED'));\n  if(r.finalAction==='BUY_NOW'){const N=faMonitorScope.TarObiBridgeMonitor,z=activeZone(await loadJson(fetch,zoneFile),faId);if(!N.strictZoneMatches(b,z)||state.fingerprint!==N.strictFingerprint(b,z,shadowSettings)||!N.strictLive({...b,notificationState:{continuousValidity:state.validity}},state.validity,Date.now()))return out(faUnavailable('STRICT_CONFIRMATION_NOT_VERIFIED'));}");
 replace("if(!b||shadowFingerprint(b,z)!==state?.fingerprint)return shadowUnavailable('ENTRY_WATCH_INACTIVE_OR_CHANGED');",
  "if(!b||shadowFingerprint(b,z)!==state?.fingerprint)return shadowUnavailable('ENTRY_WATCH_INACTIVE_OR_CHANGED');\n  if(r.finalAction==='BUY_NOW'&&!faMonitorScope.TarObiBridgeMonitor.strictLive({...b,notificationState:{continuousValidity:state.validity}},state.validity,now))return shadowUnavailable('STRICT_CONFIRMATION_NOT_VERIFIED');");
 return source;
}
