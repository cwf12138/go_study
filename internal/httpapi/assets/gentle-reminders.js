(() => {
  'use strict';
  const C = window.DaynestReminders, M = window.DaynestReminderMotion, $ = id => document.getElementById('gr-' + id);
  if (!C || !M || !$('dialog')) return;
  const N = window.DaynestGentleNative;
  const app = document.getElementById('app-view'), locks = !!navigator.locks?.request;
  const defaults = {workday:!!N};
  let owner = '', epoch = 0, data = C.fresh(defaults), dirty = false, editingRevision = 0, busy = false, working = false;
  let extraDraft = [];
  let storageError = false, nudgeKey = '', permissionBusy = false;
  let dialogOpener = null, restoreFocus = false;
  let nativeInfo, nativeSignature = '', nativeQueue = Promise.resolve(), lastNativeRead = 0;
  const notifications = new Map();
  function storedIdentity() {
    try {
      const part = (localStorage.getItem('studyflow.token') || '').split('.')[1] || '';
      const id = JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'='))).sub;
      return typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : '';
    } catch { return ''; }
  }
  function identity() { return app.classList.contains('hidden') ? '' : storedIdentity(); }
  const key = id => 'daynest.gentle-reminders.v1.' + id;
  function read(id) {
    const s = C.parse(localStorage.getItem(key(id)),defaults), stop = Number(localStorage.getItem(key(id) + '.stopped'));
    return stop > 0 && s.running ? C.change(s, {type:'pause'}, stop) : s;
  }
  function systemAvailable() { return !N && locks && window.isSecureContext && typeof Notification !== 'undefined'; }
  function syncNative({force=false,stop=false}={}) {
    if(!N)return Promise.resolve();
    const generation=epoch;
    const config={enabled:!stop && !storageError && !!owner && data.running,weekdays:data.window.enabled && Boolean(data.window.weekdays),
      periods:data.window.enabled?C.periods(data.window).map(span=>`${C.minutes(span.start)}-${C.minutes(span.end)}`).join(','):'',
      water:0,move:data.channels.move.minutes};
    const signature=JSON.stringify(config);
    nativeQueue=nativeQueue.then(async()=>{
      if(generation!==epoch)return;
      try {
        if(stop) {nativeInfo=await N.stop();nativeSignature='';}
        else if(force || signature!==nativeSignature){nativeInfo=await N.configure(config);nativeSignature=signature;}
        else nativeInfo=await N.status();
        if (config.enabled && nativeInfo.permitted && !nativeInfo.scheduled) nativeSignature='';
        if (generation===epoch && !storageError && !dirty && nativeInfo.scheduled) error();
      } catch(e){if(generation===epoch){nativeSignature='';nativeInfo=null;error(e?.message||'暂时无法读取或设置手机通知。');}}
      if(generation===epoch){lastNativeRead=Date.now();render();}
    });
    return nativeQueue;
  }
  function closeNotifications() { for (const n of notifications.values()) n.close(); notifications.clear(); }
  function markStopped() {
    if (!owner) return;
    try {
      const old = Number(localStorage.getItem(key(owner)+'.stopped'));
      localStorage.setItem(key(owner)+'.stopped', String(old > 0 ? Math.min(old,Date.now()) : Date.now()));
    } catch { /* A storage failure prevents further reminder writes. */ }
  }
  function error(message = '') {
    $('error').textContent = message; $('error').hidden = !message;
  }
  function clean() {
    M.reset(); restoreFocus = false; dialogOpener = null;
    epoch++; closeNotifications(); $('dialog').close(); $('nudge').hidden = true;
    $('announcement').textContent = '';
    $('save-status').textContent = ''; owner = ''; dirty = false; working = false; busy = false;
    permissionBusy = false; storageError = false; nudgeKey = ''; data = C.fresh(defaults); error();
    nativeSignature='';nativeInfo=null;
    formFromData(); render();
  }
  function sync() {
    const next = identity();
    if (N && owner && !next && storedIdentity() === owner) return false;
    if (next !== owner) {
      const wasActive = !!owner;
      markStopped();
      clean(); owner = next;
      if (owner) {
        try { data = read(owner); } catch { storageError = true; error('本机提醒数据无法读取，原数据未覆盖。请检查浏览器存储权限，或使用底部“清除”按钮重置。'); }
        formFromData(); render();
        syncNative({force:true});
        consumeNativeOpen();
      } else if (wasActive) syncNative({stop:true});
    }
    return !!owner;
  }
  function signedOut() {
    const wasActive=!!owner;
    // Synchronous logout marker also pauses background tabs. No late async write
    // is allowed to remove it; only an explicit, authenticated Start can.
    markStopped();
    clean();
    if(wasActive)syncNative({stop:true});
  }
  async function transaction(operation, {quiet = false, start = false} = {}) {
    if (!sync() || storageError) return false;
    const id = owner, generation = epoch;
    const run = async () => {
      if (id !== identity() || generation !== epoch) return false;
      let previous;
      try { previous = read(id); } catch { storageError = true; closeNotifications(); render(); throw Error('本机提醒数据无法读取，已停止提醒；原数据未覆盖。可在底部清除此账号的本机提醒数据后重新开始。'); }
      const next = operation(previous, Date.now());
      if (id !== identity() || generation !== epoch) return false;
      if (JSON.stringify(previous) !== JSON.stringify(next)) {
        next.revision = previous.revision + 1;
        localStorage.setItem(key(id), JSON.stringify(next));
      }
      if (start) localStorage.removeItem(key(id) + '.stopped');
      data = next;
      if (!dirty && editingRevision !== data.configRevision) formFromData();
      if (!quiet) error();
      render(); return true;
    };
    try { return locks ? await navigator.locks.request(key(id), run) : await run(); }
    catch (e) {
      if (generation !== epoch || id !== owner) return false;
      error(e?.name === 'QuotaExceededError' || e?.name === 'SecurityError' ? '浏览器无法保存提醒。请允许本站使用本机存储；此次操作未生效。' : e.message || '无法更新提醒。');
      return false;
    }
  }
  function formFromData() {
    $('minutes').value = String(data.channels.move.minutes);
    $('window-enabled').checked = data.window.enabled;
    $('repeat').value = data.window.weekdays ? 'weekdays' : 'daily';
    $('window-start').value = data.window.start; $('window-end').value = data.window.end;
    extraDraft = (data.window.extra || []).map(span=>({...span}));
    renderExtraPeriods();
    M.reveal($('window-fields'),data.window.enabled,true); editingRevision = data.configRevision; dirty = false;
    draftControls();
  }
  function renderExtraPeriods() {
    const value = time=>/^\d{2}:\d{2}$/.test(time) ? time : '';
    $('extra-periods').innerHTML = extraDraft.map((span,index)=>`<div class="gr-time-fields gr-period-row">
      <input type="time" aria-label="时段 ${index+2} 开始" data-gr-period="${index}" data-gr-limit="start" value="${value(span.start)}" required>
      <span>至</span><input type="time" aria-label="时段 ${index+2} 结束" data-gr-period="${index}" data-gr-limit="end" value="${value(span.end)}" required>
      <button type="button" data-gr-remove-period="${index}" aria-label="移除时段 ${index+2}">×</button></div>`).join('');
  }
  function draftControls() {
    $('window-start').disabled = $('window-end').disabled = $('repeat').disabled = !$('window-enabled').checked;
    $('reload').hidden = !dirty;
    $('save').hidden = !dirty && (!N || !data.running || nativeInfo?.scheduled || nativeInfo?.permitted===false);
    $('window-controls').disabled = !$('window-enabled').checked;
    $('add-period').disabled = busy || extraDraft.length>=C.MAX_PERIODS-1;
    $('work-preset').disabled = busy;
  }
  function draftChanged(event) {
    const field=event?.target, span=extraDraft[Number(field?.dataset?.grPeriod)];
    if (span && ['start','end'].includes(field.dataset.grLimit)) span[field.dataset.grLimit]=field.value;
    dirty = true; $('save-status').textContent = '';
    $('save').textContent = data.running ? '保存更改' : '保存并开启';
    const fields = $('window-fields'), show = $('window-enabled').checked;
    M.reveal(fields,show); draftControls(); notificationLabel();
  }
  function settings() {
    const windowEnabled = $('window-enabled').checked;
    const channels = {...data.channels,move:{enabled:true,minutes:Number($('minutes').value)}};
    return { channels, deferFocus:false, notifications:data.notifications, snoozeMinutes:5,
      window: windowEnabled ? {enabled:true,start:$('window-start').value,end:$('window-end').value,weekdays:$('repeat').value==='weekdays',extra:extraDraft.map(span=>({...span}))} : {...data.window,enabled:false} };
  }
  let testing = false;
  function phoneCheck() {
    const stamp = at => new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    const info = nativeInfo || {};
    const now = Date.now();
    const wait = info.testDue - now;
    $('phone-check').hidden = false;
    $('phone-test').disabled = testing || !owner || !info.permitted || wait > -30000;
    $('last-post').textContent = info.lastPosted ? '上次提交 · ' + stamp(info.lastPosted) : '暂无提交记录';
    if (info.lastWakeup) $('last-post').textContent += '\n最近唤醒 · '+stamp(info.lastWakeup);
    if (info.failedAt > (info.lastPosted || 0)) $('last-post').textContent += '\n提交失败 · '+stamp(info.failedAt);
    if (info.missedAt > (info.lastPosted || 0)) $('last-post').textContent += '\n错过提醒 · ' + stamp(info.missedAt);
    $('notification-test-status').textContent = info.testDue ?
      (wait > 0 ? '剩余 ' + Math.ceil(wait/1000) + ' 秒' : wait > -30000 ? '等待系统触发…' : '测试超时，请检查后台限制') :
      info.testPosted === -1 ? '系统拒绝了测试通知。' :
      info.testPosted > now - 86400000 ? '测试已提交 · ' + stamp(info.testPosted) : '';
  }
  function notificationLabel() {
    if(N){
      phoneCheck();
      $('notification-title').textContent='手机通知';
      $('notification-status').textContent=!nativeInfo?'正在检查通知权限…':!nativeInfo.permitted?'通知未授权':
        nativeInfo.backgroundRestricted?'后台运行受限':
        nativeInfo.exact===false?'准时提醒未授权':!nativeInfo.scheduled?'已允许':
        nativeInfo.timerRunning===true?'后台计时中':nativeInfo.timerRunning===false?'仅系统闹钟':'已允许';
      $('notifications').hidden=!!nativeInfo?.permitted;
      $('notifications').disabled=busy||permissionBusy||!owner||storageError;
      $('notifications').textContent=permissionBusy?'等待授权…':'允许通知';
      $('exact-settings').hidden=nativeInfo?.exact!==false;
      return;
    }
    const permission = typeof Notification === 'undefined' ? '' : Notification.permission;
    $('notifications').disabled = busy || permissionBusy || !owner || storageError || !systemAvailable() || (permission === 'denied' && !data.notifications);
    $('notifications').textContent = permissionBusy ? '等待授权…' : data.notifications ? '关闭系统通知' : '开启系统通知';
    $('notification-status').textContent = !systemAvailable() ? '仅网页提醒' :
      permission === 'denied' ? '浏览器已禁用通知' :
      data.notifications && permission === 'granted' ? '已允许' : '仅网页提醒';
  }
  function render() {
    const now = Date.now(), c = data.channels.move;
    const running = data.running && !storageError;
    const permission = N && nativeInfo?.permitted === false;
    const next = !running ? 0 : N ? (nativeInfo?.scheduled && nativeInfo.permitted && nativeInfo.moveDue) : c.dueAt;
    const due = !N && running && c.pendingAt && now-c.pendingAt < 15000 && C.inWindow(data,now);
    const state = storageError ? '存储异常' : !running ? '提醒已关闭' : permission ? '等待通知权限'
      : N && nativeInfo?.permitted && !nativeInfo.moveDue ? '请检查时段和间隔' : !next ? '待安排' : '提醒已开启';
    const date = new Date(next);
    const time = next && date.toLocaleString('zh-CN',{
      ...(date.toDateString()===new Date(now).toDateString()?{}:{month:'numeric',day:'numeric'}),
      hour:'2-digit',minute:'2-digit',hourCycle:'h23'
    });
    $('state').textContent = due ? '到提醒时间了' : state;
    $('state-help').textContent = next ? (next<=now ? '等待系统发送通知' : '下次提醒 · '+time)
      : storageError ? '请检查本机存储。' : !running ? '' : permission ? '请允许手机通知。' : '';
    $('state-dot').dataset.state = !next ? 'paused' : C.inWindow(data,now) ? 'running' : 'quiet';
    $('toggle').setAttribute('aria-checked',String(running));
    $('toggle').disabled = busy || permissionBusy || storageError || !owner;
    $('trigger').disabled = !owner;
    $('trigger').dataset.state = due ? 'due' : next ? 'running' : 'paused';
    $('caption').textContent = due ? '到时间了' : next && next>now ? time : running ? state : '设置提醒';
    $('trigger').setAttribute('aria-label','轻提醒：'+$('caption').textContent);
    $('dot').hidden = !due;
    $('save').textContent = running ? (dirty?'保存更改':'重新安排') : '保存并开启';
    $('save').disabled = busy || permissionBusy || storageError || !owner;
    $('reload').disabled = busy || storageError || !owner;
    $('reset').hidden = !storageError;
    $('reset').disabled = busy || !owner;
    notificationLabel(); draftControls();
    const visible = due && !document.hidden && (locks || document.hasFocus()) && !$('dialog').open;
    const id = visible ? c.cycle : '';
    if (id !== nudgeKey) {
      nudgeKey = id;
      M.reveal($('nudge'),!!visible,document.hidden || $('dialog').open);
      $('announcement').textContent = visible ? '到提醒时间了。' : '';
    }
    if (!due || !data.notifications) closeNotifications();
  }
  async function tick() {
    if (!sync() || storageError || working || (!locks && (document.hidden || !document.hasFocus()))) return;
    if (N) {
      if (document.hidden) return;
      if ((nativeInfo?.testDue && Date.now() >= nativeInfo.testDue && $('dialog').open && Date.now()-lastNativeRead>2000) || Date.now()-lastNativeRead > 30000 || (nativeInfo?.scheduled && nativeInfo.moveDue<=Date.now() && Date.now()-lastNativeRead>2000)) {
        lastNativeRead=Date.now();
        syncNative();
      }
      if ($('dialog').open && nativeInfo?.testDue) phoneCheck();
      return;
    }
    working = true;
    const generation = epoch;
    let deliver = false;
    try {
      const ok = await transaction((s, now) => {
        s = C.tick(s,now);
        const c = s.channels.move;
        if (s.running && c.pendingAt && !c.notified) {
          deliver = document.hidden && s.notifications && systemAvailable() && Notification.permission === 'granted';
          if (!document.hidden || deliver) c.notified = true;
        }
        return s;
      }, {quiet:true});
      if (ok && generation === epoch && deliver) {
        try {
          closeNotifications();
          const n = new Notification('轻提醒', {body:'到提醒时间了。', tag:'daynest-gr-'+owner});
          notifications.set('reminder',n);
          n.onclick = () => { if (sync() && generation === epoch) { window.focus(); open(); } n.close(); };
        } catch { error('系统未能显示通知，请检查浏览器权限。'); }
      }
    } finally { if (generation === epoch) working = false; }
  }
  function open(event) {
    if (!sync()) return;
    if ($('dialog').open && $('dialog').dataset.motion !== 'closing') return;
    if (!$('dialog').open) dialogOpener = event?.currentTarget || $('trigger');
    if (N) syncNative({force:true});
    restoreFocus = true; M.dialog($('dialog'),true); render();
  }
  function close() { M.dialog($('dialog'),false); }
  async function consumeNativeOpen() {
    if (!N || !owner) return;
    const generation=epoch;
    try { if ((await N.takeOpen()).open && generation===epoch) open(); } catch { /* No pending system notification. */ }
  }
  $('trigger').addEventListener('click', open); $('nudge-open').addEventListener('click', open);
  $('close').addEventListener('click',close);
  $('dialog').addEventListener('cancel',event => { event.preventDefault(); close(); });
  $('dialog').addEventListener('close', () => {
    if ($('dialog').open) return;
    M.cancel($('dialog')); render();
    if (restoreFocus && owner && identity() === owner) {
      const target = dialogOpener && document.contains(dialogOpener) && !dialogOpener.disabled && !dialogOpener.hidden ? dialogOpener : $('trigger');
      target.focus({preventScroll:true});
    }
    restoreFocus = false;
  });
  $('toggle').addEventListener('click', async () => {
    if (busy || permissionBusy || !sync()) return;
    if (!data.running) { $('form').requestSubmit(); return; }
    const generation = epoch;
    busy = true; render();
    const ok = await transaction((s,now)=>C.change(s,{type:'pause'},now));
    if (ok && generation===epoch) await syncNative({force:true});
    if (generation===epoch) { busy=false; $('save-status').textContent=''; render(); }
  });
  $('form').addEventListener('input',draftChanged);
  $('add-period').addEventListener('click', () => {
    if (busy || extraDraft.length>=C.MAX_PERIODS-1) return;
    extraDraft.push({start:'',end:''});
    renderExtraPeriods(); draftChanged();
    $('extra-periods').querySelector(`[data-gr-period="${extraDraft.length-1}"][data-gr-limit="start"]`)?.focus();
  });
  $('work-preset').addEventListener('click', () => {
    const [first,...rest]=C.workPeriods;
    $('window-start').value=first.start; $('window-end').value=first.end;
    extraDraft=rest.map(span=>({...span}));
    renderExtraPeriods(); draftChanged();
  });
  $('form').addEventListener('click', e => {
    const b=e.target.closest('[data-gr-remove-period]');
    if (!b || busy) return;
    extraDraft.splice(Number(b.dataset.grRemovePeriod),1);
    renderExtraPeriods(); draftChanged(); $('add-period').focus();
  });
  $('form').addEventListener('submit', async e => {
    e.preventDefault(); if (busy || !sync()) return;
    let value;
    try {
      value=settings(); C.validateSettings(value);
      if(N && value.window.enabled && !C.periods(value.window).some(span=>
        (C.minutes(span.end)-C.minutes(span.start)+1440)%1440 >= value.channels.move.minutes))
        throw Error('提醒间隔超过了所有时段的长度');
    }
    catch(e) { error(e.message); $('save-status').textContent=e.message; return; }
    const revision = editingRevision, generation = epoch; busy = true; render();
    const starting = !data.running;
    const ok = await transaction((s,now)=>{
      const saved = C.change(s,{type:'settings',settings:value,configRevision:revision},now);
      return starting ? C.change(saved,{type:'start'},now) : saved;
    },{start:starting});
    if (generation !== epoch) return;
    if (ok) {
      formFromData();
      $('save-status').textContent = '';
      await syncNative({force:true});
      if (generation===epoch && N && data.running && !nativeInfo?.permitted) await allowPhoneNotifications();
    }
    if (generation === epoch) { busy=false; render(); }
  });
  $('reload').addEventListener('click', () => {
    if (!sync()) return;
    try { data = read(owner); formFromData(); error(); $('save-status').textContent = '已载入最新设置。'; render(); } catch(e) { error(e.message); }
  });
  async function allowPhoneNotifications(openSettings = false) {
    if (!sync() || permissionBusy) return false;
    if (nativeInfo?.permitted) return true;
    const generation=epoch;
    permissionBusy=true; render();
    try {
      const info=await N.requestNotifications();
      if (generation!==epoch) return false;
      nativeInfo=info;
      if (info.permitted) await syncNative({force:true});
      else if (openSettings) await N.notificationSettings();
      return info.permitted && generation===epoch;
    } catch { if (generation===epoch) error('暂时无法获取通知权限。'); }
    finally { if (generation===epoch) { permissionBusy=false; render(); } }
    return false;
  }
  $('notifications').addEventListener('click', async () => {
    if (N) { await allowPhoneNotifications(true); return; }
    if (!sync() || busy || permissionBusy || !systemAvailable()) return;
    if (dirty) { error('请先保存或还原设置。'); return; }
    const generation = epoch, want = !data.notifications; permissionBusy = true; render();
    try {
      const permission = !want || Notification.permission==='granted' ? Notification.permission : await Notification.requestPermission();
      if (generation !== epoch || !sync()) return;
      if (want && permission !== 'granted') { error('未获得系统通知权限，仍会保留网页内提醒。'); return; }
      await transaction((s,now)=>C.change(s,{type:'settings',settings:{...s,notifications:want},configRevision:s.configRevision},now));
    } catch { if (generation === epoch) error('暂时无法更改系统通知。'); }
    finally { if (generation === epoch) { permissionBusy = false; render(); } }
  });
  if (N) {
    $('phone-test').addEventListener('click', async () => {
      if (testing || !sync() || !nativeInfo?.permitted) return;
      const generation = epoch;
      testing = true; render();
      try {
        const result = await N.test();
        if (generation === epoch) nativeInfo = result;
      } catch (e) { if (generation === epoch) error(e.message); }
      finally { testing = false; render(); }
    });
    $('phone-channel').addEventListener('click', () => N.notificationSettings().catch(e=>error(e.message)));
    $('phone-background').addEventListener('click', () => N.appSettings().catch(e=>error(e.message)));
    $('exact-settings').addEventListener('click', async () => {
      try { await N.exactSettings(); } catch (e) { error(e.message); }
    });
    N.addListener('opened',consumeNativeOpen).catch(()=>{});
  }
  $('reset').addEventListener('click', async () => {
    if (!sync() || busy || !confirm('仅清除此账号在当前浏览器中的提醒设置和最近 7 天确认记录，并停止提醒。此操作无法撤销；不影响服务器其他数据。继续吗？')) return;
    const id = owner, generation = epoch;
    try {
      const run = () => { if (id !== identity() || generation !== epoch) return; localStorage.removeItem(key(id)); localStorage.removeItem(key(id)+'.stopped'); };
      if (locks) await navigator.locks.request(key(id),run); else run();
      if (generation !== epoch) return;
      syncNative({stop:true});
      storageError = false; data = C.fresh(defaults); formFromData(); closeNotifications(); error(); render(); $('save-status').textContent = '本机提醒数据已清除，提醒已停止。';
    } catch { error('浏览器不允许清除本机存储，请检查网站权限。'); }
  });
  document.getElementById('logout').addEventListener('click',signedOut,true);
  document.addEventListener('daynest:account-ready', () => { sync(); tick(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) foreground(); render(); tick(); });
  function foreground() { if (N && owner) { syncNative({force:true}); consumeNativeOpen(); } }
  window.addEventListener('focus', () => { foreground(); render(); tick(); });
  window.addEventListener('daynest:mobile-resume', foreground);
  window.addEventListener('storage', e => {
    if (e.key === 'studyflow.token') { sync(); tick(); return; }
    if (owner && (e.key === null || e.key === key(owner) || e.key === key(owner)+'.stopped')) {
      try { data = read(owner); if (storageError) error(); storageError = false; if (!dirty) formFromData(); closeNotifications(); render(); } catch { storageError = true; error('其他窗口中的提醒数据不可读取，提醒已停止。原数据未覆盖。'); render(); }
    }
  });
  new MutationObserver(() => { sync(); }).observe(app,{attributes:true,attributeFilter:['class']});
  $('capability').textContent = N ? '' : locks ? '仅在网页打开时提醒' : '仅支持前台提醒';
  formFromData(); sync(); render(); tick(); window.setInterval(tick,1000);
})();
