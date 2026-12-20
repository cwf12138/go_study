export function installPlaces({panel,selectView,icon,escape,localDay}) {
  const $ = selector => panel.querySelector(selector);
  const home = $('#trail-visited');
  const hub = $('.trail-place-hub');
  hub.classList.add('atlas-book');
  const search = $('#visited-search'), list = $('#visited-list'), status = $('#visited-status');
  home.removeAttribute('role');
  home.setAttribute('aria-label','地点簿');
  home.removeAttribute('aria-labelledby');
  home.insertAdjacentHTML('afterbegin',`
    <section class="wander" aria-label="足迹概览">
      <div class="walk-top"><span id="walk-day"></span><button id="walk-history">${icon('history')}时间线</button></div>
      <div class="walk-summary">
        <div id="book-stats"></div>

      </div>
      <div class="walk-primary">
        <button id="walk-here">${icon('locate-fixed')}<span>定位打卡</span></button>
        <button id="walk-stop" hidden>取消</button>
      </div>

      <div class="walk-links"><button id="walk-local">${icon('shopping-bag')}商场打卡<small>本机</small></button><button id="walk-type">${icon('pencil')}手动补记</button></div>
      <div id="walk-result" role="status" hidden></div>
    </section>
    <div class="book-heading"><h2>我的地点</h2>
      <div class="walk-order" role="group" aria-label="地点排序"><button id="book-recent">最近</button><button id="book-order">常去</button></div>
    </div>
    <label class="book-filter">${icon('search')}</label>
    <div id="book-cities" aria-label="按城市筛选"></div>
    <dialog id="walk-sheet" class="mobile-product-sheet" aria-labelledby="walk-title">
      <header><h2 id="walk-title">选择地点</h2><button type="button" data-stop>取消</button></header>
      <p id="walk-caption"></p>
    </dialog>`);
  $('.book-filter').append(search);
  search.hidden=false;
  search.placeholder='搜索地点或城市';
  $('.trail-records').insertAdjacentHTML('beforebegin',`<div class="book-back" hidden><button id="book-return">${icon('chevron-left')}我的地点</button><button id="book-add">${icon('plus')}补记</button></div>`);
  let previous='visited', listScroll=0, historyScroll=0;
  panel.addEventListener('click', event=>{
    if(!hub.classList.contains('atlas-book'))return;
    const entry=event.target.closest('[data-trail-visit],[data-trail-mall-visit]');
    if(!entry&&!event.target.closest('#walk-history'))return;
    previous=entry?.closest('#trail-history')?'timeline':'visited';
    if(previous==='visited')listScroll=window.scrollY;
    else historyScroll=window.scrollY;
    hub.dataset.visit=entry?.dataset.trailVisit||entry?.dataset.trailMallVisit||'';
  },true);
  $('#book-return').onclick=()=>{
    const next=previous;
    previous='visited';
    selectView(next);
    window.scrollTo({top:next==='visited'?listScroll:historyScroll,behavior:'instant'});
  };
  $('#book-add').onclick=()=>$('#trail-add-checkin').click();
  $('#walk-history').onclick=()=>selectView('timeline');
  $('#walk-type').onclick=()=>$('#trail-add-checkin').click();
  const result=$('#walk-result'), here=$('#walk-here'), mall=$('#walk-local');
  let all=[], city='', frequent=false, job, receipt, mallReady=false;
  const pretty = item=>window.DaynestQuickVisit.displayTitle(item.title);
  const cityOf = item=>(item.mall||item.checkin).city?.trim().replace(/市$/,'') || '未标城市';
  const link = (item)=>`data-trail-${item.mall?'mall-':''}visit="${escape((item.mall||item.checkin).id)}"`;
  function filter(){
    const term=search.value.trim().toLowerCase();
    const matches=all.filter(({item})=>(!city||city===cityOf(item)) &&
      [item.title,(item.mall||item.checkin).city,item.mall?'商场':''].join(' ').toLowerCase().includes(term));
    if(frequent) matches.sort((a,b)=>b.count-a.count);
    $('#book-recent').setAttribute('aria-pressed',String(!frequent));
    if(!frequent && receipt){
      const index=matches.findIndex(({item})=>(item.mall||item.checkin).id===receipt.id);
      if(index>0)matches.unshift(...matches.splice(index,1));
    }
    $('#book-order').setAttribute('aria-pressed',String(frequent));
    const today=localDay(new Date());
    list.innerHTML=matches.map(({item,count,days})=>{
      const name=pretty(item), date=item.day===today?'今天':item.day.replaceAll('-','.');
      const glyph=item.mall?'shopping-bag':/园|山|湖|海|江|岛/.test(name)?'compass':'map-pin';
      return `<article class="book-entry" data-type="${glyph}">
        <button ${link(item)}>
          <span class="book-stamp">${icon(glyph)}</span>
          <span><strong>${escape(name)}</strong><small>${escape(cityOf(item))} · ${escape(date)}${item.mall?' · 本机':''}</small></span>
          <b>${count} 次</b>${icon('chevron-right')}
        </button>
        ${count>1?`<details><summary>到访日期</summary>${days.map(d=>`<time>${escape(d)}</time>`).join('')}</details>`:''}
      </article>`;
    }).join('') || (all.length?'<p>没有匹配的地点</p><button id="walk-clear">清除筛选</button>':status.textContent?'':`<div class="walk-empty">${icon('footprints')}<strong>还没有足迹</strong></div>`);
  }
  list.addEventListener('click',event=>{
    if(event.target.id!=='walk-clear')return;
    search.value='';city='';cities();filter();
  });
  function cities(){
    const counts=new Map();
    for(const {item} of all) counts.set(cityOf(item),(counts.get(cityOf(item))||0)+1);
    if(!counts.has(city)) city='';
    $('#book-cities').innerHTML=counts.size<2?'':['',...counts.keys()].map(c=>`<button data-city="${escape(c)}" aria-pressed="${city===c}">${escape(c||'全部')} ${counts.get(c)||all.length}</button>`).join('');
    return counts.size-Number(counts.has('未标城市'));
  }
  $('#book-cities').onclick=e=>{
    const target=e.target.closest('[data-city]');
    if(!target)return;
    city=target.dataset.city;
    for(const chip of $('#book-cities').children)chip.setAttribute('aria-pressed',String(chip===target));
    target.scrollIntoView({block:'nearest',inline:'nearest'});
    filter();
  };
  $('#book-order').onclick=()=>{frequent=true;filter();};
  $('#book-recent').onclick=()=>{frequent=false;filter();};
  $('#walk-stop').onclick=cancel;
  function controls(){
    here.disabled=!!job;
    mall.disabled=!!job||!mallReady;
    $('#walk-type').disabled=!!job;
    $('#walk-stop').hidden=!job||!!job.saving||!!job.choose;
    here.querySelector('span').textContent=job ? (job.saving?'正在保存…':job.choose?'等待选择地标':'正在识别地标…') : '定位打卡';
    here.classList.toggle('locating',!!job&&!job.choose);

  }
  function feedback(text){
    result.hidden=false;
    const message=document.createElement('span');
    message.textContent=text;
    result.replaceChildren(message);
  }

  const landmarkEnd=/(?:广场|商场|商厦|商店|商贸城|购物中心|购物公园|万象城|商圈|百货|天地|大厦|博物馆|纪念馆|美术馆|图书馆|体育馆|公园|游乐园|景区|风景区|风景名胜区|古镇|寺|塔|宫|城堡|剧院|酒店|学校|大学|医院|机场|车站|乐园|动物园|植物园|书店|mall|plaza)$/i;
  function landmark(raw,pos){
    let name=String(raw||'').trim().replace(/^.*(?:街道|大道|路|街|巷|弄)\s*[0-9甲乙丙一二三四五六七八九十-]+号\s*/,'');
    if(!name||name.length>100||name===pos.city||name===pos.street||/^待命名|^(?:中国|当前位置|未知地点|附近)$/.test(name))return '';
    if(/(?:路|街|巷|弄|大道)(?:与|和|交|往|[东西南北]向|[东西南北]段|[（(]|\s*\d)|(?:交叉口|十字路口|交汇处|[东西南北]侧|\d+米|无名道路|道路)$/.test(name))return '';
    if(!/[a-z\u3400-\u9fff]/i.test(name)||/^[\d一二三四五六七八九十甲乙丙A-Z-]+(?:号|栋|幢|单元|楼|座|层|室|区|门)?$/i.test(name))return '';
    if(/(?:路|街|街道|巷|弄|胡同|大道|公路|高速|辅道|国道|省道|路段|路口|交叉口|拐角|交汇处|立交桥|公交站|停车场|附近|市|省|自治区|县|区|乡|镇|村|社区|号)(?:口|旁|内|附近|[东西南北]侧|[\d-]+(?:号|米)?)?$/.test(name)&&!landmarkEnd.test(name))return '';
    if(/(?:路|街|道|巷|弄).*(?:号|路口|交叉|交汇)|(?:^|\s)(?:street|st|road|rd|ave|avenue|lane|blvd|highway)\.?(?:\s+\d+)?$|^[GXS]\d{2,}/i.test(name))return '';
    return name;
  }
  function distance(pos,p){
    return Math.round(111320*Math.hypot(p.lat-pos.lat,(p.lng-pos.lng)*Math.cos(pos.lat*Math.PI/180)));
  }
  function chooseName(current,pos,kind){
    const address=(pos.address||'').trim();
    const tail=address.split(/(?:路|街|大道|巷|弄)\s*[\d甲乙丙-]+号/).pop().trim();
    const namedAddress=landmarkEnd.test(tail)&&!/[省市]|(?:路|街|巷|弄)\s*\d/.test(tail)?tail:'';
    const names=[pos.area,pos.poi,pos.name,namedAddress].map(v=>landmark(v,pos)).filter(Boolean);
    const primary=names.find(v=>landmarkEnd.test(v))||names[0];
    const mallLike=v=>/商场|商厦|购物|广场|中心|百货|天地|万象|商贸|mall|plaza/i.test(v);
    const choices=[...new Set(names.filter(v=>kind!=='mall'||mallLike(v)))];
    const ambiguous=choices.some(v=>!primary.includes(v)&&!v.includes(primary));
    if(primary && !ambiguous && !(pos.accuracy>100) && (kind!=='mall'||mallLike(primary)))return primary;
    return new Promise(resolve=>{
      const sheet=$('#walk-sheet');
      $('#walk-title').textContent=kind==='mall'?'选择所在商场':'选择所在地标';
      const form=document.createElement('form');
      form.className='walk-picker';
      form.innerHTML='<div class="walk-suggestions"></div><input aria-label="地标名称" placeholder="输入商场、景点或建筑名称" maxlength="100" required><button type="submit">保存打卡</button><small role="status"></small>';
      sheet.append(form);
      const input=form.querySelector('input'), note=form.querySelector('small'), seen=new Set();
      const finish=name=>{
        if(job!==current||!current.choose)return;
        current.choose=null;
        current.request?.abort();
        sheet.close();
        form.remove();
        resolve(name);
      };
      function add(value,caption=''){
        const name=landmark(value,pos);
        if(!name||seen.has(name)||seen.size>=8)return;
        seen.add(name);
        const button=document.createElement('button');
        button.type='button';
        button.innerHTML=icon(kind==='mall'?'shopping-bag':'map-pin');
        const label=document.createElement('span');
        label.textContent=name;
        button.append(label);
        if(caption){
          const hint=document.createElement('small');hint.textContent=caption;button.append(hint);
        }
        button.insertAdjacentHTML('beforeend',icon('chevron-right'));
        button.onclick=()=>finish(name);
        form.firstElementChild.append(button);
      }
      for(const v of [...names,...(pos.nearby||[])])add(v);

      for(const {item} of all){
        const p=item.checkin?.location||item.mall?.place;
        if(p&&(p.coordinate||p.coordinateSystem)===pos.coordinate&&distance(pos,p)<=250)add(item.title,'去过 · '+distance(pos,p)+' 米');
      }
      current.choose=finish;
      controls();
      $('#walk-caption').textContent=[pos.city,seen.size?'附近地标':'未识别到地标'].filter(Boolean).join(' · ');
      sheet.querySelector('[data-stop]').onclick=()=>finish('');
      sheet.onclose=()=>{if(!sheet.open)finish('');};
      sheet.onclick=e=>{if(e.target===sheet && e.clientY<sheet.getBoundingClientRect().top)finish('');};
      sheet.showModal();
      sheet.scrollTop=0;
      form.onsubmit=e=>{
        e.preventDefault();
        const name=landmark(input.value,pos);
        if(name)finish(name);
        else note.textContent='请填写具体地标名，不能只填道路或门牌号。';
      };
      if(pos.coordinate==='wgs84'){
        const lookup=document.createElement('button');
        lookup.type='button';lookup.textContent='查找附近地标';
        form.firstElementChild.after(lookup);
        note.textContent='点击查找会把坐标发送至 Photon 地图服务。';
        lookup.onclick=async()=>{
          lookup.disabled=true;
          const request=current.request=new AbortController();
          const timer=setTimeout(()=>request.abort(),6500);
          note.textContent='正在查找附近地标…';
          try{
            const query=new URLSearchParams({lat:pos.lat.toFixed(5),lon:pos.lng.toFixed(5),radius:'0.35',limit:'30',lang:'zh'});
            const res=await fetch('https://photon.komoot.io/reverse?'+query,{signal:request.signal,referrerPolicy:'no-referrer'});
            if(!res.ok)throw Error();
            const data=await res.json();
            if(job!==current||!current.choose)return;
            const before=seen.size;
            const places=[];
            for(const f of data.features||[]){
              const p=f.properties||{}, [lng,lat]=f.geometry?.coordinates||[];
              if(!p.name||['highway','boundary','place','addr','railway'].includes(p.osm_key)||['street','city','district','county','state','country'].includes(p.type))continue;
              const d=distance(pos,{lng,lat});
              if(d<=350)places.push({name:p.name,d,rank:mallLike(p.name)?0:landmarkEnd.test(p.name)?1:2});
            }
            places.sort((a,b)=>a.rank-b.rank||a.d-b.d).forEach(p=>add(p.name,'约 '+p.d+' 米'));
            note.textContent=seen.size===before?'没有更多地标':'';
          }catch{note.textContent='暂时无法查询附近地标';}
          finally{clearTimeout(timer);lookup.disabled=false;}
        };
      }
    });
  }
  async function capture(kind){
    if(job)return;
    const current=job={kind};
    controls();
    receipt=null;
    result.hidden=true;
    try{
      document.dispatchEvent(new CustomEvent('daynest:footprint-action',{detail:{kind,instant:true,accept:options=>current.options=options}}));
      if(!current.options)throw Error('暂时无法记录，请稍后重试。');
      const pos=await window.DaynestCheckinMap.locate();
      if(job!==current)return;
      const {lat,lng,coordinate}=pos;
      if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180||!['gcj02','wgs84'].includes(coordinate))throw Error('位置无效，请重试或手动补记。');
      const title=await chooseName(current,pos,kind);
      if(!title||job!==current)return;
      current.saving=true; controls();
      const saved=await current.options.save(title,pos);
      if(job!==current||!saved)return;
      receipt=saved;
      city='';search.value='';frequent=false;
      cities();filter();
      feedback((saved.duplicate?'今天已记过 · ':'已记下 · ')+window.DaynestQuickVisit.displayTitle(title));
      const edit=document.createElement('button');
      edit.textContent='修改';
      edit.onclick=()=>{receipt?.edit();result.hidden=true;};
      result.append(edit);
      $('#book-cities').scrollLeft=0;
    }catch(error){
      if(job===current) feedback(error.name==='AbortError'?'保存超时，请先检查记录。':error.message||'无法定位，可手动补记。');
      if(job===current && kind==='mall'){
        const manual=document.createElement('button');
        manual.textContent='手动记商场';
        manual.onclick=()=>current.options?.manual();
        result.append(manual);
      }
    }finally{
      if(job===current){job=null;controls();}
    }
  }
  here.onclick=()=>capture('checkin');
  mall.onclick=()=>capture('mall');
  function cancel(){
    if(job&&!job.saving){
      job.request?.abort();
      job.choose?.('');
      result.hidden=true;
      job=null;
      window.DaynestCheckinMap.cancelLocate?.().catch(()=>{});
      controls();
    }
  }
  new MutationObserver(()=>{if(!panel.classList.contains('active')){cancel();result.hidden=true;receipt=null;}else updateDay();}).observe(panel,{attributes:true,attributeFilter:['class']});
  function show(next){
    if(next!=='visited'){cancel();result.hidden=true;receipt=null;}
    if(next==='visited'||next==='timeline') delete hub.dataset.visit;
    hub.dataset.page=next;
    if(next==='visited')previous='visited';
    $('#book-return').lastChild.textContent=previous==='timeline'?'时间线':'我的地点';
    $('.book-back').hidden=next==='visited';
    if(next!=='visited'&&hub.classList.contains('atlas-book'))window.scrollTo({top:0,behavior:'instant'});
    $('#book-add').hidden=next==='timeline';
    $('#book-add').lastChild.textContent=next==='mall'?'补记商场':'补记地点';
    updateDay();
  }
  function updateDay(){
    $('#walk-day').textContent=new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'}).replace('星期',' · 星期');
  }
  show('visited');controls();
  return {show,reset(){
    cancel();job=null;receipt=null;mallReady=false;frequent=false;city='';listScroll=historyScroll=0;
    result.replaceChildren();result.hidden=true;controls();
  },render(groups,pending,failed,localReady){
    all=groups;
    if(receipt && !all.some(({item})=>(item.mall||item.checkin).id===receipt.id && item.title===receipt.title)){
      receipt=null;result.hidden=true;
    }
    mallReady=localReady;
    controls();
    status.textContent=failed?failed+'记录暂时无法读取。':pending?'正在读取…':'';
    if(failed){
      const retry=document.createElement('button');
      retry.textContent='重新读取';
      retry.onclick=()=>selectView('visited');
      status.append(retry);
    }
    const n=cities();
    const visits=all.reduce((s,g)=>s+g.count,0);
    $('#book-stats').innerHTML=[[all.length,'地点'],[n,'城市'],[visits,'到访']].map(([value,label])=>
      `<div><strong>${pending&&!all.length?'—':value}</strong><small>${label}</small></div>`).join('');
    $('.walk-order').hidden=!all.length;
    $('.book-filter').hidden=!all.length;
    filter();
  }};
}
