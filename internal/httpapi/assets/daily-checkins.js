(() => {
  'use strict';
  const $ = id => document.getElementById('dci-' + id);
  const panel = document.getElementById('panel-daily-checkins');
  const http = window.DaynestHTTP;
  if (!panel || !http) return;
  const base = '/api/v1/habits';
  const editor = $('editor'), dayDialog = $('day-dialog');
  const steps = [
    {days:3, mark:'✦'},
    {days:7, mark:'◈'},
    {days:14, mark:'✧'},
    {days:30, mark:'◎'},
    {days:60, mark:'❋'},
    {days:100, mark:'✺'},
  ];
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const formatDay = new Intl.DateTimeFormat('zh-CN',{timeZone:'UTC',month:'long',day:'numeric',weekday:'short'});
  const iso = date => date.toISOString().slice(0,10);
  const dayDate = value => new Date(value+'T00:00:00Z');
  const checked = (task, day=task.today) => task.checkins.includes(day);
  const taskPath = task => base + '/' + encodeURIComponent(task.id);
  const verified = () => window.DaynestAccount?.current?.();
  let filter='all';
  let tasks = [], view = 'today', taskID = '', month = '', loaded = false;
  let fetchJob, writeJob, draft, selectedDay, announcedTask;
  const celebrated = new Set();

  function verifyTask(task) {
    if (!task || typeof task.id!=='string' || typeof task.title!=='string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(task.today) || !/^\d{4}-\d{2}-\d{2}$/.test(task.start_date) ||
        !Array.isArray(task.checkins) || (task.failed_dates!==undefined&&!Array.isArray(task.failed_dates)) || ![task.current_streak,task.longest_streak,task.total].every(Number.isSafeInteger)) {
      throw Error('invalid check-in data');
    }
  }

  function status(text='',retry=false) {
    $('status').textContent=text;
    $('retry').hidden=!retry;
  }

  const icon = name => window.DaynestIcons.markup(name);
  const resultOf = (task,day=task.today) => checked(task,day)?'success':task.failures.includes(day)?'failure':'clear';
  const streak = task => resultOf(task)==='failure'?0:task.current_streak;
  const labels = {success:'成功', failure:'失败', clear:'未记录'};

  const failureKey=(task,context)=>'daynest.habit.failures:'+JSON.stringify([context.server,context.userID,task.id]);

  // Keep legacy servers usable until they return failed_dates. Explicit server successes take priority.
  function withResults(task,context,change) {
    const key=failureKey(task,context);
    let local=[];
    try {local=JSON.parse(localStorage.getItem(key)||'[]');} catch {}
    const pending=new Set(Array.isArray(local)?local.filter(day=>!checked(task,day)&&!task.failed_dates?.includes(day)):[]);
    if(change){
      pending.delete(change.day);
      if(change.result==='failure'&&!task.failed_dates)pending.add(change.day);
    }
    if(change||local?.length){
      if(pending.size)localStorage.setItem(key,JSON.stringify([...pending]));
      else if(local?.length)localStorage.removeItem(key);
    }
    task.failures=[...(task.failed_dates||[]),...pending];
    return task;
  }

  function breakdown(success,failure,empty){
    return [['success',success],['failure',failure],['clear',empty]].map(([key,count])=>
      `<span data-state="${key}">${labels[key]} <b>${count}</b></span>`).join('');
  }

  const themes={
    read:['book-open','阅读'],move:['footprints','运动'],water:['droplets','饮水'],
    listen:['languages','语言'],write:['notebook-pen','写作'],timer:['timer','专注'],
    star:['star','目标'],smile:['smile','心情'],sun:['compass','探索'],daily:['clipboard-check','日常']
  };
  const localToday=()=>tasks.find(t=>!t.archived)?.today||tasks[0]?.today||
    new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const iconKey=id=>{
    const {server,userID}=http.capture();
    return 'daynest.habit.icon:'+JSON.stringify([server,userID,id]);
  };
  function suggestedIcon(title){
    const rules=[[/书|阅读/,'read'],[/跑|运动|步|健身/,'move'],[/水/,'water'],[/英语|单词/,'listen'],[/专注|冥想/,'timer'],[/写|日记/,'write'],[/心情|微笑/,'smile']];
    return rules.find(([pattern])=>pattern.test(title))?.[1]||'daily';
  }
  function theme(task){
    let saved;
    try{saved=localStorage.getItem(iconKey(task.id));}catch{}
    if(Object.hasOwn(themes,saved))return saved;
    if(task.icon==='write'||!task.icon)return suggestedIcon(task.title);
    return Object.hasOwn(themes,task.icon)?task.icon:'daily';
  }
  function badge(key){
    return `<span class="dc-symbol" data-theme-key="${key}"><img src="/static/habit-art/${key}.png" width="44" height="44" alt=""></span>`;
  }

  function renderToday(active){
    const counts={all:active.length,clear:0,success:0,failure:0};
    for(const task of active)counts[resultOf(task)]++;
    $('today-date').textContent=formatDay.format(dayDate(localToday())).replace('周',' 周');
    $('today-count').textContent=loaded?`${counts.all-counts.clear} / ${counts.all}`:'—';
    $('summary').innerHTML=`<span data-state="success">${icon('circle-check')}成功 <b>${counts.success}</b></span>
      <span data-state="failure">${icon('x')}失败 <b>${counts.failure}</b></span><span>未记录 <b>${counts.clear}</b></span>`;
    $('summary').hidden=!active.length;
    const unit=100/(active.length||1);
    $('ring').style.setProperty('--done',counts.success*unit+'%');
    $('ring').style.setProperty('--logged',(counts.all-counts.clear)*unit+'%');
    if(active.length<=5)filter='all';
    $('filter-bar').hidden=active.length<=5;
    $('filter').innerHTML=Object.entries(counts).map(([key,n])=>`<option value="${key}">${labels[key]||'全部任务'} (${n})</option>`).join('');
    $('filter').value=filter;
    const visible=active.filter(task=>filter==='all'||filter===resultOf(task));
    $('tasks').innerHTML=visible.length?visible.map(taskCard).join(''):!loaded?'':active.length?
      `<div class="dc-empty"><strong>${filter==='clear'?'今天已全部记录':'暂无'+labels[filter]+'记录'}</strong><button type="button" class="quiet" data-filter="all">查看全部</button></div>`:
      `<div class="dc-empty">${badge('daily')}<strong>暂无打卡任务</strong><button type="button" data-dc-new class="primary">添加任务</button></div>`;
    const archived=tasks.filter(t=>t.archived);
    $('archived').hidden=!archived.length;
    $('archive-title').textContent=`归档任务 · ${archived.length}`;
    $('archive-list').innerHTML=archived.map(taskCard).join('');
  }

  function taskCard(task){
    const id=esc(task.id),title=esc(task.title);
    const pending=pendingCells.get(cellKey(task.id,task.today));
    const state=pending?.result||resultOf(task);
    const caption=task.archived?'已归档':task.description||(streak(task)?`连续成功 ${streak(task)} 天`:task.total?`累计成功 ${task.total} 天`:'');
    const actions=task.archived?`<button type="button" class="quiet" data-dc-restore="${id}">恢复</button>`:
      ['failure','success'].map(result=>{
        const pressed=result===state,label=(pressed?'撤销':'')+labels[result];
        return `<button type="button" data-dc-check="${id}" data-result="${result}" title="${label}" aria-pressed="${pressed}" aria-label="${esc(label+'：'+task.title)}">
          ${icon(result==='success'?'circle-check':'x')}</button>`;
      }).join('');
    return `<article class="dc-task">
      <button class="dc-edit" type="button" data-dc-edit="${id}" title="编辑" aria-label="${esc('编辑：'+task.title)}">${badge(theme(task))}<i>${icon('pencil')}</i></button>
      <button class="dc-task-title" type="button" data-dc-review="${id}" aria-label="${title}" title="查看月历"><strong>${title} ${icon('chevron-right')}</strong>${caption?`<small>${esc(caption)}</small>`:''}</button>
      <div class="dc-results">${actions}</div>
    </article>`;
  }

  function renderMonth() {
    const task=tasks.find(item=>item.id===taskID);
    $('review').hidden=!task;
    $('month-empty').hidden=!!task||!loaded;
    if(!task){$('review-task').replaceChildren();$('calendar').replaceChildren();return;}
    $('review-task').innerHTML=tasks.map(item=>`<option value="${esc(item.id)}">${esc(item.title)}${item.archived?'（已归档）':''}</option>`).join('');
    $('review-task').value=task.id;
    const first=dayDate(month+'-01'), year=first.getUTCFullYear(), number=first.getUTCMonth();
    const days=new Date(Date.UTC(year,number+1,0)).getUTCDate();
    const count=new Set(task.checkins.filter(day=>day.startsWith(month)&&day>=task.start_date&&day<=task.today));
    $('month-title').textContent=`${year}年${number+1}月`;
    const options=[];
    for(let cursor=dayDate(task.today.slice(0,7)+'-01');iso(cursor).slice(0,7)>=task.start_date.slice(0,7);cursor.setUTCMonth(cursor.getUTCMonth()-1)){
      const key=iso(cursor).slice(0,7);
      options.push(`<option value="${key}">${cursor.getUTCFullYear()}年${cursor.getUTCMonth()+1}月</option>`);
    }
    $('jump').innerHTML=options.join('');
    $('jump').value=month;
    $('month-prev').disabled=month<=task.start_date.slice(0,7);
    $('month-next').disabled=month>=task.today.slice(0,7);
    let cells='<span aria-hidden="true"></span>'.repeat((first.getUTCDay()+6)%7), elapsed=0;
    for(let number=1;number<=days;number++){
      const day=month+'-'+String(number).padStart(2,'0');
      const eligible=day>=task.start_date&&day<=task.today;
      const result=resultOf(task,day), hit=result==='success', failed=result==='failure';
      const state=eligible?labels[result]:'不可记录';
      if(eligible)elapsed++;
      const name=`${number}日，${state}`;
      cells+=eligible
        ? `<button type="button" class="dc-day ${hit?'is-checked':failed?'is-failed':''} ${day===task.today?'is-today':''}" aria-label="${name}" data-dc-day="${day}">${number}${hit||failed?icon(hit?'circle-check':'x'):''}</button>`
        : `<span class="dc-day is-outside" aria-label="${name}">${number}</span>`;
    }
    $('calendar').innerHTML=cells;
    const failures=task.failures.filter(day=>day.startsWith(month)&&day>=task.start_date&&day<=task.today).length;
    const recorded=count.size+failures;
    $('month-summary').innerHTML=breakdown(count.size,failures,elapsed-recorded)+`<strong>成功率 <b>${recorded?Math.round(count.size*100/recorded)+'%':'—'}</b></strong>`;
    $('stats').innerHTML=[['当前连续',streak(task)],['最长连续',task.longest_streak],['累计成功',task.total]].map(([label,value])=>`<div><dt>${label}</dt><dd>${value}<small> 天</small></dd></div>`).join('');
  }

  function render() {
    if(!tasks.some(task=>task.id===taskID)){
      taskID=(tasks.find(task=>!task.archived)||tasks[0])?.id||'';
      month=tasks.find(task=>task.id===taskID)?.today.slice(0,7)||'';
    }
    const selected=$('views').querySelector('[role=tab][aria-selected=true]');
    if(selected?.dataset.dcView!==view)$('views').selectTab(['today','month'].indexOf(view),{focus:false});
    $('today').hidden=view!=='today';
    $('month').hidden=view!=='month';
    $('create').disabled=!loaded||!!writeJob;
    if(view==='today')renderToday(tasks.filter(task=>!task.archived));
    if(view==='month'||!tasks.length)renderMonth();
  }

  async function load() {
    if(!verified()||!panel.classList.contains('active')||writeJob||fetchJob)return;
    const job=fetchJob={context:http.capture(),controller:new AbortController()};
    if(!loaded)status('正在读取打卡任务…');
    try {
      const fresh=await http.json(base,{context:job.context,signal:job.controller.signal,validate:rows=>{if(!Array.isArray(rows))throw Error();rows.forEach(verifyTask);}});
      if(fetchJob!==job||!http.current(job.context))return;
      const rows=fresh.map(task=>withResults(task,job.context));
      status();
      if(loaded && JSON.stringify(rows)===JSON.stringify(tasks))return;
      const previous=localToday();
      tasks=rows;
      if(loaded&&previous!==localToday()){month=localToday().slice(0,7);}
      loaded=true;render();
    }catch(error){
      if(fetchJob===job&&http.current(job.context))status(error.message,true);
    }finally{if(fetchJob===job)fetchJob=null;}
  }

  function switchView(next,id) {
    if(next!==view){$('celebration').hidden=true;if(panel.classList.contains('active'))panel.querySelector('.dc-toolbar').scrollIntoView({block:'start',behavior:'instant'});}
    const source=view;
    view=next;
    if(id) {
      taskID=id;
      const task=tasks.find(item=>item.id===id);
      if(task){
        const target=task.today;
        if(source!=='month'||!month||month<task.start_date.slice(0,7)||month>task.today.slice(0,7))month=target.slice(0,7);
      }
    }
    render();
    if(source!==view){
      const sequence=['today','month'];
      settle($(view),sequence.indexOf(view)>sequence.indexOf(source)?32:-32);
    }
  }

  function trackMilestone(before, after, date, context) {
    if(date!==after.today)return;
    const step=steps.find(item=>after.current_streak===item.days&&before.longest_streak<item.days&&after.longest_streak>=item.days);
    if(!step)return;
    const key='daynest.checkin.milestone:'+JSON.stringify([context.server,context.userID,after.id,step.days]);
    if(celebrated.has(key))return;
    celebrated.add(key);
    try {if(localStorage.getItem(key))return;localStorage.setItem(key,'1');}catch{}
    announcedTask=after.id;
    const banner=$('celebration');
    banner.dataset.tier=String(step.days);
    $('celebration-icon').textContent=step.mark;
    $('celebration-title').textContent=`${after.title} · 连续 ${step.days} 天`;

    banner.hidden=false;
    if(panel.classList.contains('active'))banner.scrollIntoView({block:'nearest'});
  }

  async function write(path, method, body, {note=$('status'), button, change, onSaved}={}) {
    if(!loaded||writeJob||!verified())return;
    const job=writeJob={context:http.capture()};
    fetchJob?.controller.abort();fetchJob=null;
    if(button)button.disabled=true;
    $('create').disabled=true;
    note.textContent='';
    panel.setAttribute('aria-busy','true');
    try {
      const task=await http.json(path,{method,body,context:job.context,validate:verifyTask});
      if(writeJob!==job||!http.current(job.context))return;
      withResults(task,job.context,change);
      const index=tasks.findIndex(item=>item.id===task.id);
      if(index<0)tasks.push(task);else tasks[index]=task;
      loaded=true;note.textContent='';onSaved(task,job.context);return task;
    }catch(error){
      if(writeJob===job&&http.current(job.context)) {
        note.textContent=error.uncertain?'保存结果待确认，可重试这次操作。':error.message;
        if(note===$('status'))$('retry').hidden=false;
      }
      return null;
    }finally{
      if(writeJob===job) {
        writeJob=null;panel.removeAttribute('aria-busy');
        if(button)button.disabled=false;
        render();
      }
    }
  }

  function startEditor(task) {
    if(!loaded||writeJob||!verified())return;
    draft={task,id:task?.id||Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join(''),original:null};
    $('editor-title').textContent=task?'编辑任务':'新建任务';
    $('name').value=task?.title||'';
    $('description').value=task?.description||'';
    $('name').disabled=$('description').disabled=false;
    const current=task?theme(task):'daily';
    $('icons').innerHTML=Object.entries(themes).map(([key,[,label]])=>
      `<label title="${label}"><input type="radio" name="symbol" value="${key}" aria-label="${label}" ${key===current?'checked':''}>${badge(key)}</label>`).join('');
    $('editor-status').textContent='';
    $('archive-action').hidden=!task||task.archived;
    if(!editor.open){editor.showModal();openSheet(editor);}
  }

  function editDay(day,id=taskID) {
    const task=tasks.find(item=>item.id===id);
    if(!task||writeJob)return;
    selectedDay={taskID:id,day};
    $('day-title').textContent=formatDay.format(dayDate(day));
    const result=resultOf(task,day);
    $('day-detail').textContent=`${task.title} · ${labels[result]}${task.archived?' · 已归档':''}`;
    $('day-status').textContent='';
    $('day-actions').hidden=task.archived;
    $('day-clear').hidden=result==='clear';
    for(const button of $('day-actions').querySelectorAll('button')){
      button.disabled=false;
      button.setAttribute('aria-pressed',String(button.dataset.result===result));
    }
    dayDialog.showModal();openSheet(dayDialog);
  }

  // Keep fast taps on different tasks ordered, even on a slow connection.
  const pendingCells=new Map();
  const cellKey=(id,day)=>id+'|'+day;
  function paintPending(button,result){
    const group=button.closest('.dc-results');
    group.setAttribute('aria-busy','true');
    for(const item of group.children)item.setAttribute('aria-pressed',String(item.dataset.result===result));
  }
  async function recordCell(task,button){
    const day=task.today,key=cellKey(task.id,day);
    if(pendingCells.has(key)||writeJob&&!pendingCells.size)return;
    const result=button.dataset.result===resultOf(task,day)?'clear':button.dataset.result;
    const entry={id:task.id,day,result,button,context:http.capture()};
    pendingCells.set(key,entry);
    paintPending(button,result);
    if(pendingCells.size>1)return;
    while(pendingCells.size){
      const [key,item]=pendingCells.entries().next().value;
      const current=tasks.find(t=>t.id===item.id);
      if(!current||!http.current(item.context)){pendingCells.clear();render();return;}
      const saved=await changeCheck(current,item.day,item.button,item.result);
      if(pendingCells.get(key)!==item)return;
      pendingCells.delete(key);
      if(!saved){
        if(pendingCells.size)status('保存失败，后续记录未提交',true);
        pendingCells.clear();render();return;
      }
    }
  }

  async function changeCheck(task,day,button,requested) {
    if(!task||task.archived||writeJob)return;
    const inside=dayDialog.open, previous=resultOf(task,day);
    let result=requested||button.dataset.result;
    if(!requested&&previous===result){
      if(inside){dayDialog.close();return;}
      result='clear';
    }
    const isCheck=result==='success';
    const body={checked:isCheck};
    if(task.failed_dates)body.failed=result==='failure';
    else if(result==='failure'){
      // Reserve space before a legacy write can remove a previous success.
      try {
        const probe=failureKey(task,http.capture())+'.probe';
        localStorage.setItem(probe,JSON.stringify([...task.failures,day]));
        localStorage.removeItem(probe);
      }catch{
        (inside?$('day-status'):$('status')).textContent='本机存储不可用，记录未更改';
        return;
      }
    }
    const updated=await write(taskPath(task)+'/checkins/'+day,'PUT',body,{
      change:{day,result},
      note:inside?$('day-status'):$('status'),button,
      onSaved:(saved,context)=>{
        if(inside)dayDialog.close();
        status();
        if(isCheck)trackMilestone(task,saved,day,context);
        else if(announcedTask===task.id)$('celebration').hidden=true;
      },
    });
    if(updated){
      const selector=view==='month'?`[data-dc-day="${CSS.escape(day)}"]`:`[data-dc-check="${CSS.escape(task.id)}"][data-result="${button.dataset.result}"]`;
      const target=panel.querySelector(selector);
      if(inside||pendingCells.size===1)target?.focus({preventScroll:true});
      if(target&&!reduced.matches)target.animate([{transform:'scale(.86)'},{transform:'scale(1.07)',offset:.62},{transform:'scale(1)'}],{duration:220,easing:'ease-out'});
    }
    return updated;
  }

  document.querySelector('.today-shortcuts [data-goto="daily-checkins"]')?.addEventListener('click',()=>{
    filter='all';switchView('today');
  });
  $('views').addEventListener('tab-container-changed',event=>{
    if(event.tab.dataset.dcView!==view)switchView(event.tab.dataset.dcView);
  });
  $('jump').addEventListener('change',()=>{month=$('jump').value;renderMonth();});
  $('filter').addEventListener('change',event=>{filter=event.target.value;render();});
  const animations=new WeakMap();
  function openSheet(node){
    if(reduced.matches)return;
    const y=matchMedia('(max-width:700px)').matches?48:10;
    node.animate([{transform:`translateY(${y}px)`,opacity:.72},{transform:'none',opacity:1}],{duration:190,easing:'cubic-bezier(.18,.82,.23,1)'});
  }
  function settle(node,x){
    animations.get(node)?.cancel();
    node.style.removeProperty('transform');
    if(!x||reduced.matches)return;
    animations.set(node,node.animate([{transform:`translate3d(${x}px,0,0)`},{transform:'translate3d(0,0,0)'}],
      {duration:235,easing:'cubic-bezier(.18,.82,.23,1)'}));
  }
  // Lock to a horizontal gesture only after the finger has left the tap area.
  // A cancelled drag must not activate the button underneath.
  function paging(node,previous,next){
    let drag, suppress=false;
    node.addEventListener('pointerdown',event=>{
      if(drag||!event.isPrimary||event.button!==0||event.target.closest('select,input,dialog'))return;
      suppress=false;
      drag={id:event.pointerId,x:event.clientX,y:event.clientY,time:event.timeStamp,dx:0};
    });
    node.addEventListener('pointermove',event=>{
      const d=drag;
      if(!d||d.id!==event.pointerId)return;
      const x=event.clientX-d.x,y=event.clientY-d.y;
      if(!d.lock){
        if(Math.hypot(x,y)<8)return;
        if(Math.abs(x)<Math.abs(y)*1.3){drag=null;return;}
        d.lock=true;suppress=true;
        animations.get(node)?.cancel();
        node.setPointerCapture(d.id);
      }
      const control=x>0?previous:next;
      d.dx=x;
      d.shift=Math.sign(x)*Math.min(108,Math.abs(x)*(control.disabled?0.14:0.62));
      if(!reduced.matches)node.style.transform=`translate3d(${d.shift}px,0,0)`;
    });
    function finish(event){
      // Touch starts with implicit capture on the cell. Its loss bubbles when
      // capture transfers to the page and must not cancel the drag.
      if(event.type==='lostpointercapture'&&event.target!==node)return;
      const d=drag;
      if(!d||d.id!==event.pointerId)return;
      drag=null;
      if(!d.lock)return;
      const distance=Math.abs(d.dx),duration=Math.max(1,event.timeStamp-d.time);
      const control=d.dx>0?previous:next;
      const commit=event.type==='pointerup'&&!control.disabled&&(distance>Math.min(86,node.clientWidth*.21)||(distance>28&&distance/duration>.45));
      if(commit){node.style.removeProperty('transform');control.click();}
      else settle(node,d.shift);
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture'])node.addEventListener(event,finish);
    node.addEventListener('click',event=>{
      if(suppress&&event.detail!==0){event.preventDefault();event.stopImmediatePropagation();suppress=false;}
    },true);
  }
  paging($('calendar'),$('month-prev'),$('month-next'));
  const previousTab={get disabled(){return view==='today';},click:()=>$('views').selectTab(0)};
  const nextTab={get disabled(){return view==='month';},click:()=>$('views').selectTab(1)};
  for(const node of [panel.querySelector('.dc-tabs'),$('today'),$('stats')])paging(node,previousTab,nextTab);
  $('create').addEventListener('click',()=>startEditor());
  $('retry').addEventListener('click',load);
  $('celebration-close').addEventListener('click',()=>$('celebration').hidden=true);
  $('review-task').addEventListener('change',event=>switchView('month',event.target.value));
  for(const [button,delta] of [[$('month-prev'),-1],[$('month-next'),1]])button.addEventListener('click',()=>{
    const target=dayDate(month+'-01');target.setUTCMonth(target.getUTCMonth()+delta);month=iso(target).slice(0,7);renderMonth();settle($('calendar'),delta*52);
  });
  $('icons').addEventListener('change',()=>{if(draft)draft.picked=true;});
  $('name').addEventListener('input',()=>{
    if(draft&&!draft.task&&!draft.picked){
      $('icons').querySelector(`[value="${suggestedIcon($('name').value)}"]`).checked=true;
    }
  });
  $('form').addEventListener('submit',async event=>{
    event.preventDefault();
    const current=draft;
    if(!current||writeJob)return;
    const details={title:$('name').value.trim(),description:$('description').value.trim()};
    if(!details.title){$('editor-status').textContent='请输入任务名称。';return;}
    const symbol=$('icons').querySelector(':checked').value;
    const payload=current.task?details:(current.original||{...details,id:current.id,icon:['write','listen','read','move','water'].includes(symbol)?symbol:'write'});
    if(!current.task)current.original=payload;
    $('name').disabled=$('description').disabled=true;
    let saved=false;
    await write(current.task?taskPath(current.task):base,current.task?'PATCH':'POST',payload,{
      note:$('editor-status'),button:$('save'),
      onSaved:task=>{
        saved=true;editor.close();status();
        try{localStorage.setItem(iconKey(task.id),symbol);}catch{status('图标未能保存到本机');}
        if(!current.task){filter='all';view='today';}
      },
    });
    if(saved||current!==draft)return;
    if(current.task) {$('name').disabled=$('description').disabled=false;return;}
    // A new ID must always retry the same payload if the first save may have reached the server.
    if(current.original&&$('editor-status').textContent==='保存结果待确认，可重试这次操作。')return;
    current.original=null;
    $('name').disabled=$('description').disabled=false;
  });
  $('archive-action').addEventListener('click',()=>{
    const task=draft?.task;
    if(!task||writeJob||!window.confirm('归档这个任务？历史记录会保留。'))return;
    write(taskPath(task)+'/archive','PATCH',{archived:true},{
      note:$('editor-status'),button:$('archive-action'),onSaved:()=>{editor.close();status();},
    });
  });
  for(const [dialog,close] of [[editor,$('editor-close')],[dayDialog,$('day-close')]]){
    close.addEventListener('click',()=>{if(!writeJob)dialog.close();});
    dialog.addEventListener('cancel',event=>{if(writeJob)event.preventDefault();});
  }
  for(const button of $('day-actions').querySelectorAll('button'))button.addEventListener('click',event=>{
    if(selectedDay)changeCheck(tasks.find(task=>task.id===selectedDay.taskID),selectedDay.day,event.currentTarget);
  });
  panel.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;
    const {dcView,dcReview,dcCheck,dcEdit,dcRestore,dcDay,dcNew}=button.dataset;
    const task=tasks.find(task=>task.id===(dcCheck||dcEdit||dcRestore));
    if(button.dataset.filter){
      filter=button.dataset.filter;render();
      $('filter').focus({preventScroll:true});
    }else if(dcView)return;
    else if(dcReview)switchView('month',dcReview);
    else if(dcNew!==undefined)startEditor();
    else if(dcEdit&&task)startEditor(task);
    else if(dcCheck&&task)recordCell(task,button);
    else if(dcDay)editDay(dcDay);
    else if(dcRestore&&task)write(taskPath(task)+'/archive','PATCH',{archived:false},{button,onSaved:()=>status()});
  });

  new MutationObserver(load).observe(panel,{attributes:true,attributeFilter:['class']});
  document.addEventListener('daynest:account-ready',load);
  document.addEventListener('daynest:account-leaving',()=>{
    fetchJob?.controller.abort();fetchJob=null;writeJob=null;pendingCells.clear();tasks=[];loaded=false;taskID=month='';filter='all';view='today';
    panel.removeAttribute('aria-busy');editor.close();dayDialog.close();draft=selectedDay=null;
    $('name').value=$('description').value='';
    $('day-detail').textContent=$('celebration-title').textContent='';
    $('save').disabled=$('archive-action').disabled=$('day-check').disabled=false;
    $('archived').open=false;$('celebration').hidden=true;status();render();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
  window.setInterval(()=>{if(!document.hidden)load();},60000);
  render();load();
})();
