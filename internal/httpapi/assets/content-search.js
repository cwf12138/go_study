(() => {
 'use strict';
 const $=id=>document.getElementById('content-search-'+id),dialog=$('dialog');if(!dialog)return;
 const sources={todos:{name:'待办清单',view:'todo',icon:'办'},calendar:{name:'个人日程',view:'calendar',icon:'历'},moods:{name:'心情日记',view:'moods',icon:'心'},fitness:{name:'运动日常',view:'fitness',icon:'动'}};
 const token=()=>localStorage.getItem('studyflow.token')||'',esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const state={owner:token(),selectedSources:new Set(Object.keys(sources)),items:[],counts:{},selected:0,page:1,pages:1,total:0,available:0,query:'',loading:false,seq:0,controller:null,timer:null,opener:null};
 let composing = false;
 const narrow = () => window.matchMedia?.('(max-width: 700px)').matches;
 function message(text,error=false){$('status').textContent=text;$('status').classList.toggle('content-search-error',error);}
 function cancel(){clearTimeout(state.timer);state.timer=null;state.seq++;state.controller?.abort();state.controller=null;state.loading=false;dialog.classList.remove('is-loading');}
 function clearResults(){state.items=[];state.counts={};state.selected=0;state.total=state.available=0;state.pages=1;$('results').innerHTML='';$('layout').hidden=true;$('retry').hidden=true;$('warnings').textContent='';$('summary').textContent='';$('copy-box').hidden=true;$('copy-text').value='';renderPreview();renderSources();pages();}
 function reset(){cancel();dialog.close();state.owner=token();state.query='';state.page=1;state.selectedSources=new Set(Object.keys(sources));state.opener=null;composing=false;$('input').value='';$('clear').hidden=true;$('from').value='';$('to').value='';$('archived').checked=false;$('sort').value='relevance';clearResults();message('');}
 function sync(){if(state.owner!==token())reset();return !!state.owner;}
 function highlight(value){const text=String(value??''),terms=state.query.trim().split(/\s+/).filter(Boolean).sort((a,b)=>b.length-a.length);if(!terms.length)return esc(text);const pattern=terms.map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');return text.split(new RegExp('('+pattern+')','giu')).map((part,i)=>i%2?'<mark>'+esc(part)+'</mark>':esc(part)).join('');}
 function renderSources(){
  const all=state.selectedSources.size===Object.keys(sources).length;
  const group=$('sources'), focused=document.activeElement?.dataset.searchSource;
  group.innerHTML=`<button type="button" data-search-source="all" aria-pressed="${all}">全部来源</button>`+Object.entries(sources).map(([key,s])=>`<button type="button" data-search-source="${key}" aria-pressed="${!all && state.selectedSources.has(key)}">${s.name}${Object.hasOwn(state.counts,key)?` <small>${state.counts[key]}</small>`:''}</button>`).join('');
  if(focused==='all' || Object.hasOwn(sources,focused)) group.querySelector(`[data-search-source="${focused}"]`)?.focus({preventScroll:true});
 }
 function pages(){$('page').textContent=`${state.page} / ${state.pages}`;$('prev').disabled=state.loading||state.page<=1;$('next').disabled=state.loading||state.page>=state.pages;$('pagination').hidden=!state.items.length||state.pages<=1;}
 function stateLabel(hit){return hit.archived?'已归档':({open:'待办',todo:'待办',in_progress:'进行中',done:'已完成',completed:'已完成',active:'活动中',paused:'已暂停',stopped:'提前结束',scheduled:'待开始',skipped:'已跳过',pending:'待办',cancelled:'已取消'})[hit.state]||hit.state;}
 function updated(hit){const date=new Date(hit.updated_at);return Number.isFinite(date.getTime())&&date.getFullYear()>1900?date.toLocaleString('zh-CN',{hour12:false}):'未知更新时间';}
 function renderList(){const items=state.items;$('layout').hidden=!items.length;$('results').innerHTML=items.map((hit,i)=>`<button type="button" class="content-search-result ${i===state.selected?'is-selected':''}" data-search-index="${i}"><span class="content-search-icon" aria-hidden="true">${sources[hit.source].icon}</span><span><strong>${highlight(hit.title)}</strong><small>${sources[hit.source].name} · ${esc(stateLabel(hit))} · ${esc(hit.match_field)}命中</small><span class="content-search-excerpt">${highlight(hit.snippet)}</span></span><span class="content-search-result-arrow" aria-hidden="true">›</span></button>`).join('');renderPreview();pages();}
 function renderPreview(){const hit=state.items[state.selected];$('open').hidden=$('copy').hidden=!hit;if(!hit){$('preview').innerHTML='';return;}$('preview').innerHTML=`<p class="content-search-eyebrow">${sources[hit.source].name} · ${esc(hit.match_field)}命中</p><h3>${highlight(hit.title)}</h3><p class="content-search-meta">更新于 ${esc(updated(hit))}${hit.date?'<br>关联日期 '+esc(hit.date):''}</p><div class="content-search-tags">${hit.tags.filter(Boolean).slice(0,12).map(t=>'<span>'+highlight(t)+'</span>').join('')}</div><h4>命中摘要</h4><p class="content-search-preview-body">${highlight(hit.snippet||'关键词命中标题或标签，未提供正文摘要。')}</p><p class="content-search-note">摘要最多约 180 字，不是完整记录。内容可能在搜索后被修改；打开原页面可查看当前版本。</p>`;$('open').textContent=({todos:'打开待办',calendar:'查看日程日期',moods:'查看当天日记',fitness:hit.date?'查看当天运动':'打开运动日常'})[hit.source];}
 function select(index){
  if(!Number.isInteger(index)||!state.items[index])return;
  const list=$('results');
  list.querySelector('.is-selected')?.classList.remove('is-selected');
  state.selected=index;
  const button=list.querySelector(`[data-search-index="${index}"]`);
  button?.classList.add('is-selected');
  button?.focus({preventScroll:true});
  button?.scrollIntoView({block:'nearest'});
  renderPreview();
 }
 function validHit(h){return !!h&&Object.hasOwn(sources,h.source)&&state.selectedSources.has(h.source)&&typeof h.id==='string'&&typeof h.title==='string'&&typeof h.snippet==='string'&&typeof h.state==='string'&&typeof h.date==='string'&&typeof h.archived==='boolean'&&Array.isArray(h.tags)&&h.tags.every(x=>typeof x==='string')&&typeof h.updated_at==='string'&&typeof h.match_field==='string'&&Number.isInteger(h.score);}
 function dateValid(d){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;}
 async function search(page=1){if(!sync()||!dialog.open||composing)return false;cancel();const query=$('input').value.trim();state.query=query;state.page=page;clearResults();if(!query){message('搜索待办、个人日程、心情和运动记录。');return false;}if([...query].length>80||query.split(/\s+/).length>8){message('关键词最多 80 字、8 个空格分隔的词。',true);return false;}if(!state.selectedSources.size){message('至少选择一种搜索来源。',true);return false;}const from=$('from').value,to=$('to').value;if(from&&!dateValid(from)||to&&!dateValid(to)||from&&to&&from>to){message('请检查更新时间范围。',true);return false;}
  const owner=state.owner,seq=state.seq,c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);state.controller=c;state.loading=true;dialog.classList.add('is-loading');pages();message('正在搜索…');$('retry').hidden=true;
  try{const response=await fetch('/api/v1/search',{method:'POST',headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json'},body:JSON.stringify({query,sources:[...state.selectedSources],from,to,include_archived:$('archived').checked,sort:$('sort').value,page,page_size:20}),signal:c.signal,cache:'no-store'});const out=await response.json().catch(()=>null);if(seq!==state.seq||owner!==token()||!dialog.open)return false;if(!response.ok)throw Error(out?.error?.message||`搜索失败（${response.status}），请确认已经重启新版 Go 服务。`);const data=out?.data;if(!data||!Array.isArray(data.items)||!data.items.every(validHit)||!Number.isInteger(data.total)||data.total<0||!Number.isInteger(data.available)||data.available<0||data.available>500||data.available>data.total||data.items.length>20||data.items.length>data.available||!Number.isInteger(data.page)||data.page<1||data.page>Math.max(1,Math.ceil(data.available/20))||data.page_size!==20||typeof data.truncated!=='boolean'||!Array.isArray(data.warnings)||!data.warnings.every(k=>Object.hasOwn(sources,k)&&state.selectedSources.has(k))||!data.counts||Object.entries(data.counts).some(([k,n])=>!Object.hasOwn(sources,k)||!state.selectedSources.has(k)||!Number.isInteger(n)||n<0))throw Error('搜索响应格式异常，未展示未验证内容。');state.items=data.items;state.counts=data.counts;state.page=data.page;state.pages=Math.max(1,Math.ceil(data.available/20));state.total=data.total;state.available=data.available;$('summary').textContent=`${data.total} 条匹配记录${data.truncated?' · 仅展示排名靠前的 500 条，请细化条件':''}`;$('warnings').textContent=data.warnings.length?'部分来源暂不可用：'+data.warnings.map(k=>sources[k].name).join('、')+'；以下结果不包含这些来源。':'';renderSources();renderList();message(data.items.length?'':'没有找到匹配记录。试试更短的关键词，或调整来源和日期。');return true;
  }catch(e){if(seq===state.seq&&owner===token()&&dialog.open){message(e.name==='AbortError'?'搜索超时，可缩小条件后重试。':e.message,true);$('retry').hidden=false;}return false;}finally{clearTimeout(timer);if(seq===state.seq&&owner===token()){state.loading=false;state.controller=null;dialog.classList.remove('is-loading');pages();}}
 }
 function queue(){
  if(!sync() || !dialog.open)return;
  $('clear').hidden = !$('input').value;
  cancel();clearResults();
  if(!$('input').value.trim()){message('搜索待办、个人日程、心情和运动记录。');return;}
  message('正在搜索…');state.timer=setTimeout(()=>search(1),260);
 }
 function open(query){if(!sync())return;const other=document.querySelector('dialog[open]');if(other&&other!==dialog)return;if(!dialog.open){state.opener=document.activeElement;dialog.showModal();}if(typeof query==='string')$('input').value=query.slice(0,80);$('clear').hidden=!$('input').value;$('input').focus();if($('input').value.trim())search(1);else queue();}
 function openHit(index=state.selected){
  if(!sync())return;
  const hit=state.items[index];if(!hit)return;
  state.opener=null;
  dialog.close();
  if(dateValid(hit.date)){
   if(hit.source==='calendar')window.dispatchEvent(new CustomEvent('daynest:calendar-date',{detail:{date:hit.date,reveal:true}}));
   if(hit.source==='fitness')window.dispatchEvent(new CustomEvent('daynest:fitness-date',{detail:{date:hit.date}}));
  }
  document.querySelector(`.nav-link[data-view="${sources[hit.source].view}"]`)?.click();
  document.getElementById('main-content')?.focus({preventScroll:true});
  if(hit.source==='todos')document.dispatchEvent(new CustomEvent('daynest:open-search-todo',{detail:{id:hit.id}}));
  if(hit.source==='moods' && dateValid(hit.date))document.dispatchEvent(new CustomEvent('daynest:open-search-mood',{detail:{date:hit.date}}));
 }
 $('trigger').addEventListener('click',()=>open());
 $('close').addEventListener('click',()=>dialog.close());
 $('clear').addEventListener('click',()=>{
  $('input').value=''; $('input').focus(); queue();
 });
 $('form').addEventListener('submit',event=>{
  event.preventDefault();
  if(composing)return;
  if(narrow() && $('input').value.trim())$('input').blur();
  search(1);
 });
 $('input').addEventListener('input',event=>{ if(!composing && !event.isComposing)queue(); });
 $('input').addEventListener('compositionstart',()=>{composing=true;cancel();clearResults();message('');});
 $('input').addEventListener('compositionend',()=>{composing=false;queue();});
 $('sources').addEventListener('click',event=>{
  const key=event.target.closest('[data-search-source]')?.dataset.searchSource;
  if(key==='all')state.selectedSources=new Set(Object.keys(sources));
  else if(!Object.hasOwn(sources,key))return;
  else if(state.selectedSources.size===Object.keys(sources).length)state.selectedSources=new Set([key]);
  else if(state.selectedSources.has(key))state.selectedSources.delete(key);
  else state.selectedSources.add(key);
  search(1);
 });
 for(const id of ['from','to','archived','sort'])$(id).addEventListener('change',()=>search(1));
 $('reset-filters').addEventListener('click',()=>{
  state.selectedSources=new Set(Object.keys(sources));$('from').value='';$('to').value='';$('archived').checked=false;$('sort').value='relevance';search(1);
 });
 $('retry').addEventListener('click',()=>search(state.page));
 $('prev').addEventListener('click',()=>search(state.page-1));
 $('next').addEventListener('click',()=>search(state.page+1));
 $('results').addEventListener('click',event=>{
  const button=event.target.closest('[data-search-index]');
  if(!button)return;
  const index=Number(button.dataset.searchIndex);
  if(narrow())openHit(index);else select(index);
 });
 $('open').addEventListener('click',()=>openHit());
 $('copy').addEventListener('click',async()=>{if(!sync())return;const hit=state.items[state.selected],owner=state.owner,seq=state.seq;if(!hit)return;try{if(!navigator.clipboard?.writeText)throw Error('unavailable');await navigator.clipboard.writeText(hit.title);if(owner===token()&&seq===state.seq&&dialog.open)message('记录标题已复制。');}catch{if(owner!==token()||seq!==state.seq||!dialog.open)return;$('copy-text').value=hit.title;$('copy-box').hidden=false;$('copy-text').focus();$('copy-text').select();message('自动复制不可用，可手动复制标题。');}});
 dialog.addEventListener('keydown',event=>{
  if(composing||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||!state.items.length)return;
  const button=event.target.closest?.('[data-search-index]');
  if(['ArrowDown','ArrowUp'].includes(event.key) && (event.target===$('input')||button)){
   event.preventDefault();
   const index=button ? Number(button.dataset.searchIndex)+(event.key==='ArrowDown'?1:-1) : (event.key==='ArrowDown'?0:-1);
   select((index+state.items.length)%state.items.length);
  }else if(event.key==='Enter' && button){
   event.preventDefault();openHit(Number(button.dataset.searchIndex));
  }
 });
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  cancel();composing=false;
  if(state.opener?.isConnected)state.opener.focus({preventScroll:true});
 });
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
 document.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing)return;const shortcut=(e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='f',slash=e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)&&!e.target.isContentEditable;if(token()&&(shortcut||slash)){e.preventDefault();open();}});
 document.addEventListener('daynest:open-content-search',e=>open(e.detail?.query));document.addEventListener('daynest:account-ready',sync);document.getElementById('logout').addEventListener('click',reset);window.addEventListener('storage',e=>{if(e.key==='studyflow.token')sync();});new MutationObserver(sync).observe(document.getElementById('app-view'),{attributes:true,attributeFilter:['class']});reset();
})();
