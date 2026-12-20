(() => {
  'use strict';
  const C=window.DaynestDataCenterCore,$=id=>document.getElementById('dc-'+id),dialog=document.getElementById('dg-dialog'),overview=document.getElementById('dg-overview'),trigger=document.getElementById('diagnostics-open'),app=document.getElementById('app-view');
  const tabs=[document.getElementById('dg-tab-overview'),document.getElementById('dg-tab-data')];
  if(!C||!$('panel')||!overview||tabs.some(t=>!t))return;
  const advanced=dialog.querySelector?.('#dc-advanced');
  const token=()=>localStorage.getItem('studyflow.token')||'';
  function identity(){if(app.classList.contains('hidden')||!token())return '';let origin=location.origin;try{origin=window.DaynestMobile?.getConnectionInfo?.().server||origin;}catch(_){}return origin+'\n'+token()+'\n'+(window.DaynestHTTP?.capture().session??'');}
  let owner='',epoch=0,model=null,result=null,fresh=false,resultCurrent=false,loading=false,checking=false,exporting=false,guideBusy=false,checkController=null,tab=0;
  const controllers=new Set();
  const current=(id,account)=>id===epoch&&account===identity()&&dialog.open;
  const status=text=>{$('status').textContent=text;};
  function cancel(){epoch++;for(const c of controllers)c.abort();controllers.clear();checkController=null;loading=checking=exporting=guideBusy=false;fresh=false;resultCurrent=false;}
  function sync(){const account=identity();if(account!==owner){cancel();owner=account;model=result=null;$('collections').innerHTML='';$('issues').innerHTML='';$('export-state').textContent='本次会话尚未导出。';renderLegacyLocal();render();}return !!owner;}
  function activate(index,load=true){
    const changed=tab!==index;
    tab=index;
    dialog.dataset.section=index===1?'data':'overview';
    tabs.forEach((t,i)=>{t.setAttribute('aria-selected',String(i===index));t.tabIndex=i===index?0:-1;});
    overview.hidden=index!==0;
    $('panel').hidden=index!==1;
    if(advanced)document.getElementById('dg-title').textContent=index===1?'我的数据':'连接诊断';
    if(changed)dialog.scrollTop=0;
    if(index===1&&load&&sync()){
      renderLegacyLocal();
      if(!advanced||advanced.open)refresh();
    }
  }
  window.DaynestDataCenter={openTab:()=>activate(1)};
  advanced?.addEventListener('toggle',()=>{if(advanced.open&&dialog.open&&tab===1)refresh();});
  function render(){
    const r=model?.records,a=model?.attachments,hasR=r?.state==='available',hasA=a?.state==='available';
    $('objects').textContent=hasR?r.objects.toLocaleString('zh-CN'):'—';$('files').textContent=hasA?String(a.files):'—';$('usage').textContent=hasA?C.bytes(a.accounted_bytes):'—';
    $('updated').textContent=model?(fresh?'本次读取 · ':'上次读取 · ')+C.date(model.checked_at):'只读取当前账号，打开后按需更新。';
    $('fresh').textContent=loading?'更新中':model?(fresh?(hasR&&hasA?'本次概览':'部分可用'):'上次概览'):'尚未读取';$('fresh').dataset.tone=fresh?(hasR&&hasA?'good':'caution'):'neutral';
    $('refresh').disabled=loading;$('export').disabled=exporting||!owner;$('guide').disabled=guideBusy;$('check').disabled=checking||!hasA||!fresh;$('cancel').hidden=!checking;
    $('export').textContent=exporting?'正在导出…':'↓ 导出个人 JSON';$('check').textContent=checking?'正在逐文件检查…':'开始附件检查';$('checking').hidden=!checking;
    if(hasR){const open=new Set([...$('collections').querySelectorAll('details[open]')].map(e=>e.dataset.category));$('collections').innerHTML=C.categories(r.collections).map(g=>`<details class="dc-category" data-category="${g.id}" ${open.has(g.id)?'open':''}><summary><span class="dc-category-icon" aria-hidden="true">${{notes:'▤',life:'◇',care:'♡',learning:'▥',memories:'✧',legacy:'◷'}[g.id]||'·'}</span><span>${g.label}</span><b>${g.count.toLocaleString('zh-CN')}</b><span class="dc-chevron" aria-hidden="true">⌄</span></summary><div class="dc-category-rows">${g.rows.map(row=>`<div><span>${row.label}${row.personal_json?'':' <small>完整服务备份保留</small>'}</span><b>${row.count.toLocaleString('zh-CN')}</b></div>`).join('')}${g.view && (!window.DaynestMobile?.native || g.view!=='todo')?`<button type="button" data-dc-view="${g.view}">前往查看 ↗</button>`:''}</div></details>`).join('');}
    else if(!loading||!model)$('collections').innerHTML='<p class="dc-empty">'+(model?'记录统计暂不可用，请重新读取。':'点击重新读取，查看记录分布。')+'</p>';
    if(hasA){$('quota').value=Math.min(a.accounted_bytes,a.max_bytes);$('quota').max=a.max_bytes;$('quota-caption').textContent=`${C.bytes(a.accounted_bytes)} / ${C.bytes(a.max_bytes)} · ${a.files} / ${a.max_files} 个`;$('file-states').textContent=`活动 ${a.active} · 过期 ${a.expired} · 回收站 ${a.trashed}`;$('file-warning').textContent=a.missing?`${a.missing} 个文件的存在或大小状态异常，建议检查。`:'概览仅核对文件存在与大小；内容需主动检查。';}
    else{$('quota').value=0;$('quota-caption').textContent='空间信息暂不可用';$('file-states').textContent='—';$('file-warning').textContent=a?.state==='local_only'?'当前使用公开开发密钥，快传详情仅允许电脑本机访问。请在电脑上配置专用密钥后重启、重新登录。':'未成功读取附件索引，请重新读取后再检查。';}
    if(result){const [label,copy,tone]=C.summary(result);$('check-badge').textContent=(resultCurrent?'':'上次 · ')+label;$('check-badge').dataset.tone=resultCurrent?tone:'neutral';$('check-copy').textContent=copy;$('check-time').textContent=(resultCurrent?'本次检查':'上次检查')+' · '+C.date(result.finished_at)+'。仅代表当时读取的已索引文件。';$('check-counts').textContent=`一致 ${result.verified} · 缺失 ${result.missing} · 内容不符 ${result.mismatched} · 无法读取 ${result.unreadable} · 期间变化 ${result.changed}`;$('issues').innerHTML=result.issues.map(row=>`<li><span>${C.escape(row.name)}</span><b>${{missing:'文件缺失',mismatched:'内容不符',unreadable:'无法读取',changed:'需要重查'}[row.state]}</b></li>`).join('');}
    else{$('check-badge').textContent='尚未检查';$('check-badge').dataset.tone='neutral';$('check-copy').textContent='主动核对附件大小与内容，不修改文件。';$('check-time').textContent='包含过期与回收站附件；不检查未被索引的文件。';$('check-counts').textContent='';$('issues').innerHTML='';}
  }
  async function json(path,method,c){
    if(!window.DaynestHTTP)throw Error('请求组件未加载，请刷新页面。');
    try{return await window.DaynestHTTP.json(path,{method,signal:c.signal,timeoutMs:method==='POST'?120000:20000});}
    catch(e){if(e.status===404)e.message='当前服务缺少数据中心接口，请重启新版 Go 服务。';else if(path.endsWith('/transfers/check')&&(e.status===409||e.status===429))e.message='暂时无法开始检查，可能有另一项检查仍在运行。请稍后重新检查。';throw e;}
  }
  async function refresh(){if(!sync()||loading)return;const account=owner,id=epoch,c=new AbortController();controllers.add(c);loading=true;fresh=false;resultCurrent=false;render();status('正在读取当前账号的数据概览…');
    try{const data=await json('/api/v1/data-center','GET',c);if(!current(id,account))return;if(!C.valid(data))throw Error('概览数据格式异常，请检查两端版本。');model=data;fresh=true;status(data.records.state==='available'&&data.attachments.state==='available'?'概览已更新。记录仍按现有快照规则保存。':'部分信息暂不可用，已明确标注；可以重新读取。');}
    catch(e){if(current(id,account))status(e.kind==='cancelled'||e.kind==='timeout'?'读取已取消或超时，已有概览仅供参考。':e.message+' 已有概览仅供参考。');}
    finally{controllers.delete(c);if(id===epoch){if(account!==identity())sync();else{loading=false;render();}}}
  }
  async function inspect(){if(!sync()||checking||!fresh||model?.attachments.state!=='available')return;const account=owner,id=epoch,c=new AbortController();controllers.add(c);checkController=c;checking=true;resultCurrent=false;render();status('正在核对附件内容，可取消等待。');
    try{const data=await json('/api/v1/data-center/transfers/check','POST',c);if(!current(id,account))return;if(!C.integrity(data))throw Error('检查结果格式异常，未将其标记为通过。');result=data;resultCurrent=true;status('附件检查结束。它不等于已创建备份或已验证恢复。');}
    catch(e){if(current(id,account))status(e.kind==='cancelled'||e.kind==='timeout'?'已停止等待检查结果；已有结果仅为上次记录。服务可能仍在结束本次只读检查。':e.message);}
    finally{controllers.delete(c);if(id===epoch){if(account!==identity())sync();else{checking=false;checkController=null;render();}}}
  }
  async function saveBlob(blob,name,account){if(window.DaynestMobile?.saveBlob){await window.DaynestMobile.saveBlob(blob,name,account);return;}const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
  function legacyLocal(){
    const account=window.DaynestAccount?.current?.();
    if(!account||window.DaynestHTTP?.authExpired?.())return null;
    const drafts=window.DaynestMemoDrafts;
    const scope=drafts.scope(account.server,account.userID);
    const originals=drafts.create(localStorage,scope).list().records;
    const snapshots=window.DaynestReadCacheCore.create(localStorage,account.server,account.userID).read().entries;
    return originals.length||snapshots.length?{memo_drafts:originals,memo_snapshots:snapshots}:null;
  }
  function renderLegacyLocal(){
    const button=$('export-legacy-local');
    button.hidden=true;
    try{button.hidden=!legacyLocal();}catch(_){}
  }
  $('export-legacy-local').addEventListener('click',async()=>{
    if(!sync())return;
    const account=owner,id=epoch,button=$('export-legacy-local');
    if(button.disabled)return;
    button.disabled=true;
    try{
      const data=legacyLocal();
      if(!data){renderLegacyLocal();return;}
      await saveBlob(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'daynest-legacy-local-memos.json',token());
      if(current(id,account))$('export-state').textContent='旧版备忘录本机资料已交给保存窗口或浏览器下载。';
    }catch(_){if(current(id,account))$('export-state').textContent='本机资料导出未完成，请重试。';}
    finally{button.disabled=false;}
  });
  async function exportBlob(response){const limit=64*1024*1024,tooLarge=()=>Error('导出大小超出当前客户端范围，请在电脑端创建完整备份。');if(Number(response.headers.get('Content-Length'))>limit)throw tooLarge();if(!response.body?.getReader){const blob=await response.blob();if(blob.size>limit)throw tooLarge();if(!blob.size)throw Error('服务返回了空的导出文件，请重试。');return blob;}const reader=response.body.getReader(),chunks=[];let total=0;try{while(true){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit){await reader.cancel();throw tooLarge();}chunks.push(value);}}finally{reader.releaseLock();}if(!total)throw Error('服务返回了空的导出文件，请重试。');return new Blob(chunks,{type:'application/json'});}
  $('export').addEventListener('click',async()=>{if(!sync()||exporting)return;const account=owner,id=epoch,c=new AbortController();controllers.add(c);exporting=true;render();const timer=window.DaynestMobile?.native?null:setTimeout(()=>c.abort(),30000);
    try{const name='daynest-personal-'+new Date().toISOString().slice(0,10)+'.json';if(window.DaynestMobile?.native){await window.DaynestMobile.downloadServer('/api/v1/exports/data',name,c.signal);}else{const response=await fetch('/api/v1/exports/data',{headers:{Authorization:'Bearer '+token()},signal:c.signal,cache:'no-store'});if(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))throw Error('个人导出未完成，请重试。');const blob=await exportBlob(response);if(!current(id,account))return;await saveBlob(blob,name,token());}if(current(id,account))$('export-state').textContent='已交给保存窗口或浏览器下载 · '+C.date(new Date().toISOString())+'。请自行确认保存位置；这不是完整服务备份。';}
    catch(e){if(current(id,account))$('export-state').textContent=e.name==='AbortError'||e.code==='CANCELLED'?'导出已取消或超时。':'导出未完成：'+e.message;}
    finally{clearTimeout(timer);controllers.delete(c);if(id===epoch){if(account!==identity())sync();else{exporting=false;render();}}}
  });
  $('guide').addEventListener('click',async()=>{if(!sync()||guideBusy)return;const id=epoch,account=owner;guideBusy=true;render();try{await saveBlob(new Blob([C.guide],{type:'text/markdown;charset=utf-8'}),'daynest-backup-guide.md',token());if(current(id,account))status('操作说明已交给保存窗口或浏览器下载。说明文件不包含你的业务数据。');}catch(e){if(current(id,account))status(e.code==='CANCELLED'?'已取消说明下载。':'说明下载未完成，请重试。');}finally{if(id===epoch){guideBusy=false;render();}}});
  $('refresh').addEventListener('click',refresh);$('check').addEventListener('click',inspect);$('cancel').addEventListener('click',()=>checkController?.abort());
  for(const name of ['check','export','guide'])$('jump-'+name).addEventListener('click',()=>{const target=$(name+'-section');if(name==='guide')target.open=true;target.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});target.focus({preventScroll:true});});
  tabs.forEach((t,i)=>{t.addEventListener('click',()=>activate(i));t.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?1:1-i;activate(next);tabs[next].focus();});});
  $('panel').addEventListener('click',e=>{const button=e.target.closest('[data-dc-view]');if(!button)return;const view=button.dataset.dcView;if(!['todo','ledger','moods','literature','transfers'].includes(view))return;const nav=document.querySelector(`.sidebar [data-view="${view}"]`);if(nav){dialog.close();nav.click();}});
  trigger.addEventListener('click',()=>{sync();activate(0,false);});document.getElementById('dg-open-data').addEventListener('click',()=>activate(1));
  dialog.addEventListener('close',()=>{cancel();render();});document.getElementById('logout').addEventListener('click',()=>{cancel();owner='';model=result=null;render();});
  document.addEventListener('daynest:account-ready',sync);window.addEventListener('storage',e=>{if(e.key==='studyflow.token'||e.key===null)sync();});new MutationObserver(sync).observe(app,{attributes:true,attributeFilter:['class']});
  sync();activate(0,false);render();
})();
