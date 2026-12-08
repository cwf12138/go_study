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
  const localKinds = {timeline:'我的足迹',checkin:'打卡点足迹',mall:'商场足迹'};
  const sources = {task:['circle-check','完成学习任务',''],todo:['clipboard-check','完成待办','todo'],focus:['timer','完成专注','focus'],book:['book-open','读完书籍','literature'],memo:['notebook-pen','历史备忘录','']};
  if (window.DaynestMobile?.native) {
    sources.todo = ['clipboard-check','历史待办',''];
    sources.focus = ['timer','历史专注',''];
  }
  const summaries = new Map();
  let view = 'timeline', remote = [], local = [], localFailed = false;
  let page = 0, pages = 0, loadedKey = '', controller, busy = false, failed = false;
  month.value = localDay(new Date()).slice(0,7);

  function renderSummary() {
    const summary = summaries.get(view);
    $('#trail-atlas-title').textContent = localKinds[view];
    $('#trail-atlas-counts').hidden = !summary;
    $('#trail-count-places').textContent = summary?.places ?? '';
    $('#trail-count-visits').textContent = summary?.visits ?? '';
  }

  function selectView(next, notify = true) {
    view = next;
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
    list.innerHTML = [...days].map(([day,rows])=>{
      const label = new Date(`${day}T12:00:00`).toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
      return `<section class="trail-day"><h4><time datetime="${escape(day)}">${escape(label)}</time></h4>${rows.join('')}</section>`;
    }).join('');
    const unavailable = localFailed && (!kind.value || kind.value==='mall');
    if (!entries.length && !busy && !failed && !unavailable) list.innerHTML = `<div class="trail-empty"><span class="trail-empty-mark">${icon('history')}</span><strong>没有符合条件的记录</strong><p>可以换一个月份或记录类型。</p></div>`;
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
  for (const field of [month,kind]) field.addEventListener('change',()=>load());
  more.addEventListener('click',()=>load({append:true}));
  document.addEventListener('daynest:footprint-summary', ({detail}) => {
    summaries.set(detail.kind,detail);
    if (detail.kind===view) renderSummary();
  });
  document.addEventListener('daynest:footprint-local',({detail})=>{
    local = detail.visits.map(visit=>({title:visit.name,day:visit.day,mall:visit}));
    localFailed = detail.failed;
    if (view==='timeline' && loadedKey) paint();
  });
  document.addEventListener('daynest:checkins-changed',()=>{loadedKey='';load({refresh:true});});
  function activate() {
    if (view!=='timeline' || !panel.classList.contains('active') || !auth()) return;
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
    if (sheet.open) sheet.close();
    selectView('timeline',false);
  });
  activate();
})();
