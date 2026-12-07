/* No real notifications, user records or network: deterministic browser harness. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
process.env.TZ='Asia/Shanghai';
const root='internal/httpapi/assets/',html=fs.readFileSync(root+'index.html','utf8'),core=fs.readFileSync(root+'gentle-reminders-core.js','utf8'),motion=fs.readFileSync(root+'gentle-reminders-motion.js','utf8'),script=fs.readFileSync(root+'gentle-reminders.js','utf8'),css=fs.readFileSync(root+'gentle-reminders.css','utf8');
const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
for(const [,id]of script.matchAll(/\$\('([^']+)'\)/g))assert(ids.has('gr-'+id),'missing DOM '+id);
for(const f of ['gentle-reminders-core.js','gentle-reminders-motion.js','gentle-reminders.js','gentle-reminders.css'])assert(html.includes('/static/'+f));
assert(html.indexOf('/static/gentle-reminders-motion.js')<html.indexOf('/static/gentle-reminders.js'));
assert(html.indexOf('/static/gentle-reminders-core.js')<html.indexOf('/static/gentle-reminders.js'));
assert(!html.includes('data-view="gentle-reminders"'),'reminders should not add a sidebar page');
for(const marker of ['prefers-reduced-motion','data-theme="dark"','max-width:760px','focus-visible','[hidden]'])assert(css.includes(marker));
assert(!/\beval\s*\(|new Function\s*\(|\bfetch\s*\(/.test(core+script));
assert(fs.readFileSync(root+'app.js','utf8').includes('daynest:focus-changed'));
let now=Date.parse('2026-10-22T10:00:00+08:00'),permissionRequests=0;
const store=new Map(),sent=[],lockQueues=new Map(),key=id=>'daynest.gentle-reminders.v1.'+id;
const jwt=id=>'x.'+Buffer.from(JSON.stringify({sub:id})).toString('base64url')+'.x';
store.set('studyflow.token',jwt('alice'));
class Clock extends Date{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}}
class Notice{static permission='granted';static async requestPermission(){permissionRequests++;return this.permission;}constructor(title,options){this.title=title;this.options=options;this.closed=false;sent.push(this);}close(){this.closed=true;}}
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
function browser({withLocks=true,native}={}){
  const nodes=new Map(),events={},winEvents={},observers=[];let focused=true,generated=0;
  const doc={hidden:false,activeElement:null,hasFocus:()=>focused,contains:()=>true,getElementById:node,addEventListener(k,f){(events[k]??=[]).push(f);}};
  function node(id){if(nodes.has(id))return nodes.get(id);const match=html.match(new RegExp('<[^>]*\\bid="'+id+'"[^>]*>')),tag=match?.[0]||'',classes=new Set((tag.match(/class="([^"]+)"/)?.[1]||'').split(/\s+/));
    const n={id,value:tag.match(/\bvalue="([^"]*)"/)?.[1]||'',checked:/\bchecked\b/.test(tag),hidden:/\bhidden\b/.test(tag),disabled:/\bdisabled\b/.test(tag),textContent:'',innerHTML:'',open:false,style:{},dataset:{},handlers:{},contains:()=>false,classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c)},setAttribute(k,v){this[k]=v;},addEventListener(k,f){(this.handlers[k]??=[]).push(f);},close(){this.open=false;},showModal(){this.open=true;},focus(){doc.activeElement=this;}};
    if(id==='gr-snooze-minutes')n.value='5';nodes.set(id,n);
    n.children=[];n.inert=false;n.scrollHeight=240;n.getBoundingClientRect=()=>({height:80});
    n.append=child=>{child.parent=n;child.removed=false;n.children.push(child);};
    n.close=()=>{const was=n.open;n.open=false;if(was)for(const f of n.handlers.close||[])f();};
    n.remove=()=>{n.removed=true;if(n.parent)n.parent.children=n.parent.children.filter(c=>c!==n);n.parent=null;};
    n.contains=child=>!!child&&(child===n||n.children.some(c=>c.contains(child)));
    n.closest=selector=>selector==='.gr-nudge-item'?(n.className?.includes('gr-nudge-item')?n:n.parent?.closest(selector)):null;
    function buttons(markup){return [...markup.matchAll(/<button\b[^>]*>/g)].map(([tag],i)=>{const b=node(id+'-button-'+i);b.dataset={};for(const [,key,value]of tag.matchAll(/data-gr-(action|preset|step)="([^"]*)"/g))b.dataset['gr'+key[0].toUpperCase()+key.slice(1)]=value;for(const field of ['kind','cycle']){const m=tag.match(new RegExp('data-'+field+'="([^"]*)"'));if(m)b.dataset[field]=m[1];}b.parent=n;return b;});}
    let markup='';Object.defineProperty(n,'innerHTML',{get:()=>markup,set:value=>{markup=value;n.children=buttons(value);}});
    n.querySelectorAll=selector=>{if(id==='gr-form'){const type=selector.includes('preset')?'preset':'step';if(!n._formButtons)n._formButtons=buttons(html.match(/<form id="gr-form">([\s\S]*?)<\/form>/)[1]);return n._formButtons.filter(b=>Object.hasOwn(b.dataset,type==='preset'?'grPreset':'grStep'));}return n.children;};
    n.querySelector=selector=>selector==='summary'?node(id+'-summary'):selector==='.gr-disclosure-body'?node(id+'-body'):n.children.find(b=>selector.includes(b.dataset.grAction));
    return n;}
  doc.createElement=()=>node('generated-'+(++generated));
  doc.contains=n=>!!n&&!n.removed;
  node('app-view').classList.remove('hidden');
  const localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
  const navigator={locks:withLocks?{request(name,fn){const result=(lockQueues.get(name)||Promise.resolve()).catch(()=>{}).then(fn);lockQueues.set(name,result);return result;}}:undefined};
  const win={DaynestGentleNative:native,isSecureContext:true,setInterval(){},focus(){focused=true;},addEventListener(k,f){(winEvents[k]??=[]).push(f);}};
  const ctx=vm.createContext({console,Date:Clock,Intl,Number,JSON,Math,window:win,document:doc,navigator,localStorage,Notification:Notice,atob:x=>Buffer.from(x,'base64').toString(),confirm:()=>true,MutationObserver:class{constructor(f){observers.push(f);}observe(){} }});
  vm.runInContext(core,ctx);
  vm.runInContext(motion,ctx);
  vm.runInContext(script.replace('  formFromData(); sync(); render(); tick(); window.setInterval(tick,1000);','  window.testing={get data(){return data;},get owner(){return owner;},get dirty(){return dirty;},read,act,tick,sync,render,open,signedOut,transaction}; formFromData(); sync(); render(); tick(); window.setInterval(tick,1000);'),ctx);
  return {C:win.DaynestReminders,A:win.testing,node,doc,events,winEvents,ctx,focus:v=>{focused=v;},fire:async(id,event='click',arg={})=>{for(const f of node(id).handlers[event]||[])await f({preventDefault(){},target:{closest:()=>null},...arg});await settle();},storage:async k=>{for(const f of winEvents.storage||[])f({key:k});await settle();}};
}
(async()=>{
 const b=browser();await settle();const {C,A}=b,M=C.MINUTE,start=now;
 assert(!A.data.running);assert.equal(permissionRequests,0);assert.equal(store.get(key('alice')),undefined);
 await b.fire('gr-trigger','click',{currentTarget:b.node('gr-trigger')});assert(b.node('gr-dialog').open);
 await b.fire('gr-dialog','cancel');assert(!b.node('gr-dialog').open);assert.equal(b.doc.activeElement,b.node('gr-trigger'),'Esc should restore the actual opener');
 await b.fire('gr-settings-summary');assert(b.node('gr-settings').open);assert.equal(b.node('gr-settings-summary')['aria-expanded'],'true');
 b.node('gr-water-minutes').value='480';await b.fire('gr-form','input');assert(A.dirty);
 b.node('gr-water-enabled').checked=false;b.node('gr-water-minutes').value='';b.node('gr-window-start').value='';await b.fire('gr-form','input');assert(b.node('gr-water-minutes').disabled);assert(b.node('gr-window-start').disabled);
 await b.fire('gr-form','submit');assert(!A.dirty,'disabled incomplete inputs must not trap the user in an unsavable form');assert(!A.data.channels.water.enabled);
 await b.fire('gr-reload');b.node('gr-water-enabled').checked=true;b.node('gr-water-minutes').value='45';await b.fire('gr-form','input');await b.fire('gr-form','submit');
 assert.throws(()=>C.parse('{broken'));
 assert.throws(()=>C.parse(JSON.stringify({...C.fresh(),history:[{kind:'x',at:now}]})));
 for(const minutes of [0,4,481,5.2,NaN,Infinity]){const s=C.fresh();s.channels.water.minutes=minutes;assert.throws(()=>C.validateSettings(s));}
 let s=C.fresh();s.window={enabled:true,start:'22:00',end:'07:00'};
 assert(C.inWindow(s,Date.parse('2026-10-22T23:00:00+08:00')));assert(C.inWindow(s,Date.parse('2026-10-23T06:59:00+08:00')));assert(!C.inWindow(s,Date.parse('2026-10-23T07:00:00+08:00')));
 s.window.start='24:00';assert.throws(()=>C.validateSettings(s));s.window.start=s.window.end;assert.throws(()=>C.validateSettings(s));
 await A.act('start');assert(A.data.running);assert.equal(A.data.channels.water.dueAt,start+45*M);
 now+=12*M;await A.act('pause');assert(!A.data.running);assert.equal(A.data.channels.water.remaining,33*M);
 now+=120*M;await A.act('start');assert.equal(A.data.channels.water.dueAt,now+33*M);
 const refreshed=browser();await settle();assert.equal(refreshed.A.data.channels.water.dueAt,A.data.channels.water.dueAt);
 now+=33*M;store.set('studyflow.focus',JSON.stringify({userID:'alice',status:'running',phase:'focus_first',phaseStartedAt:new Clock().toISOString(),phaseRemainingSeconds:1500}));
 await A.tick();assert(A.data.channels.water.pendingAt);assert(b.node('gr-nudge').hidden,'focus should defer nudge');assert(!A.data.channels.water.notified);
 const f=JSON.parse(store.get('studyflow.focus'));assert(C.focusBlocked(f,'alice',now));assert(!C.focusBlocked(f,'bob',now));assert(!C.focusBlocked({...f,status:'paused'},'alice',now));assert(!C.focusBlocked({...f,phase:'break'},'alice',now));assert(!C.focusBlocked(f,'alice',now+25*M));
 store.set('studyflow.focus',JSON.stringify({...f,phase:'break'}));await A.tick();assert(!b.node('gr-nudge').hidden);assert(A.data.channels.water.notified);assert.equal(sent.length,0,'foreground should not send OS notification');
 const cycle=A.data.channels.water.cycle;await A.act('snooze','water',cycle);assert.equal(A.data.history.length,0);assert.equal(A.data.channels.water.dueAt,now+5*M);assert(!A.data.channels.water.pendingAt);
 now+=5*M;await A.tick();const doneCycle=A.data.channels.water.cycle;
 await Promise.all([A.act('done','water',doneCycle),refreshed.A.act('done','water',doneCycle)]);await A.tick();assert.equal(A.data.history.length,1,'same cycle must not double count across tabs');assert.equal(A.data.channels.water.dueAt,now+45*M);
 await A.act('done','water',A.data.channels.water.cycle);assert.equal(A.data.history.length,1,'accidental manual double click must not double count');
 const oldDue=A.data.channels.water.dueAt, cfg=JSON.parse(JSON.stringify(A.data));cfg.deferFocus=false;
 assert(await A.transaction((s,t)=>C.change(s,{type:'settings',settings:cfg,configRevision:s.configRevision},t)));assert.equal(A.data.channels.water.dueAt,oldDue,'unmodified intervals must not restart');
 const waterDue=A.data.channels.water.dueAt;const changed=JSON.parse(JSON.stringify(A.data));changed.channels.move.minutes=90;
 assert(await A.transaction((s,t)=>C.change(s,{type:'settings',settings:changed,configRevision:s.configRevision},t)));assert.equal(A.data.channels.water.dueAt,waterDue);assert.equal(A.data.channels.move.dueAt,now+90*M);
 assert.equal(await A.transaction((s,t)=>C.change(s,{type:'settings',settings:cfg,configRevision:0},t)),false,'stale settings must not overwrite');
 b.node('gr-water-minutes').value='35';await b.fire('gr-form','input');assert(A.dirty);await b.fire('gr-toggle');assert(!A.data.running,'pause should work even with unsaved draft');assert(A.dirty);
 await b.fire('gr-toggle');assert(b.node('gr-error').textContent.includes('先保存'));assert(!A.data.running);
 b.node('gr-snooze-minutes').value='10';await b.fire('gr-form','submit');assert(!A.dirty);assert.equal(A.data.channels.water.minutes,35);assert.equal(A.data.snoozeMinutes,10);await A.act('start');
 // Both due after a long suspension: only one pending item per channel, never a backlog.
 now+=10*24*60*M;await A.tick();assert.equal(A.data.history.length,0);assert(A.data.channels.water.pendingAt&&A.data.channels.move.pendingAt);
 const pendingAt=A.data.channels.water.pendingAt;await A.tick();assert.equal(A.data.channels.water.pendingAt,pendingAt);assert.equal(sent.length,0);
 const moveNode=b.node('gr-nudge-items').children.find(n=>n.className==='gr-nudge-item gr-move');assert(moveNode);
 await A.act('skip','water',A.data.channels.water.cycle);assert.equal(A.data.history.length,0);assert(!A.data.channels.water.pendingAt);assert(b.node('gr-nudge-items').children.includes(moveNode),'unrelated reminder DOM must survive an acknowledgement');
 // Local quiet hours suppress, but don't fake a completion or silently lose a due reminder.
 let quiet=JSON.parse(JSON.stringify(A.data));quiet.window={enabled:true,start:'00:00',end:'00:01'};
 await A.transaction((s,t)=>C.change(s,{type:'settings',settings:quiet,configRevision:s.configRevision},t));await A.tick();assert(b.node('gr-nudge').hidden);assert(A.data.channels.move.pendingAt);
 quiet.window.enabled=false;quiet.notifications=true;
 await A.transaction((s,t)=>C.change(s,{type:'settings',settings:quiet,configRevision:s.configRevision},t));
 await A.act('skip','move',A.data.channels.move.cycle);b.doc.hidden=true;refreshed.doc.hidden=true;now+=95*M;
 await Promise.all([A.tick(),refreshed.A.tick()]);assert.equal(sent.length,2,'one OS notice per channel across tabs');assert(sent.every(n=>n.options.silent));
 await Promise.all([A.tick(),refreshed.A.tick()]);assert.equal(sent.length,2,'no repeat notifications for pending reminders');
 // User logout synchronously marks a stop, invalidates queues and scrubs private UI.
 const leftBeforeLogout=C.remaining(A.data,'water',now);A.signedOut();store.delete('studyflow.token');assert.equal(A.owner,'');assert(b.node('gr-nudge').hidden);assert.equal(b.node('gr-history-list').innerHTML,'<li class="gr-empty">今天还没有记录。不用追求次数，照顾好自己就好。</li>');assert(sent.every(n=>n.closed));
 now+=24*60*M;store.set('studyflow.token',jwt('alice'));A.sync();assert(!A.data.running);assert.equal(A.data.channels.water.remaining,leftBeforeLogout);
 await A.act('start');assert(!store.has(key('alice')+'.stopped'));assert(A.data.running);
 // Another account never inherits the first account's settings or history.
 store.set('studyflow.token',jwt('bob'));A.sync();assert.equal(A.owner,'bob');assert(!A.data.running);assert.equal(A.data.channels.water.minutes,45);assert.equal(A.data.history.length,0);
 const late=A.act('start');store.set('studyflow.token',jwt('charlie'));A.sync();await late;assert.equal(store.get(key('bob')),undefined,'queued old-account mutation must not persist');
 // Corrupt local data is not overwritten automatically; reset is explicit and scoped.
 store.set(key('charlie'),'{broken');await A.tick();assert(b.node('gr-nudge').hidden);assert.equal(store.get(key('charlie')),'{broken');assert(b.node('gr-toggle').disabled);
 await b.fire('gr-reset');assert.equal(store.get(key('charlie')),undefined);assert(!b.node('gr-toggle').disabled);assert(store.has(key('alice')),'reset must not delete another account');
 // No Web Locks: foreground-only fallback, no system notifications or auto permission.
 const fallback=browser({withLocks:false});await settle();assert(fallback.node('gr-notifications').disabled);await fallback.A.act('start');fallback.doc.hidden=true;now+=60*M;await fallback.A.tick();assert.equal(sent.length,2);
 assert.equal(permissionRequests,0);
 let auto=C.change(C.fresh(),{type:'start'},now);
 const until=auto.channels.water.dueAt;
 auto=C.tick(auto,until);auto.channels.water.notified=true;
 const oldCycle=auto.channels.water.cycle;
 assert.equal(C.tick(auto,until+45*M-1).channels.water.cycle,oldCycle);
 auto=C.tick(auto,until+45*M);
 assert.equal(auto.channels.water.cycle,oldCycle+1,'a reminder should repeat without confirmation');
 assert.equal(auto.history.length,0,'automatic repeats must not count as completions');
 const legacy=C.fresh();legacy.smart=true;delete legacy.window.weekdays;
 const migrated=C.parse(JSON.stringify(legacy));
 assert(!('smart' in migrated));assert.equal(migrated.window.weekdays,false);
 const workday=C.fresh({workday:true});
 const local=time=>Date.parse(time+'+08:00');
 assert(C.inWindow(workday,local('2026-12-04T17:29:00')));
 assert(!C.inWindow(workday,local('2026-12-04T12:30:00')));
 assert.equal(C.nextAt(workday.window,local('2026-12-04T11:30:00'),60*M),local('2026-12-04T14:00:00'));
 assert.equal(C.nextAt(workday.window,local('2026-12-07T09:00:00'),480*M),local('2026-12-08T10:00:00'));
 const overlap=JSON.parse(JSON.stringify(workday));overlap.window.extra[0].start='11:00';
 assert.throws(()=>C.validateSettings(overlap),/重叠/);
 assert(!C.inWindow(workday,local('2026-12-05T10:00:00')));
 workday.window.start='22:00';workday.window.end='07:00';
 assert(C.inWindow(workday,local('2026-12-05T01:00:00')),'overnight Friday includes early Saturday');
 assert(!C.inWindow(workday,local('2026-12-07T01:00:00')),'early Monday is outside the weekday night shift');

 store.set('studyflow.token',jwt('native-test'));
 const configs=[], adjustments=[], nativeStatus={permitted:false,exact:false,waterDue:0,moveDue:0};
 let testsSent=0,stops=0,phoneRequests=0,nativeOpen=false,opened;
 const phone=browser({native:{
   async configure(config){configs.push(config);return {...nativeStatus,waterDue:config.enabled?now+config.water*M:0};},
   async status(){return nativeStatus;},
   async stop(){stops++;return nativeStatus;},
   async adjust(value){adjustments.push(value);return nativeStatus;},
   async requestNotifications(){phoneRequests++;nativeStatus.permitted=true;return nativeStatus;},
   async test(){testsSent++;return {seconds:15};},
   async takeOpen(){const open=nativeOpen;nativeOpen=false;return {open};},
   async addListener(event,callback){assert.equal(event,'opened');opened=callback;}
 }});
 await settle();
 assert.equal(configs.at(-1).enabled,false);
 assert.equal(phone.node('gr-schedule-summary').textContent,'工作日 · 2 个时段');
 assert(phone.node('gr-water-card').hidden);
 await phone.fire('gr-toggle');
 assert.equal(phoneRequests,1,'the single enable control requests the OS permission');
 assert(phone.node('gr-notifications').hidden);
 assert.deepEqual(JSON.parse(JSON.stringify(configs.at(-1))),{enabled:true,weekdays:true,periods:'540-720,810-1050',water:0,move:60});
 phone.node('gr-window-enabled').checked=true;
 phone.node('gr-window-start').value='22:00';phone.node('gr-window-end').value='07:00';
 phone.node('gr-water-enabled').checked=true;phone.node('gr-water-minutes').value='240';
 phone.node('gr-repeat').value='daily';
 await phone.fire('gr-form','input');
 assert(!phone.node('gr-exact-settings').hidden);
 await phone.fire('gr-form','submit');
 assert.deepEqual(JSON.parse(JSON.stringify(configs.at(-1))),{enabled:true,weekdays:false,periods:'1320-420,810-1050',water:240,move:60});
 nativeStatus.exact=true;
 for(const callback of phone.winEvents['daynest:mobile-resume']) callback();
 await settle();
 assert(phone.node('gr-exact-settings').hidden);
 await phone.fire('gr-water-done');
 assert.equal(adjustments.at(-1).kind,'water');
 await phone.fire('gr-test');
 assert.equal(testsSent,1);
 assert.match(phone.node('gr-notification-test-status').textContent,/请现在锁屏，约 15 秒/);
 nativeOpen=true;await opened();
 assert(phone.node('gr-dialog').open,'notification tap should open the light reminder sheet');
 phone.A.signedOut();await settle();assert.equal(stops,1);
 console.log('Gentle reminders passed: assets/DOM, opt-in, intervals, pause/resume/refresh, focus/break integration, snooze/skip, serialized cross-tab acknowledgement and delivery, settings conflict protection, quiet hours/cross-midnight, sleep recovery, local-day retention, account isolation/logout/late writes, corruption fail-closed/reset and foreground fallback.');
})().catch(e=>{console.error(e);process.exitCode=1;});
