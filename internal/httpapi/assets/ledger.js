(() => {
  'use strict';
  const $ = id => document.getElementById('balance-' + id);
  const panel = document.getElementById('panel-ledger'), http = window.DaynestHTTP;
  const historyButton = document.getElementById('ledger-history');
  const today = () => {
    const d = new Date();
    return new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
  };
  function cents(text) {
    if (!/^-?\d{1,9}(?:\.\d{1,2})?$/.test(text.trim())) throw Error('请填写金额，最多保留两位小数');
    const n = Math.round(Number(text)*100);
    if (Math.abs(n)>10000000000) throw Error('单个账户余额不能超过一亿元');
    return n;
  }
  const money = n => (n<0?'−':'')+'¥'+(Math.abs(n)/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const csv = s => '"'+String(s).replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
  const change = n => (n>0?'+':'')+money(n);
  let ctx, key, cloud, busy=false, dirty=false, loaded=false, day, days=[], old=[], local=[];
  const status = value => $('status').textContent = value;
  const current = () => days.find(d=>d.date===day);
  const prior = () => days.find(d=>d.date<day);
  const sort = () => days.sort((a,b)=>b.date.localeCompare(a.date));
  const locked = value => {
    busy=value;
    $('fields').disabled=value||!loaded;
    historyButton.disabled=value||!loaded;
    $('all').disabled=value||!loaded;
    $('reload').disabled=value;
  };
  function add(name='', amount=null) {
    const row=document.createElement('div');
    row.className='balance-row';
    row.innerHTML='<input aria-label="账户名称" placeholder="账户名称" maxlength="24" required>'+
      '<label>¥<input aria-label="余额" inputmode="decimal" placeholder="0.00" autocomplete="off"></label>'+
      '<button type="button" title="移除账户" aria-label="移除账户"></button>';
    const [title,input]=row.querySelectorAll('input');
    title.value=name;
    input.value=amount===null?'':(amount/100).toFixed(2);
    input.onfocus=()=>input.select();
    const remove=row.querySelector('button');
    remove.append(window.DaynestIcons.create('x'));
    remove.onclick=()=>{
      if (input.value && !confirm('从当天记录中移除“'+title.value+'”？其他日期保持不变。')) return;
      row.remove(); edited();
    };
    $('rows').append(row);
    return title;
  }
  function values() {
    const balances=[], names=new Set();
    for(const row of $('rows').children){
      const [title,input]=row.querySelectorAll('input');
      const name=title.value.trim();
      if(!name) throw Error('请填写账户名称');
      if(names.has(name.toLowerCase())) throw Error('账户名称重复，请区分不同账户');
      names.add(name.toLowerCase());
      if(!input.value.trim()) {
        if(input.dataset.required) throw Error('请填入余额，空账户可填 0');
        continue;
      }
      balances.push({name,amount:cents(input.value)});
    }
    return balances;
  }
  function update(){
    const prev=prior(), record=current();
    $('add').disabled=$('rows').childElementCount>=50;
    for(const button of $('rows').querySelectorAll('button')) button.disabled=$('rows').childElementCount===1;
    $('state').textContent=dirty?'未保存':record?(record.local?'仅存本机':'已保存'):prev?'沿用上次':'待记录';
    $('save').textContent=record&&!dirty?record.local&&cloud?'同步当天余额':'已保存':record?'更新余额':'保存余额';
    $('save').disabled=!!record&&!dirty&&!(record.local&&cloud);
    let total=null;
    try{
      const rows=values();
      if(rows.length) total=rows.reduce((n,r)=>n+r.amount,0);
    }catch{}
    $('total').textContent=total===null?'—':money(total);
    $('delta').textContent=prev?'较 '+prev.date.slice(5).replace('-','月')+'日  '+(total===null?'—':change(total-prev.amount)):'首次记录';
  }
  function edited(){dirty=true;status('');update();}
  function dayRows(items){
    return items.map(item=>{
      const prev=days[days.indexOf(item)+1];
      return '<button type="button" class="balance-day" data-date="'+esc(item.date)+'"><span>'+esc(item.date)+'<small>'+item.balances.length+' 个账户'+(item.local?' · 本机':'')+'</small></span><b>'+money(item.amount)+'<small>'+(prev?change(item.amount-prev.amount):'首次记录')+'</small></b></button>';
    }).join('');
  }
  function show(date){
    day=date; dirty=false;
    $('date').value=day;
    $('date').max=today();
    $('next').disabled=day>=today();
    $('prev').disabled=day<='2000-01-01';
    $('today').disabled=day===today();
    $('rows').replaceChildren();
    const source=current()||prior()||days.at(-1);
    if(source) for(const b of source.balances) {
      add(b.name,source.date>day?null:b.amount);
      if(source.date<=day) $('rows').lastChild.querySelector('label input').dataset.required='true';
    }
    else for(const name of ['微信','支付宝','银行卡']) add(name);
    $('days').innerHTML=dayRows(days.slice(0,3));
    $('recent').hidden=!days.length;
    $('reload').hidden=true;
    status(cloud?'':'当前服务器尚未升级，余额仅保存在本机');
    update();
  }
  const discard=()=>!dirty||confirm('放弃当前未保存的余额修改？');
  function choose(date){
    if(busy||!date||date>today()||date<'2000-01-01'||!discard()){$('date').value=day;return;}
    $('history').close(); show(date);
    panel.scrollIntoView({block:'start'});
  }
  function shift(n){
    const d=new Date(day+'T12:00:00Z');
    d.setUTCDate(d.getUTCDate()+n);
    choose(d.toISOString().slice(0,10));
  }
  $('date').onchange=e=>choose(e.target.value);
  $('prev').onclick=()=>shift(-1);
  $('next').onclick=()=>shift(1);
  $('today').onclick=()=>choose(today());
  $('rows').oninput=e=>{
    if(!e.target.closest('label')) e.target.parentElement.querySelector('label input').dataset.required='true';
    edited();
  };
  $('add').onclick=()=>{
    add().focus();
    $('rows').lastChild.querySelector('label input').dataset.required='true';
    edited();
  };
  function reset(){
    ctx=null; days=[];old=[];local=[];dirty=loaded=false;
    $('history').close();
    for(const id of ['rows','days','list','old','total','delta','state','status']) $(id).replaceChildren();
    locked(false);
  }
  async function load(){
    const owner=http.capture();
    if(!owner.userID||busy) return;
    ctx=owner; key='daynest.balances.v1.'+JSON.stringify([owner.server,owner.userID]);
    locked(true);status('正在读取余额…');
    try{
      const response=await http.json('/api/v1/ledger',{context:owner,envelope:true});
      if(owner!==ctx||!http.current(owner))return;
      cloud=response.daily_balances===true;
      days=response.data.filter(x=>x.kind==='balance');
      old=response.data.filter(x=>x.kind!=='balance'&&!x.archived);
      local=JSON.parse(localStorage.getItem(key)||'[]');
      for(const item of local) if(!days.some(x=>x.date===item.date)) days.push(item);
      sort();loaded=true;show(day||today());
    }catch(e){
      if(ctx===owner){status('读取失败，'+e.message);$('reload').hidden=false;}
    }finally{if(ctx===owner)locked(false);}
  }
  $('form').onsubmit=async e=>{
    e.preventDefault();
    const owner=ctx;
    if(busy||!loaded||!http.current(owner))return;
    try{
      const balances=values();
      if(!balances.length)throw Error('请至少填写一个账户余额');
      const item={date:day,kind:'balance',balances,revision:current()?.revision||0};
      locked(true);status('正在保存…');
      let saved;
      if(cloud){
        saved=await http.json('/api/v1/ledger/balance-'+day,{method:'PUT',context:owner,body:item});
        if(ctx!==owner||!http.current(owner))return;
        if(saved?.date!==day||saved.kind!=='balance'||!saved.balances?.length)throw Error('请重新加载核对保存结果');
      }else{
        saved={...item,local:true,amount:balances.reduce((n,b)=>n+b.amount,0)};
      }
      if(!cloud||current()?.local){
        const next=local.filter(x=>x.date!==day);
        if(!cloud) next.push(saved);
        localStorage.setItem(key,JSON.stringify(next));local=next;
      }
      days=days.filter(x=>x.date!==day);days.push(saved);sort();show(day);
    }catch(err){
      if(ctx===owner){status(err.message);$('reload').hidden=false;}
    }finally{if(ctx===owner)locked(false);}
  };
  $('reload').onclick=()=>{if(discard())load();};
  function history(){
    const month=$('month').value;
    $('list').innerHTML=dayRows(days.filter(d=>d.date.startsWith(month)))||'<p>本月暂无余额记录</p>';
    const rows=old.filter(d=>d.date.startsWith(month));
    $('legacy').hidden=!rows.length;
    $('old').innerHTML=rows.map(d=>'<p>'+esc(d.date)+' · '+esc(d.account)+' '+esc(d.category)+' · '+({budget:'预算',income:'收入',expense:'支出'}[d.kind]||'')+money(d.amount)+' '+esc(d.note)+'</p>').join('');
    $('export').disabled=!days.length;
  }
  historyButton.onclick=$('all').onclick=()=>{
    if(!loaded||busy)return;
    $('month').value=day.slice(0,7);history();$('history').showModal();
  };
  $('month').onchange=history;
  $('close').onclick=()=>$('history').close();
  for(const id of ['days','list']) $(id).onclick=e=>{
    const target=e.target.closest('[data-date]');
    if(target)choose(target.dataset.date);
  };
  $('export').onclick=()=>{
    const rows=days.flatMap(d=>d.balances.map(b=>[d.date,csv(b.name),(b.amount/100).toFixed(2)].join(',')));
    const url=URL.createObjectURL(new Blob(['\uFEFF日期,账户,余额（元）\r\n'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='每日余额.csv';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  };
  function enter(){
    if(ctx&&!http.current(ctx)){reset();day=null;}
    if(!panel.classList.contains('active'))return;
    if(!loaded&&!busy)load();
    else if(!dirty&&!busy&&day&&$('date').max!==today())show(today());
  }
  document.addEventListener('daynest:account-leaving',()=>{reset();day=null;});
  document.addEventListener('daynest:account-ready',enter);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)enter();});
  new MutationObserver(enter).observe(panel,{attributes:true,attributeFilter:['class']});
  window.DaynestUI?.registerGuard?.('ledger',()=>dirty||busy);
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  enter();
})();