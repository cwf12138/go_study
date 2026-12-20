(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const panel = $('#panel-timeline');
  const history = $('#trail-history'), list = $('#trail-list'), status = $('#trail-status');
  const tabs = [...panel.querySelectorAll('[data-trail-tab]')];
  const month = $('#trail-month'), kind = $('#trail-kind'), more = $('#trail-next');
  const icon = name => window.DaynestIcons?.markup(name) || '';
  const escape = value => String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const localDay = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const auth = () => localStorage.getItem('studyflow.token');
  const localKinds = {visited:'去过的地方',timeline:'我的足迹',checkin:'打卡点足迹',mall:'商场足迹'};
  const sources = {task:['circle-check','完成学习任务',''],todo:['clipboard-check','完成待办','todo'],focus:['timer','完成专注','focus'],book:['book-open','读完书籍','literature'],memo:['notebook-pen','历史备忘录','']};
  if (window.DaynestMobile?.native) {
    sources.todo = ['clipboard-check','历史待办',''];
    sources.focus = ['timer','历史专注',''];
  }
  const summaries = new Map();
  let view = 'visited', remote = [], local = [], localFailed = false;
  let page = 0, pages = 0, loadedKey = '', controller, busy = false, failed = false;
  month.value = localDay(new Date()).slice(0,7);
  const currentMonth = () => localDay(new Date()).slice(0,7);
  function changeMonth(step) {
    if (!step || !month.value) month.value = currentMonth();
    else if (step < 0) month.stepDown();
    else month.stepUp();
    load();
  }
  $('#trail-prev-month').onclick = () => changeMonth(-1);
  $('#trail-next-month').onclick = () => changeMonth(1);
  $('#trail-current-month').onclick = () => changeMonth(0);

  const search = $('#visited-search'), visitedList = $('#visited-list');
  let checkins = [], placesReady = false, placesFailed = false;
  let mallsReady = !$('#mall-open');
  const journal = window.DaynestInstallPlaces?.({panel,selectView,icon,escape,localDay});
  function paintVisited() {
    const groups = new Map();
    const entries = [...checkins,...local].sort((a,b)=>b.day.localeCompare(a.day));
    for (const item of entries) {
      const key = item.mall ? 'mall:'+item.mall.mallKey : 'place:'+item.checkin.place_key;
      if (!groups.has(key)) groups.set(key,{item,count:0,days:[]});
      groups.get(key).days.push(item.day);
      groups.get(key).count++;
    }
    const pending = !mallsReady || !placesReady;
    const failedSource = [placesFailed && '打卡点', localFailed && '商场'].filter(Boolean).join('和');
    if (!pending && !failedSource) summaries.set('visited',{places:groups.size, visits:entries.length});
    else summaries.delete('visited');
    if (view==='visited') renderSummary();
    if (journal) return journal.render([...groups.values()],pending,failedSource,mallsReady&&!localFailed);
    $('#visited-status').textContent = failedSource ? failedSource+'记录未能更新，点对应标签重试。' : pending ? '正在读取足迹…' : '';
    search.hidden = !groups.size && !search.value;
    const term = search.value.trim().toLowerCase();
    const result = [];
    const today = localDay(new Date());
    for (const {item,count} of groups.values()) {
      const visit = item.mall || item.checkin;
      const category = item.mall ? '商场' : '打卡点';
      if (![item.title,visit.city,category].join(' ').toLowerCase().includes(term)) continue;
      const title = window.DaynestQuickVisit.displayTitle(item.title);
      const caption = [category,visit.city,item.day===today?'今天':item.day].filter(Boolean).join(' · ');
      result.push(`<button type="button" class="trail-chronology-row" data-trail-${item.mall?'mall-':''}visit="${escape(visit.id)}">
        <span class="trail-place-mark ${item.mall?'trail-mall-mark':''}">${icon(item.mall?'shopping-bag':'map-pin')}</span>
        <span class="trail-place-name"><strong>${escape(title)}</strong><small>${escape(caption)}</small></span>
        <span class="trail-place-count">${count} 次 ${icon('chevron-right')}</span></button>`);
    }
    visitedList.innerHTML = result.join('') || (pending || failedSource ? '' : term ?
      '<p class="trail-places-empty">没有匹配的地点，试试其他名称或城市。</p>' :
      '<div class="trail-empty"><span class="trail-empty-mark">'+icon('map-pin-plus')+'</span><strong>记下第一站</strong></div>');
  }
  search.addEventListener('input',paintVisited);
  document.addEventListener('daynest:visit-saved',()=>{
    search.value='';
    paintVisited();
  });
  document.addEventListener('daynest:footprint-places',({detail})=>{
    placesReady = true;
    placesFailed = detail.failed;
    checkins = detail.rows.map(checkin=>({title:checkin.title,day:checkin.date,checkin}));
    paintVisited();
  });

  function renderSummary() {
    const summary = summaries.get(view);
    $('#trail-atlas-title').textContent = localKinds[view];
    $('#trail-atlas-counts').hidden = !summary;
    $('#trail-count-places').textContent = summary?.places ?? '';
    $('#trail-count-visits').textContent = summary?.visits ?? '';
  }

  function selectView(next, notify = true) {
    view = next;
    journal?.show(next);
    renderSummary();
    for (const tab of tabs) {
      const selected = tab.dataset.trailTab === next;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    }
    if (notify) {
      document.dispatchEvent(new CustomEvent('daynest:footprint-tab',{detail:next}));
      if (next === 'timeline') load();
    }
  }

  for (const [index,tab] of tabs.entries()) {
    tab.addEventListener('click',()=>selectView(tab.dataset.trailTab));
    tab.addEventListener('keydown',event=>{
      const target = {ArrowLeft:tabs[(index+tabs.length-1)%tabs.length],ArrowRight:tabs[(index+1)%tabs.length],Home:tabs[0],End:tabs.at(-1)}[event.key];
      if (!target) return;
      event.preventDefault();
      target.click(); target.focus();
    });
  }
  for (const [id,action] of [['#trail-quick-checkin','locate'],['#trail-add-checkin','manual']]) {
    $(id).addEventListener('click',()=>document.dispatchEvent(new CustomEvent('daynest:footprint-action',{detail:{kind:view==='mall'?'mall':'checkin',action}})));
  }

  const sheet = $('#trail-visit-actions');
  let visitActions;
  window.DaynestVisitActions = {
    open(title, actions) {
      if (sheet.open) return;
      visitActions = actions;
      $('#trail-visit-actions-title').textContent = title;
      sheet.showModal();
    }
  };
  sheet.querySelector('header button').addEventListener('click',()=>sheet.close());
  sheet.addEventListener('click',event=>{ if (event.target===sheet) sheet.close(); });
  for (const action of ['edit','delete']) sheet.querySelector(`[data-record-${action}]`).addEventListener('click',()=>{
    const run = visitActions?.[action];
    sheet.close();
    run?.();
  });
  sheet.addEventListener('close',()=>{ if (!sheet.open) visitActions = null; });

  function renderRow(item) {
    const visit = item.checkin || item.mall;
    const title = window.DaynestQuickVisit?.displayTitle(item.title) ?? item.title;
    let marker, category, action = '';
    if (visit) {
      marker = item.mall ? 'shopping-bag' : 'map-pin';
      category = `${item.mall?'商场':'打卡点'}${visit.city ? ` · ${visit.city}` : ''}`;
      action = `data-trail-${item.mall?'mall-':''}visit="${escape(visit.id)}"`;
    } else {
      const source = sources[item.kind];
      if (!source) return '';
      [marker,category] = source;
      const time = new Date(item.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
      category += ` · ${time}${item.minutes ? ` · ${item.minutes} 分钟` : ''}`;
      if (source[2]) action = `data-goto="${source[2]}"`;
    }
    const content = `<span class="trail-place-mark ${item.mall?'trail-mall-mark':''}">${icon(marker)}</span><span class="trail-place-name"><strong>${escape(title)}</strong><small>${escape(category)}</small></span>`;
    return action ? `<button type="button" class="trail-chronology-row" ${action}>${content}${icon('chevron-right')}</button>` : `<div class="trail-chronology-row">${content}</div>`;
  }

  function paint() {
    const cutoff = page < pages ? remote.at(-1)?.day : null;
    const showLocal = (!kind.value || kind.value==='mall') && (!busy || page>0);
    const localVisible = showLocal ? local.filter(item=>item.day.startsWith(month.value+'-') && (!cutoff || item.day>=cutoff)) : [];
    const entries = [...remote, ...localVisible].sort((a,b)=>b.day.localeCompare(a.day));
    const days = new Map();
    for (const item of entries) {
      if (!days.has(item.day)) days.set(item.day, []);
      days.get(item.day).push(renderRow(item));
    }
    const folded = new Set([...list.querySelectorAll('.trail-day:not([open]) time')].map(time=>time.dateTime));
    const unavailable = localFailed && (!kind.value || kind.value==='mall');
    const partial = page < pages || failed || unavailable;
    $('#trail-total').textContent = entries.length
      ? `${partial?'已显示 ':''}${days.size} 天 · ${entries.length} 条`
      : busy || partial ? '' : '暂无记录';
    const today = localDay(new Date());
    list.innerHTML = [...days].map(([day,rows])=>{
      const label = new Date(`${day}T12:00:00`).toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
      return `<details class="trail-day" ${folded.has(day)?'':'open'}><summary><time datetime="${escape(day)}">${day===today?'今天 · ':''}${escape(label)}</time><span>${rows.length} 条</span>${icon('chevron-down')}</summary>${rows.join('')}</details>`;
    }).join('');
    if (!entries.length && !busy && !failed && !unavailable) list.innerHTML = `<div class="trail-empty"><span class="trail-empty-mark">${icon('history')}</span><strong>没有符合条件的记录</strong></div>`;
    status.textContent = busy ? '正在读取足迹…' : failed ? '读取时间线失败，请重试。' : unavailable ? '商场记录暂未读取。重新打开商场标签可重试。' : '';
    more.hidden = !failed && page >= pages;
    more.disabled = busy;
    more.textContent = failed ? '重试' : '加载更多';
  }

  async function load({append=false,refresh=false}={}) {
    const token = auth();
    if (!token || history.hidden || !month.value || !panel.classList.contains('active')) return;
    const key = `${token}|${month.value}|${kind.value}`;
    if (!append && !refresh && loadedKey===key) return;
    if (append && (busy || (page>=pages && !failed))) return;
    controller?.abort();
    controller = null;
    if (!append) { remote = []; page = pages = 0; }
    loadedKey = key;
    failed = false;
    if (kind.value==='mall') { busy=false; paint(); return; }
    const request = controller = new AbortController();
    const timeout = setTimeout(()=>request.abort(),25000);
    const current = () => request===controller && token===auth();
    const next = page + 1;
    busy = true;
    paint();
    try {
      const query = new URLSearchParams({month:month.value,kind:kind.value,offset:-new Date().getTimezoneOffset(),page:next});
      const response = await fetch('/api/v1/timeline?'+query,{signal:request.signal,headers:{Authorization:'Bearer '+token}});
      const payload = await response.json();
      if (!response.ok) throw Error('Timeline request failed');
      if (!current()) return;
      const data = payload.data;
      remote.push(...data.items.map(item=>({...item,day:item.checkin?.date || localDay(new Date(item.at))})));
      pages = data.pages;
      page = next;
    } catch {
      if (current()) failed = true;
    } finally {
      clearTimeout(timeout);
      if (current()) { busy = false; paint(); }
    }
  }

  $('#trail-filter').addEventListener('submit',event=>{event.preventDefault();load();});
  for (const field of [month,kind]) field.addEventListener('change',()=>{
    if (!month.value) month.value = currentMonth();
    load();
  });
  more.addEventListener('click',()=>load({append:true}));
  document.addEventListener('daynest:footprint-summary', ({detail}) => {
    summaries.set(detail.kind,detail);
    if (detail.kind===view) renderSummary();
  });
  document.addEventListener('daynest:footprint-local',({detail})=>{
    local = detail.visits.map(visit=>({title:visit.name,day:visit.day,mall:visit}));
    localFailed = detail.failed;
    mallsReady = true;
    paintVisited();
    if (view==='timeline' && loadedKey) paint();
  });
  document.addEventListener('daynest:checkins-changed',()=>{loadedKey='';load({refresh:true});});
  function activate() {
    if (!['visited','timeline'].includes(view) || !panel.classList.contains('active') || !auth()) return;
    document.dispatchEvent(new CustomEvent('daynest:footprint-tab',{detail:view}));
    load();
  }
  document.addEventListener('daynest:account-ready',activate);
  new MutationObserver(activate).observe(panel,{attributes:true,attributeFilter:['class']});
  for (const event of ['daynest:account-leaving','daynest:auth-expired']) document.addEventListener(event,()=>{
    summaries.clear();
    controller?.abort(); controller=null;
    loadedKey=''; local=[]; remote=[]; page=pages=0; busy=failed=localFailed=false;
    month.value=localDay(new Date()).slice(0,7); kind.value='';
    list.replaceChildren(); status.textContent=''; more.hidden=true;
    $('#trail-total').textContent='';
    if (sheet.open) sheet.close();
    checkins=[]; placesReady=placesFailed=false; mallsReady=!$('#mall-open');
    search.value='';
    journal?.reset();
    selectView('visited',false);
    paintVisited();
  });
  activate();
})();
