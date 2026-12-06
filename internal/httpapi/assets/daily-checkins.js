(() => {
  'use strict';
  const $ = id => document.getElementById('dci-' + id);
  const panel = document.getElementById('panel-daily-checkins');
  const http = window.DaynestHTTP;
  if (!panel || !http) return;
  const base = '/api/v1/habits';
  const editor = $('editor'), dayDialog = $('day-dialog');
  const steps = [
    {days:3, mark:'✦', name:'三日开篇', copy:'三次行动，让这件事有了固定的位置。'},
    {days:7, mark:'◈', name:'完整一周', copy:'已经坚持一周。把这个做法继续带到下周。'},
    {days:14, mark:'✧', name:'双周节奏', copy:'两周都做到了，可以记下最顺手的时间和方法。'},
    {days:30, mark:'◎', name:'三十天记录', copy:'回看这个月，你已经积累了三十个连续的完成日。'},
    {days:60, mark:'❋', name:'六十天实践', copy:'六十天见证了你重复做出的选择。'},
    {days:100, mark:'✺', name:'百日里程碑', copy:'一百天的积累，值得为自己留下一笔。'},
  ];
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const formatDay = new Intl.DateTimeFormat('zh-CN',{timeZone:'UTC',month:'long',day:'numeric',weekday:'short'});
  const iso = date => date.toISOString().slice(0,10);
  const dayDate = value => new Date(value+'T00:00:00Z');
  const checked = (task, day=task.today) => task.checkins.includes(day);
  const taskPath = task => base + '/' + encodeURIComponent(task.id);
  const bestStep = task => steps.filter(step=>task.longest_streak>=step.days).at(-1);
  const verified = () => window.DaynestAccount?.current?.();
  let tasks = [], view = 'today', taskID = '', month = '', loaded = false;
  let fetchJob, writeJob, draft, selectedDay, announcedTask;
  const celebrated = new Set();

  function verifyTask(task) {
    if (!task || typeof task.id!=='string' || typeof task.title!=='string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(task.today) || !/^\d{4}-\d{2}-\d{2}$/.test(task.start_date) ||
        !Array.isArray(task.checkins) || ![task.current_streak,task.longest_streak,task.total].every(Number.isSafeInteger)) {
      throw Error('invalid check-in data');
    }
  }

  function status(text='',retry=false) {
    $('status').textContent=text;
    $('retry').hidden=!retry;
  }

  function renderToday(active) {
    const done=active.filter(task=>checked(task)).length;
    const date=active[0]?.today||tasks[0]?.today;
    $('today-date').textContent=date?formatDay.format(dayDate(date)):new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'short'}).format(new Date());
    $('today-count').textContent=loaded?`${done} / ${active.length}`:'—';
    const percent=active.length?Math.round(done*100/active.length):0;
    $('today-meter').style.setProperty('--dc-progress',percent+'%');
    $('today-meter').setAttribute('aria-valuenow',String(percent));
    $('today-status').textContent=loaded?(active.length?(done===active.length?'今天的任务全部完成':`还有 ${active.length-done} 项待完成`):'添加一件你想每天完成的小事。'):'今日完成进度';
    $('tasks').innerHTML=active.length?active.map(task=>taskCard(task)).join(''):loaded?
      '<div class="dc-empty"><strong>安排第一个打卡任务</strong><p>把目标定小一些，例如读 10 分钟或写一段日记。</p><button type="button" data-dc-new class="quiet">添加任务</button></div>':'';
    const archived=tasks.filter(task=>task.archived);
    $('archived').hidden=!archived.length;
    $('archive-title').textContent=`已归档任务（${archived.length}）`;
    $('archive-list').innerHTML=archived.map(task=>taskCard(task)).join('');
  }

  function taskCard(task) {
    const id=esc(task.id), done=checked(task), stage=bestStep(task);
    const busy=writeJob?'disabled':'';
    const action=task.archived
      ? `<button type="button" class="quiet" data-dc-restore="${id}" ${busy}>恢复</button>`
      : `<button type="button" class="${done?'quiet is-done':'primary'}" data-dc-check="${id}" aria-pressed="${done}" aria-label="${esc((done?'撤销今日打卡：':'今日打卡：')+task.title)}" ${busy}>${done?'✓ 已打卡':'打卡'}</button>`;
    return `<article class="dc-task" data-tier="${stage?.days||0}"><span class="dc-task-mark" aria-hidden="true">${stage?.mark||'✓'}</span><div class="dc-task-copy"><button type="button" data-dc-review="${id}" class="dc-task-title">${esc(task.title)}</button>${task.description?`<p>${esc(task.description)}</p>`:''}<span class="dc-task-streak">连续 <strong>${task.current_streak}</strong> 天${stage?' · '+stage.name:''}</span></div><div class="dc-task-actions">${action}<button type="button" class="quiet dc-edit" data-dc-edit="${id}" aria-label="${esc('编辑：'+task.title)}" ${busy}>编辑</button></div></article>`;
  }

  function renderMonth() {
    const task=tasks.find(item=>item.id===taskID);
    $('review').hidden=!task;
    $('month-empty').hidden=!!task||!loaded;
    if(!task)return;
    $('review-task').innerHTML=tasks.map(item=>`<option value="${esc(item.id)}">${esc(item.title)}${item.archived?'（已归档）':''}</option>`).join('');
    $('review-task').value=task.id;
    const first=dayDate(month+'-01'), year=first.getUTCFullYear(), number=first.getUTCMonth();
    const days=new Date(Date.UTC(year,number+1,0)).getUTCDate();
    const count=new Set(task.checkins.filter(day=>day.startsWith(month)&&day>=task.start_date&&day<=task.today));
    $('month-title').textContent=`${year}年${number+1}月`;
    $('month-prev').disabled=month<=task.start_date.slice(0,7);
    $('month-next').disabled=month>=task.today.slice(0,7);
    let cells='<span aria-hidden="true"></span>'.repeat((first.getUTCDay()+6)%7), elapsed=0;
    for(let number=1;number<=days;number++){
      const day=month+'-'+String(number).padStart(2,'0');
      const eligible=day>=task.start_date&&day<=task.today;
      const hit=count.has(day),state=hit?'已打卡':eligible?(day===task.today?'今天待打卡':'未打卡'):'不可打卡';
      if(eligible)elapsed++;
      const name=`${number}日，${state}`;
      cells+=eligible
        ? `<button type="button" class="dc-day ${hit?'is-checked':''} ${day===task.today?'is-today':''}" aria-label="${name}" data-dc-day="${day}">${number}${hit?'<small aria-hidden="true">✓</small>':''}</button>`
        : `<span class="dc-day is-outside" aria-label="${name}">${number}</span>`;
    }
    $('calendar').innerHTML=cells;
    $('month-summary').textContent=`本月已打卡 ${count.size} / ${elapsed} 天${elapsed?' · 完成率 '+Math.round(count.size*100/elapsed)+'%':''}`;
    $('month-help').textContent=task.archived?'此任务已归档。恢复后可补记或撤销。':'点日期补记或撤销。当天尚未打卡时，昨天的连续记录会保留到今天结束。';
    $('stats').innerHTML=[['当前连续',task.current_streak],['最长连续',task.longest_streak],['累计打卡',task.total]].map(([label,value])=>`<div><dt>${label}</dt><dd>${value}<small> 天</small></dd></div>`).join('');
    const next=steps.find(step=>step.days>task.current_streak);
    $('next-stage').textContent=next?`再连续打卡 ${next.days-task.current_streak} 天，达到 ${next.days} 天节点。`:'已达成百日里程碑。继续按适合自己的节奏打卡。';
    $('milestones').innerHTML=steps.map(step=>{
      const earned=task.longest_streak>=step.days;
      return `<li data-tier="${step.days}" class="${earned?'is-earned':''}"><span aria-hidden="true">${earned?step.mark:'○'}</span><strong>${step.days} 天 · ${step.name}</strong><small>${earned?'已达成':'待达成'}</small></li>`;
    }).join('');
  }

  function render() {
    panel.dataset.dcView=view;
    if(!tasks.some(task=>task.id===taskID)){
      taskID=(tasks.find(task=>!task.archived)||tasks[0])?.id||'';
      month=tasks.find(task=>task.id===taskID)?.today.slice(0,7)||'';
    }
    for(const tab of panel.querySelectorAll('[data-dc-view]')) tab.setAttribute('aria-pressed',String(tab.dataset.dcView===view));
    $('today').hidden=view!=='today';
    $('month').hidden=view!=='month';
    $('create').disabled=!loaded||!!writeJob;
    renderToday(tasks.filter(task=>!task.archived));
    if(view==='month')renderMonth();
  }

  async function load() {
    if(!verified()||!panel.classList.contains('active')||writeJob||fetchJob)return;
    const job=fetchJob={context:http.capture(),controller:new AbortController()};
    if(!loaded)status('正在读取打卡任务…');
    try {
      const fresh=await http.json(base,{context:job.context,signal:job.controller.signal,validate:rows=>{if(!Array.isArray(rows))throw Error();rows.forEach(verifyTask);}});
      if(fetchJob!==job||!http.current(job.context))return;
      tasks=fresh;loaded=true;status();render();
    }catch(error){
      if(fetchJob===job&&http.current(job.context))status(error.message,true);
    }finally{if(fetchJob===job)fetchJob=null;}
  }

  function switchView(next,id) {
    if(next!==view)$('celebration').hidden=true;
    view=next;
    if(id&&id!==taskID) {
      taskID=id;
      month=tasks.find(task=>task.id===id)?.today.slice(0,7)||'';
    }
    render();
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
    $('celebration-text').textContent=step.copy;
    banner.hidden=false;
    if(panel.classList.contains('active'))banner.scrollIntoView({block:'nearest'});
  }

  async function write(path, method, body, {note=$('status'), button, onSaved}={}) {
    if(!loaded||writeJob||!verified())return;
    const job=writeJob={context:http.capture()};
    fetchJob?.controller.abort();fetchJob=null;
    if(button)button.disabled=true;
    $('create').disabled=true;
    note.textContent='正在保存…';
    try {
      const task=await http.json(path,{method,body,context:job.context,validate:verifyTask});
      if(writeJob!==job||!http.current(job.context))return;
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
        writeJob=null;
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
    $('editor-status').textContent='';
    $('archive-action').hidden=!task||task.archived;
    if(!editor.open)editor.showModal();
  }

  function editDay(day) {
    const task=tasks.find(item=>item.id===taskID);
    if(!task||writeJob)return;
    selectedDay={taskID,day};
    $('day-title').textContent=formatDay.format(dayDate(day));
    $('day-detail').textContent=`${task.title} · ${checked(task,day)?'已打卡':'未打卡'}`;
    $('day-status').textContent='';
    $('day-check').hidden=task.archived;
    $('day-check').textContent=checked(task,day)?'撤销打卡':day===task.today?'确认打卡':'补记打卡';
    dayDialog.showModal();
  }

  async function changeCheck(task,day,button) {
    if(!task||task.archived||writeJob)return;
    const isCheck=!checked(task,day), inside=dayDialog.open;
    const updated=await write(taskPath(task)+'/checkins/'+day,'PUT',{checked:isCheck},{
      note:inside?$('day-status'):$('status'),button,
      onSaved:(saved,context)=>{
        if(inside)dayDialog.close();
        status(isCheck?(day===saved.today?'今日打卡已记录。':'已补记这一天。'):'已撤销这一天的打卡。');
        if(isCheck)trackMilestone(task,saved,day,context);
        else if(announcedTask===task.id)$('celebration').hidden=true;
      },
    });
    if(updated) {
      const selector=inside?`[data-dc-day="${CSS.escape(day)}"]`:`[data-dc-check="${CSS.escape(task.id)}"]`;
      panel.querySelector(selector)?.focus({preventScroll:true});
    }
  }

  $('create').addEventListener('click',()=>startEditor());
  $('retry').addEventListener('click',load);
  $('celebration-close').addEventListener('click',()=>$('celebration').hidden=true);
  $('review-task').addEventListener('change',event=>switchView('month',event.target.value));
  for(const [button,delta] of [[$('month-prev'),-1],[$('month-next'),1]])button.addEventListener('click',()=>{
    const target=dayDate(month+'-01');target.setUTCMonth(target.getUTCMonth()+delta);month=iso(target).slice(0,7);renderMonth();
  });
  $('form').addEventListener('submit',async event=>{
    event.preventDefault();
    const current=draft;
    if(!current||writeJob)return;
    const details={title:$('name').value.trim(),description:$('description').value.trim()};
    if(!details.title){$('editor-status').textContent='请输入任务名称。';return;}
    const payload=current.task?details:(current.original||{...details,id:current.id,icon:'write'});
    if(!current.task)current.original=payload;
    $('name').disabled=$('description').disabled=true;
    let saved=false;
    await write(current.task?taskPath(current.task):base,current.task?'PATCH':'POST',payload,{
      note:$('editor-status'),button:$('save'),
      onSaved:()=>{
        saved=true;editor.close();status(current.task?'任务已更新。':'任务已创建，可以打卡了。');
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
    if(!task||writeJob||!window.confirm('归档这个任务？已有记录仍可在月度回顾查看。'))return;
    write(taskPath(task)+'/archive','PATCH',{archived:true},{
      note:$('editor-status'),button:$('archive-action'),onSaved:()=>{editor.close();status('任务已归档。');},
    });
  });
  for(const [dialog,close] of [[editor,$('editor-close')],[dayDialog,$('day-close')]]){
    close.addEventListener('click',()=>{if(!writeJob)dialog.close();});
    dialog.addEventListener('cancel',event=>{if(writeJob)event.preventDefault();});
  }
  $('day-check').addEventListener('click',event=>{
    if(selectedDay)changeCheck(tasks.find(task=>task.id===selectedDay.taskID),selectedDay.day,event.currentTarget);
  });
  panel.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;
    const {dcView,dcReview,dcCheck,dcEdit,dcRestore,dcDay,dcNew}=button.dataset;
    const task=tasks.find(task=>task.id===(dcCheck||dcEdit||dcRestore));
    if(dcView)switchView(dcView);
    else if(dcReview)switchView('month',dcReview);
    else if(dcNew!==undefined)startEditor();
    else if(dcEdit&&task)startEditor(task);
    else if(dcCheck&&task)changeCheck(task,task.today,button);
    else if(dcDay)editDay(dcDay);
    else if(dcRestore&&task)write(taskPath(task)+'/archive','PATCH',{archived:false},{button,onSaved:()=>status('任务已恢复。')});
  });

  new MutationObserver(load).observe(panel,{attributes:true,attributeFilter:['class']});
  document.addEventListener('daynest:account-ready',load);
  document.addEventListener('daynest:account-leaving',()=>{
    fetchJob?.controller.abort();fetchJob=null;writeJob=null;tasks=[];loaded=false;taskID=month='';view='today';
    editor.close();dayDialog.close();draft=selectedDay=null;
    $('name').value=$('description').value='';
    $('save').disabled=$('archive-action').disabled=$('day-check').disabled=false;
    $('archived').open=false;$('celebration').hidden=true;status();render();
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
  window.setInterval(()=>{if(!document.hidden)load();},60000);
  render();load();
})();
