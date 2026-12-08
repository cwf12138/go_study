(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const shelf = $('#trail-checkins-pane'), panel = $('#panel-timeline');
  const list = $('#trail-places-list'), listStatus = $('#trail-places-status'), filter = shelf.querySelector('.trail-place-filter');
  const search = $('#trail-place-search'), sort = $('#trail-place-sort'), retry = $('#trail-places-retry');
  const auth = () => localStorage.getItem('studyflow.token');
  const offset = () => -new Date().getTimezoneOffset();
  const today = () => {
    const day = new Date();
    return `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
  };
  const escape = value => String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const icon = name => window.DaynestIcons?.markup(name) || '';
  const visitID = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
  const deleting = new Set();
  let rows = [], groups = new Map(), request, focusedVisit, loadedToken;

  function renderPlaces() {
    const open = new Set([...list.querySelectorAll('details[open]')].map(node=>node.dataset.place));
    groups = new Map();
    const ordered = [...rows].sort((a,b)=>b.date.localeCompare(a.date));
    for (const visit of ordered) {
      const key = encodeURIComponent(visit.place_key);
      if (!groups.has(key)) groups.set(key,{key,latest:visit,location:null,visits:[]});
      const group = groups.get(key);
      group.location ??= visit.location || null;
      group.visits.push(visit);
      if (visit.id===focusedVisit) open.add(key);
    }
    filter.hidden = !groups.size;
    document.dispatchEvent(new CustomEvent('daynest:footprint-summary', {detail:{kind:'checkin',places:groups.size,visits:rows.length}}));
    const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const visible = [...groups.values()].filter(group=>{
      const text = group.visits.map(visit=>[visit.title,visit.city,visit.notes].join(' ')).join(' ').toLowerCase();
      return terms.every(term=>text.includes(term));
    });
    if (sort.value==='visits') visible.sort((a,b)=>b.visits.length-a.visits.length);
    list.innerHTML = visible.length ? visible.map(group=>renderPlace(group,open.has(group.key))).join('') :
      groups.size ? '<p class="trail-places-empty">没有找到匹配的地点。</p>' :
        `<div class="trail-empty"><span class="trail-empty-mark">${icon('map-pin-plus')}</span><strong>还没有打卡点</strong><p>打卡后，地点和到访日期会显示在这里。</p></div>`;
    if (focusedVisit) {
      const visit = list.querySelector(`[data-visit-id="${CSS.escape(focusedVisit)}"]`);
      visit?.scrollIntoView({block:'nearest'});
      visit?.focus({preventScroll:true});
      focusedVisit = null;
    }
  }

  function renderPlace(group,open) {
    const {latest,location,visits,key} = group;
    const title = window.DaynestQuickVisit?.displayTitle(latest.title) ?? latest.title;
    const href = mapURL(title,latest.city,location);
    return `<details class="trail-place-card" data-place="${escape(key)}"${open?' open':''}>
      <summary><span class="trail-place-mark">${icon('map-pin')}</span><span class="trail-place-name"><strong>${escape(title)}</strong><small>${escape([latest.city,latest.date].filter(Boolean).join(' · '))}</small></span><span class="trail-place-count">${visits.length} 次 ${icon('chevron-right')}</span></summary>
      <div class="trail-place-actions"><a class="trail-action" href="${escape(href)}" target="_blank" rel="noopener noreferrer" data-place-map>${icon('external-link')}在高德查看</a><button class="trail-action" type="button" data-place-revisit>${icon('plus')}再记一次</button></div>
      <ul>${visits.map(visit=>`<li data-visit-id="${escape(visit.id)}" class="trail-visit-row" tabindex="-1"><div><time datetime="${escape(visit.date)}">${escape(visit.date)}</time>${visit.notes?`<p>${escape(visit.notes)}</p>`:''}</div><button class="trail-action trail-action-more" type="button" aria-haspopup="dialog" aria-label="${escape(visit.date)} 到访的更多操作" data-visit-more>${icon('ellipsis')}</button></li>`).join('')}</ul>
    </details>`;
  }

  async function loadPlaces(visitID) {
    const token = auth();
    if (!token || shelf.hidden) { loadedToken = null; return; }
    const job = request = {};
    focusedVisit = visitID;
    listStatus.textContent = '正在读取到访记录…';
    retry.hidden = true;
    if (!rows.length) list.replaceChildren();
    try {
      const result = await writeCheckin('/api/v1/timeline/checkins','GET',token);
      if (request!==job || token!==auth() || shelf.hidden) return;
      rows = result;
      loadedToken = token;
      listStatus.textContent = '';
      renderPlaces();
    } catch(error) {
      if (request!==job || token!==auth() || shelf.hidden) return;
      listStatus.textContent = error.name==='AbortError'?'读取超时，可重试。':error.message;
      retry.hidden = false;
    }
  }

  function loadVisible() {
    if (!shelf.hidden && panel.classList.contains('active') && auth()!==loadedToken) loadPlaces();
  }
  new MutationObserver(loadVisible).observe(panel,{attributes:true,attributeFilter:['class']});
  document.addEventListener('daynest:account-ready',loadVisible);
  document.addEventListener('daynest:footprint-tab',loadVisible);
  loadVisible();
  $('#trail-list').addEventListener('click',event=>{
    const source = event.target.closest('[data-trail-visit]');
    if (!source) return;
    search.value='';
    if (shelf.hidden) $('#trail-open-checkins')?.click();
    loadPlaces(source.dataset.trailVisit);
  });
  retry.addEventListener('click',()=>loadPlaces());
  search.addEventListener('input',renderPlaces);
  sort.addEventListener('change',renderPlaces);
  document.addEventListener('daynest:account-leaving',()=>{
    loadedToken = request = null; rows = []; groups.clear(); list.replaceChildren();
    listStatus.textContent=''; retry.hidden=true;
    search.value=''; sort.value='recent'; filter.open=false; filter.hidden=true;
    if (dialog.open) dialog.close();
    draft = null;
  });

  list.addEventListener('click',event=>{
    const card = event.target.closest('[data-place]');
    const group = card && groups.get(card.dataset.place);
    if (!group) return;
    const map = event.target.closest('[data-place-map]');
    if (map) {openNativeMap(event,map.href,{title:group.latest.title,location:group.location});return;}
    if (event.target.closest('[data-place-revisit]')) {
      startCheckin({...group.latest,location:group.location},false);
      return;
    }
    const button = event.target.closest('[data-visit-more]');
    const item = button?.closest('[data-visit-id]');
    const visit = item && group.visits.find(row=>row.id===item.dataset.visitId);
    if (!visit || deleting.has(visit.id)) return;
    window.DaynestVisitActions.open(window.DaynestQuickVisit.displayTitle(visit.title), {
      edit:()=>startCheckin(visit,true), delete:()=>removeVisit(visit,button)
    });
  });

  async function removeVisit(visit,button) {
    if (deleting.has(visit.id) || !window.confirm('删除这条到访记录？')) return;
    const token = auth();
    deleting.add(visit.id);
    button.disabled = true;
    try {
      await writeCheckin(`/api/v1/timeline/checkins/${encodeURIComponent(visit.id)}`,'DELETE',token);
      if (token!==auth()) return;
      request = null;
      rows = rows.filter(row=>row.id!==visit.id);
      renderPlaces();
      listStatus.textContent = '';
      document.dispatchEvent(new Event('daynest:checkins-changed'));
      window.DaynestUI?.notify('到访记录已删除。');
    } catch(error) {
      if (token===auth()) window.DaynestUI?.notify(error.message||'删除失败，请重试。','error');
    } finally {deleting.delete(visit.id);button.disabled=false;}
  }

  function mapURL(name,city,location) {
    const params=new URLSearchParams({src:'Daynest',callnative:'1'});
    if(location){
      params.set('position',`${location.lng},${location.lat}`);
      params.set('name',name);
      params.set('coordinate',location.coordinate==='wgs84'?'wgs84':'gaode');
    }else{
      params.set('keyword',name);
      if(city)params.set('city',city);
    }
    return `https://uri.amap.com/${location?'marker':'search'}?${params}`;
  }

  const dialog=$('#trail-checkin-dialog'),form=$('#trail-checkin-form');
  const placeName=$('#trail-checkin-name'),city=$('#trail-checkin-city'),date=$('#trail-checkin-date');
  const notes=$('#trail-checkin-notes'),coordinates=$('#trail-checkin-coordinates'),pin=$('#trail-checkin-pin');
  const searchLink=$('#trail-checkin-search'),picker=$('#trail-checkin-pick');
  const formStatus=$('#trail-checkin-status');
  let draft;

  function parsePoint(raw){
    const text=raw.trim();
    if(!text)return null;
    let pair=text,coordinate='gcj02';
    if(text.startsWith('https://')){
      let url;
      try{url=new URL(text)}catch{}
      if(url?.origin!=='https://uri.amap.com'||url.pathname!=='/marker')throw Error('请粘贴高德地图的标记链接，或输入经度和纬度。');
      pair=url.searchParams.get('position')||'';
      if(url.searchParams.get('coordinate')==='wgs84')coordinate='wgs84';
    }
    const parts=pair.split(/[,，]/).map(part=>part.trim());
    if(parts.length!==2||!parts.every(value=>/^-?\d+(\.\d+)?$/.test(value)))throw Error('请输入有效坐标，格式为「经度,纬度」。');
    const [lng,lat]=parts.map(Number);
    if(Math.abs(lng)>180||Math.abs(lat)>90)throw Error('经度或纬度超出范围。');
    return {lng,lat,coordinate};
  }

  function syncSearchLink(){
    searchLink.href=placeName.value.trim()?mapURL(placeName.value.trim(),city.value.trim()):'https://www.amap.com/';
  }

  function startCheckin(entry,editing=false){

    const id=editing?entry.id:visitID();
    draft={id,token:auth(),editing,busy:false};
    form.reset();
    $('#trail-checkin-title').textContent=editing?'编辑到访':'记录到访';
    placeName.value=entry?.title||'';
    city.value=entry?.city||'';
    date.max=today();date.value=editing?entry.date:today();
    notes.value=editing?entry.notes:'';
    coordinates.value=entry?.location?mapURL(entry.title,entry.city,entry.location):'';
    pin.open=Boolean(entry?.location);
    picker.hidden=!window.DaynestCheckinMap;
    formStatus.textContent='';
    syncSearchLink();
    dialog.showModal();
  }

  async function writeCheckin(path,method,token,body){
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),15000);
    try {
      const response=await fetch(path,{method,signal:abort.signal,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
      if(response.status===204)return null;
      const payload=await response.json().catch(()=>null);
      if(response.status===409)throw Error('这个地点当天已有到访。可以修改日期，或编辑已有记录。');
      if(!response.ok||!payload?.data)throw Error(payload?.error?.message||'操作失败，请稍后重试。');
      return payload.data;
    } finally {clearTimeout(timer)}
  }

  document.addEventListener('daynest:footprint-action',event=>{
    if(event.detail.kind!=='checkin'||!auth()||dialog.open)return;
    if(event.detail.action==='manual'){startCheckin();return;}
    const token=auth(), id=visitID();
    if (!token) return;
    window.DaynestQuickVisit.open({
      manual:()=>{if(token===auth())startCheckin()},
      async save(title, position) {
        if(token!==auth())throw Error('登录状态已变化，请重新打卡。');
        const {lat,lng,coordinate}=position;
        const saved=await writeCheckin('/api/v1/explore/checkin','POST',token,{
          id,title,place:Array.from(position.city||'').slice(0,60).join(''),date:today(),body:'',offset:offset(),location:{lat,lng,coordinate}
        });
        if(token!==auth()) return;
        search.value='';loadPlaces(saved.id);
        document.dispatchEvent(new Event('daynest:checkins-changed'));
        window.DaynestUI?.notify('当前位置已打卡。');
      }
    });
  });
  [placeName,city].forEach(field=>field.addEventListener('input',syncSearchLink));
  $('#trail-checkin-close').addEventListener('click',()=>{if(!draft?.busy)dialog.close()});
  dialog.addEventListener('cancel',event=>{if(draft?.busy)event.preventDefault()});
  dialog.addEventListener('close',()=>{if(!dialog.open){draft=null;form.reset()}});

  async function openNativeMap(event,url,item){
    if(!window.DaynestCheckinMap)return;
    event.preventDefault();
    try {
      if(item?.location)await window.DaynestCheckinMap.openPlace(item.location,item.title);
      else await window.DaynestCheckinMap.openLink(url);
    } catch(error){window.DaynestUI?.notify(error.message||'暂时无法打开高德地图。','error')}
  }
  searchLink.addEventListener('click',event=>openNativeMap(event,searchLink.href));
  pin.querySelector('[data-checkin-external]').addEventListener('click',event=>openNativeMap(event,event.currentTarget.href));

  picker.addEventListener('click',async()=>{
    const current=draft;
    if(!current||current.busy||picker.disabled)return;
    picker.disabled=true;
    formStatus.textContent='';
    try {
      const selected=coordinates.value.trim()?parsePoint(coordinates.value):null;
      const result=await window.DaynestCheckinMap.pick(selected,placeName.value.trim());
      if(draft!==current||result?.cancelled||result?.existing)return;
      if(!Number.isFinite(result?.lng)||!Number.isFinite(result?.lat))throw Error('高德地图没有返回有效位置。');
      coordinates.value=`${result.lng.toFixed(6)},${result.lat.toFixed(6)}`;
      pin.open=true;
      formStatus.textContent='已选定高德地图位置';
    } catch(error){
      if(draft===current)formStatus.textContent=error.code==='MISSING_AMAP_KEY'?'此安装包未配置内置高德选点，可打开高德坐标拾取器或按地点名称保存。':error.message;
    } finally {picker.disabled=false}
  });

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const current=draft;
    if(!current||current.busy||current.token!==auth())return;
    const title=placeName.value.trim();
    if(!title){formStatus.textContent='请输入地点名称。';return;}
    let location;
    try{location=parsePoint(coordinates.value)}catch(error){formStatus.textContent=error.message;return;}
    current.busy=true;
    for(const field of form.elements)field.disabled=true;
    formStatus.textContent='正在保存…';
    try {
      const path=current.editing?`/api/v1/timeline/checkins/${encodeURIComponent(current.id)}`:'/api/v1/explore/checkin';
      const saved=await writeCheckin(path,current.editing?'PUT':'POST',current.token,{id:current.id,title,place:city.value.trim(),date:date.value,body:notes.value.trim(),offset:offset(),location});
      if(current!==draft||current.token!==auth())return;
      dialog.close();
      search.value='';loadPlaces(saved.id);
      document.dispatchEvent(new Event('daynest:checkins-changed'));
      window.DaynestUI?.notify('到访已保存。');
    }catch(error){if(current===draft)formStatus.textContent=error.name==='AbortError'?'保存超时，可直接重试。':error.message;}
    finally{current.busy=false;for(const field of form.elements)field.disabled=false;}
  });

})();
