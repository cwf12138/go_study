(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const panel = $('#panel-timeline'), history = $('#trail-history');
  const tabs = [...panel.querySelectorAll('[data-trail-tab]')];
  let placeKind = 'checkin';

  function selectPlaceKind(kind, notify = true) {
    placeKind = kind;
    for (const tab of tabs) {
      const selected = tab.dataset.trailTab === kind;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    }
    if (notify) document.dispatchEvent(new CustomEvent('daynest:footprint-tab',{detail:kind}));
  }
  for (const [index,tab] of tabs.entries()) {
    tab.addEventListener('click',()=>selectPlaceKind(tab.dataset.trailTab));
    tab.addEventListener('keydown',event=>{
      const target = {ArrowLeft:tabs[(index+tabs.length-1)%tabs.length],ArrowRight:tabs[(index+1)%tabs.length],Home:tabs[0],End:tabs.at(-1)}[event.key];
      if (!target) return;
      event.preventDefault();
      target.click(); target.focus();
    });
  }
  const checkinPane = $('#trail-checkins-pane');
  if (tabs.length) {
    checkinPane.setAttribute('role','tabpanel');
    checkinPane.setAttribute('aria-labelledby','trail-open-checkins');
  }
  for (const [id,action] of [['#trail-quick-checkin','locate'],['#trail-add-checkin','manual']]) {
    $(id).addEventListener('click',()=>document.dispatchEvent(new CustomEvent('daynest:footprint-action',{detail:{kind:placeKind,action}})));
  }
  const monthInput = $('#trail-month'), kindInput = $('#trail-kind');
  const kinds = {task:['✓','完成学习任务',''],todo:['☑','完成待办','todo'],focus:['◷','完成专注','focus'],book:['阅','读完书籍','literature'],memo:['▤','历史备忘录','']};
  if (window.DaynestMobile?.native) {
    kinds.todo = ['☑','历史待办',''];
    kinds.focus = ['◷','历史专注',''];
  }
  let page = 1, pages = 0, controller;
  const month = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  };
  const escape = value => String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const auth = () => localStorage.getItem('studyflow.token');
  monthInput.value = month();

  function renderItem(item) {
    if (item.kind==='checkin' && item.checkin) {
      const visit = item.checkin;
      return `<article class="trail-item"><span class="trail-icon" aria-hidden="true">⌖</span><div><small>打卡点${visit.city?' · '+escape(visit.city):''}</small><h4>${escape(item.title)}</h4><time datetime="${escape(visit.date)}">${escape(visit.date)}</time></div><button class="quiet" type="button" data-trail-visit="${escape(visit.id)}">查看到访</button></article>`;
    }
    if (!Object.hasOwn(kinds,item.kind)) return '';
    const [icon,label,target] = kinds[item.kind];
    const date = new Date(item.at).toLocaleString('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'});
    return `<article class="trail-item"><span class="trail-icon" aria-hidden="true">${icon}</span><div><small>${label}${item.minutes?' · '+item.minutes+' 分钟':''}</small><h4>${escape(item.title)}</h4><time datetime="${escape(item.at)}">${escape(date)}</time></div>${target?'<button class="quiet" type="button" data-goto="'+target+'">前往模块 →</button>':''}</article>`;
  }

  async function load() {
    const token = auth();
    if (!token || !history.open) return;
    controller?.abort();
    const request = controller = new AbortController(), timer = setTimeout(()=>request.abort(),25000);
    const isCurrent = () => request===controller && token===auth();
    $('#trail-status').textContent = '正在加载记录…';
    $('#trail-prev').disabled = $('#trail-next').disabled = true;
    $('#trail-list').replaceChildren();
    try {
      const query = new URLSearchParams({month:monthInput.value,kind:kindInput.value,offset:-new Date().getTimezoneOffset(),page});
      const response = await fetch('/api/v1/timeline?'+query,{signal:request.signal,headers:{Authorization:'Bearer '+token}});
      const payload = await response.json();
      if (!response.ok) throw Error(payload.error?.message||'加载失败，请重试。');
      if (!isCurrent()) return;
      const data = payload.data;
      pages = data.pages;
      if (page>1 && page>pages) {page=Math.max(1,pages);load();return;}
      $('#trail-total').textContent = data.total;
      $('#trail-days').textContent = data.active_days;
      if ($('#trail-minutes')) $('#trail-minutes').textContent = data.focus_minutes;
      $('#trail-status').textContent = data.total?'':'当前筛选下没有记录。';
      $('#trail-page').textContent = `第 ${page} / ${Math.max(1,pages)} 页`;
      $('#trail-list').innerHTML = data.items.map(renderItem).join('');
      $('#trail-prev').disabled = page<=1;
      $('#trail-next').disabled = page>=pages;
    } catch (error) {
      if (isCurrent()) $('#trail-status').textContent = error.name==='AbortError'?'加载超时，请重试。':error.message;
    } finally {clearTimeout(timer);}
  }

  $('#trail-filter').addEventListener('submit',event=>{event.preventDefault();page=1;load();});
  $('#trail-today').addEventListener('click',()=>{
    monthInput.value=month();page=1;
    if(history.open)load();
    else history.open=true;
  });
  $('#trail-prev').addEventListener('click',()=>{if(page>1){page--;load();}});
  $('#trail-next').addEventListener('click',()=>{if(page<pages){page++;load();}});
  history.addEventListener('toggle',()=>{if(history.open)load();});
  document.addEventListener('daynest:checkins-changed',load);
  new MutationObserver(()=>{if(panel.classList.contains('active')&&history.open)load();}).observe(panel,{attributes:true,attributeFilter:['class']});
  document.addEventListener('daynest:account-leaving',()=>{
    selectPlaceKind('checkin',false);
    controller?.abort();controller=null;page=1;history.open=false;
    monthInput.value=month();kindInput.value='';
    $('#trail-list').replaceChildren();
  });
  if(panel.classList.contains('active')&&history.open)load();
})();
