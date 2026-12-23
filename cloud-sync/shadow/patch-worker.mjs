// Usage: node patch-worker.mjs exported-production-worker.js output-worker.js
// Preserves existing authorization, legacy monitor and strategy logic.
import {readFileSync,writeFileSync} from 'node:fs';
const [src,dst]=process.argv.slice(2);
let code=readFileSync(src,'utf8');
const shadow=readFileSync(new URL('./shadow.mjs',import.meta.url),'utf8');
const replace=(from,to)=>{if(code.split(from).length!==2)throw Error('Expected exact unique anchor: '+from.slice(0,80));code=code.replace(from,to);};
replace('async function faSample(slot,env){','async function faSample(slot,env,shared=faShared(env)){');
replace('  const b=await faBridge(env);\n  if(faActive(b)) {','  const b=await shared.bridge();\n  if(faActive(b)) {');
replace("   const [q,c,p]=await Promise.all([loadJson(fetch,market+'intraday/quote/'+faId,h),loadJson(fetch,market+'intraday/candles/'+faId+'?timeframe=5',h),loadJson(fetch,zoneFile)]);","   const [q,c,p]=await shared.market();");
replace('await faSample(slot,env);}}','const shared=faShared(env);await Promise.allSettled([faSample(slot,env,shared),shadowSample(slot,env,shared)]);}}');
replace("return out({symbol,quote,candles,history,historyAvailable:history !== null,activeZone:zone,source,...(symbol==='006208'?{entryAssessment}:{})});",
"const cloudFinalAction=symbol==='006208'?await faRead(env).then(r=>r.json()).catch(()=>faUnavailable('SOURCE_READ_FAILED')):null;\n      const shadowFinalAction=symbol==='006208'?await shadowRead(env,zone,source,+now):null;\n      return out({symbol,quote,candles,history,historyAvailable:history !== null,activeZone:zone,source,...(symbol==='006208'?{entryAssessment,cloudFinalAction,shadowFinalAction}:{})});");
writeFileSync(dst,code+'\n'+shadow);
