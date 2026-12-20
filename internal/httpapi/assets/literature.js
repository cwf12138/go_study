(() => {
  "use strict";
  const state = { token:"", initialized:false, loading:false, mode:"books", catalog:[], catalogMeta:{}, shelf:[], classics:[], studies:[], overview:{}, currentReading:null, content:null, page:0, currentWork:null, currentStudy:null, translationVisible:true, readerStarted:0, saveTimer:null, classicQuery:"", dynasty:"", genre:"" };
  const online = { works: new Map(), offset: 0, next: 0, favorites: false, run: 0, timer: null };
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const escapeHTML = (value) => String(value ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;");
  let literatureWriteTail=Promise.resolve();
  async function literatureAPI(path, options={}) {
    const token=localStorage.getItem("studyflow.token")||"";
    const execute=async()=>{
      if(token!==(localStorage.getItem("studyflow.token")||""))throw new Error('账号已切换，请重新打开阅读书房');
      const result=await literatureRequest(path,options);
      if(token!==(localStorage.getItem("studyflow.token")||""))throw new Error('账号已切换，已忽略旧响应');
      return result;
    };
    if(!options.method || options.method==='GET')return execute();
    const pending=literatureWriteTail.then(execute);
    literatureWriteTail=pending.catch(()=>{});
    return pending;
  }
  async function literatureRequest(path, options={}) {
    const headers=new Headers(options.headers||{}),token=localStorage.getItem("studyflow.token")||"";
    if(token)headers.set("Authorization",`Bearer ${token}`);if(options.body)headers.set("Content-Type","application/json");
    const timeout=path.endsWith("/content")?60000:25000;
    const controller=new AbortController(),timer=window.setTimeout(()=>controller.abort(),timeout);
    try{const response=await fetch(path,{...options,headers,signal:controller.signal});if(response.status===204)return null;const payload=await response.json().catch(()=>({}));if(!response.ok)throw new Error(response.status===401?'登录已过期，请重新登录':payload?.error?.message||`请求失败（${response.status}）`);if(!payload||typeof payload!=="object"||!Object.hasOwn(payload,"data"))throw new Error("阅读服务返回格式不完整，请保留笔记后重试。");return payload.data}
    catch(error){if(error.name==='AbortError')throw new Error('请求超时，请检查网络后重试');throw error}
    finally{window.clearTimeout(timer)}
  }
  function notify(message,type="success"){if(window.DaynestUI)return window.DaynestUI.notify(message,type);const toast=$("#toast");if(!toast)return;toast.textContent=message;toast.className=`toast visible ${type==="error"?"error":""}`;window.setTimeout(()=>{if(toast.textContent===message)toast.className="toast"},3300)}
  function syncAccount(){const token=localStorage.getItem("studyflow.token")||"";if(token===state.token)return token;state.token=token;state.initialized=false;state.catalog=[];state.shelf=[];state.classics=[];state.studies=[];state.overview={};state.currentReading=null;state.content=null;state.currentWork=null;state.currentStudy=null;
    online.run++;online.works.clear();online.offset=online.next=0;online.favorites=false;
    window.clearTimeout(online.timer);$("#classics-online-grid").replaceChildren();
    $("#classics-online-favorites").setAttribute("aria-pressed","false");
    return token}
  const authorLabel=(book)=>(book.authors||[]).join(" · ")||"Unknown author";
  const shelfReading=(bookID)=>state.shelf.find((item)=>item.book?.id===bookID);
  const studyFor=(workID)=>state.studies.find((item)=>item.work_id===workID);
  const palette=(id)=>{const colors=[["#355b90","#182a4b"],["#8b553d","#3f2721"],["#4f6f60","#203a32"],["#65548f","#302746"],["#9a7538","#47381f"]];let hash=0;for(const char of id)hash=(hash*31+char.charCodeAt(0))>>>0;return colors[hash%colors.length]};
  function renderOverview(){const overview=state.overview||{};$("#lit-books-count").textContent=overview.books_in_shelf||0;$("#lit-completed-count").textContent=overview.books_completed||0;$("#lit-minutes-count").textContent=`${overview.reading_minutes||0} 分`;$("#lit-classics-count").textContent=overview.classics_studied||0;$("#classics-study-summary").innerHTML=`<span>已掌握<b>${overview.classics_mastered||0}</b></span><span>已收藏<b>${overview.classics_favorites||0}</b></span>`}
  const bookTitle = (book) => book.chinese_title || book.title;
  function renderCatalog() {
    const container = $("#ebook-catalog"), query = state.catalogMeta.query;
    $("#ebook-provider").textContent = state.catalogMeta.degraded ? "精选书目 · 完整目录暂未同步" : query ? "Project Gutenberg 目录" : "编辑精选";
    $("#ebook-catalog-title").textContent = query ? "“" + query + "”的搜索结果" : "精选世界名著";
    $("#ebook-reset-search").hidden = !query;
    if (!state.catalog.length) {
      container.innerHTML = state.catalogMeta.degraded
        ? '<div class="literature-empty">精选书库中没有匹配。可先查看精选，或等服务器同步目录后再试。</div>'
        : '<div class="literature-empty">没有匹配的书目。试试英文原名、作者姓名或 Gutenberg 编号。</div>';
      return;
    }
    container.innerHTML = state.catalog.map(book => {
      const reading = shelfReading(book.id), colors = palette(book.id);
      const label = book.included ? "内置全文" : "按需打开";
      const action = reading ? "继续阅读" : book.included ? "立即阅读" : "加入并阅读";
      return `<article class="ebook-card"><div class="ebook-cover" style="--book-a:${colors[0]};--book-b:${colors[1]}"><span>${escapeHTML(bookTitle(book).slice(0,1))}</span></div>
        <div class="ebook-card-heading"><h4>${escapeHTML(bookTitle(book))}</h4>${book.chinese_title ? `<small>${escapeHTML(book.title)}</small>` : ""}<small>${escapeHTML(authorLabel(book))}</small></div>
        ${book.summary ? `<p>${escapeHTML(book.summary)}</p>` : ""}
        <div class="ebook-card-foot"><span class="ebook-source-badge${book.included ? " included" : ""}">${label}</span>
        <button class="${reading?"quiet":"primary"}" type="button" data-ebook-add="${escapeHTML(book.id)}">${action}</button></div></article>`;
    }).join("");
  }
  function renderShelf(){
    const query=$("#shelf-query").value.trim().toLowerCase(),status=$("#shelf-status").value;
    const books=state.shelf.filter(item=>(!status||item.status===status)&&`${item.book.title} ${item.book.chinese_title || ""} ${authorLabel(item.book)}`.toLowerCase().includes(query)).sort((a,b)=>new Date(b.last_read_at||b.updated_at)-new Date(a.last_read_at||a.updated_at));
    $("#ebook-shelf-meta").textContent=`${books.length} / ${state.shelf.length} 本`;
    const recent=[...state.shelf].filter(item=>item.status!=="completed").sort((a,b)=>new Date(b.last_read_at||b.updated_at)-new Date(a.last_read_at||a.updated_at))[0];
    const resume = $("#reading-resume");
    resume.hidden = !recent;
    resume.innerHTML=recent?`<div><p class="eyebrow">上次阅读</p><h3>${escapeHTML(bookTitle(recent.book))}</h3><p>${escapeHTML(authorLabel(recent.book))} · 已读 ${Math.round(recent.progress||0)}%</p></div><button class="primary" type="button" data-ebook-open="${escapeHTML(recent.id)}">继续阅读 →</button>`:"";
    $("#literature-books-view").classList.toggle("is-empty", !state.shelf.length);
    $("#ebook-shelf").innerHTML=books.length?books.map(reading=>`<article class="ebook-shelf-row"><h4>${escapeHTML(bookTitle(reading.book))}</h4><small>${escapeHTML(authorLabel(reading.book))}</small><div class="ebook-shelf-progress"><i style="width:${Math.min(100,Math.max(0,reading.progress||0))}%"></i></div><div class="ebook-shelf-actions"><span>${reading.status==="completed"?"已读完":`${Math.round(reading.progress||0)}% · ${Math.floor((reading.reading_seconds||0)/60)} 分钟`}</span><div><button class="quiet" type="button" data-ebook-open="${escapeHTML(reading.id)}">阅读</button><button class="quiet danger-text" type="button" data-ebook-remove="${escapeHTML(reading.id)}">移除</button></div></div></article>`).join("") : state.shelf.length ? '<div class="literature-empty">没有匹配的书籍。<button type="button" class="quiet" data-shelf-clear>清除筛选</button></div>' : '<div class="literature-empty">书架还是空的。<button type="button" class="primary" data-literature-show="discover">找一本书</button></div>';
  }
  function filteredClassics(){const query=state.classicQuery.toLowerCase();return state.classics.filter((work)=>(!state.dynasty||work.dynasty===state.dynasty)&&(!state.genre||work.genre===state.genre)&&(!query||`${work.title} ${work.author} ${work.dynasty} ${(work.tags||[]).join(" ")} ${(work.text||[]).join(" ")}`.toLowerCase().includes(query)))}
  function renderClassicFeatured(work){const container=$("#classics-featured");if(!work){container.innerHTML='<div class="literature-empty">没有符合条件的篇目。</div>';return}container.innerHTML=`<div class="classics-featured-content"><p class="eyebrow">TODAY'S CLASSIC · ${escapeHTML(work.dynasty)}${escapeHTML(work.genre)}</p><h2>${escapeHTML(work.title)}</h2><small>${escapeHTML(work.author)} · ${escapeHTML(work.difficulty)}</small><blockquote>${escapeHTML((work.text||[])[0]||"")}</blockquote><button class="quiet" type="button" data-classic-open="${work.id}">进入研习 →</button></div>`}
  function renderClassics(recommendation) {
    const favorites=$("#literature-classics-view").dataset.source==="favorites";
    const items = filteredClassics().filter(work=>!favorites || studyFor(work.id)?.favorite);
    const filtered = state.classicQuery || state.dynasty || state.genre;
    const lead = !favorites && (recommendation || (!filtered && (items.find(work => work.featured) || items[0])));
    $("#classics-result-count").textContent = `${items.length} 篇`;
    $("#classics-random").disabled = !items.length;
    $("#classics-featured").hidden = !lead;
    if (lead) renderClassicFeatured(lead);
    $("#classics-grid").innerHTML = items.length ? items.filter(work => work !== lead).map(work => {
      const study = studyFor(work.id);
      const status = study?.status === "mastered" ? "已掌握" : study ? `已读 ${study.recitation_count || 0} 次` : (work.tags || []).slice(0, 2).join(" · ");
      return `<article class="classic-card"><div class="classic-card-top"><span>${escapeHTML(work.dynasty)} · ${escapeHTML(work.genre)}</span><i>${study?.favorite ? "★" : ""}</i></div><h4>${escapeHTML(work.title)}</h4><small>${escapeHTML(work.author)} · ${escapeHTML(work.difficulty)}</small><p>${escapeHTML((work.text || []).join(" "))}</p><footer><span>${status}</span><button type="button" data-classic-open="${escapeHTML(work.id)}">研习 →</button></footer></article>`;
    }).join("") : favorites ? '<div class="literature-empty">没有符合条件的馆藏收藏。打开篇目，点击「收藏」即可加入。</div>' : '<div class="literature-empty">没有匹配的古诗文，清空筛选条件再试试。</div>';
  }
  async function loadOnlineClassics(offset=0) {
    window.clearTimeout(online.timer);
    const token=state.token, version=++online.run;
    if (!token) return;
    const status=$("#classics-online-status"), grid=$("#classics-online-grid"), more=$("#classics-online-more");
    status.textContent="正在更新在线篇目…";
    more.hidden=true;
    grid.setAttribute("aria-busy","true");
    if(!offset) grid.replaceChildren();
    const params=new URLSearchParams({q:state.classicQuery,dynasty:state.dynasty,genre:state.genre,offset:String(offset),favorites:online.favorites?"1":"0"});
    try {
      const data=await literatureAPI("/api/v1/literature/classics/discover?"+params);
      if(version!==online.run||token!==state.token) return;
      online.offset=offset;
      online.next=data.next_offset||0;
      const items=data.items||[];
      online.works=new Map(items.map(work=>[work.id,work]));
      grid.innerHTML=items.map(work=>`<article class="classic-card"><div class="classic-card-top"><span>${escapeHTML(work.collection)} · ${escapeHTML(work.genre)}</span><i>${studyFor(work.id)?.favorite?"★":""}</i></div><h4>${escapeHTML(work.title)}</h4><small>${escapeHTML(work.author)}</small><p>${escapeHTML((work.text||[])[0]||"")}</p><footer><button type="button" data-classic-open="${escapeHTML(work.id)}">阅读原文</button></footer></article>`).join("");
      status.textContent=items.length?`${offset+1}–${offset+items.length} / ${data.total} 篇${data.stale?" · 部分来源暂用上次内容":""}`:
        online.favorites?"没有符合当前筛选的在线收藏。":"没有匹配的在线篇目。";
      more.hidden=!items.length||data.total<=items.length&&offset===0;
      more.textContent=online.next?"换一批":"回到第一批";
    } catch(error) {
      if(version!==online.run||token!==state.token) return;
      status.textContent="在线篇目暂未更新。可重试，或继续阅读馆藏精选。";
      more.hidden=false;
      more.textContent="重试联网";
      online.next=offset;
    } finally {
      if(version===online.run) grid.setAttribute("aria-busy","false");
    }
  }

  function scheduleOnlineClassics() {
    online.run++;
    window.clearTimeout(online.timer);
    $("#classics-online-more").hidden=true;
    online.timer=window.setTimeout(()=>loadOnlineClassics(),260);
  }

  function setMode(mode) {
    if(mode==="classics") loadOnlineClassics();
    state.mode = mode;
    for (const name of ["books", "discover", "classics"]) $(`#literature-${name}-view`).classList.toggle("hidden", mode !== name);
    $$('[data-literature-mode]').forEach(button => {
      const active = button.dataset.literatureMode === mode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }
  async function loadLiterature(){
    if(!syncAccount()||state.loading)return;state.loading=true;const token=state.token, catalogVersion=searchVersion;
    const jobs=[['catalog',value=>{if(catalogVersion!==searchVersion)return;state.catalog=value?.items||[];state.catalogMeta=value||{};renderCatalog()}],['shelf',value=>{state.shelf=value||[];renderShelf()}],['classics',value=>{state.classics=value||[];renderClassics()}],['classic-studies',value=>{state.studies=value||[];renderClassics()}],['overview',value=>{state.overview=value||{};renderOverview()}]];
    const results=await Promise.allSettled(jobs.map(async([path,render])=>{const value=await literatureAPI('/api/v1/literature/'+path);if(token===state.token)render(value)}));
    state.loading=false;if(token!==state.token)return;
    state.initialized=results.every(item=>item.status==='fulfilled');
    $("#literature-health").textContent=state.initialized?'书架与阅读记录已同步':'部分内容加载失败，已保留可用内容。点击“重新同步”重试。';
  }
  async function searchBooks(event) {
    event?.preventDefault();
    const query = $("#ebook-search").value.trim(), version = ++searchVersion, token = state.token;
    $("#ebook-search").blur();
    $("#ebook-catalog").innerHTML = '<div class="literature-loading">正在查找书目…</div>';
    try {
      const catalog = await literatureAPI("/api/v1/literature/catalog?q=" + encodeURIComponent(query));
      if (version !== searchVersion || token !== state.token) return;
      state.catalog = catalog?.items || [];
      state.catalogMeta = catalog || {};
      renderCatalog();
    } catch (error) {
      if (version !== searchVersion || token !== state.token) return;
      renderCatalog();
      notify(error.message, "error");
    }
  }
  async function addOrOpenBook(bookID, button) {
    const existing = shelfReading(bookID);
    if (existing) return openEBook(existing.id);
    const book = state.catalog.find(item => item.id === bookID);
    if (!book || button.disabled) return;
    button.disabled = true;
    button.textContent = "正在加入…";
    try {
      const reading = await literatureAPI("/api/v1/literature/shelf", {method:"POST", body:JSON.stringify({book})});
      if (!shelfReading(bookID)) state.shelf.unshift(reading);
      renderCatalog();
      renderShelf();
      await openEBook(reading.id);
      literatureAPI("/api/v1/literature/overview").then(value => {
        state.overview = value;
        renderOverview();
      }).catch(() => {});
    } catch (error) {
      notify(error.message, "error");
      renderCatalog();
    }
  }
function renderChapters(){const seen=new Set(),chapters=[];(state.content?.pages||[]).forEach((page)=>{if(!seen.has(page.chapter)){seen.add(page.chapter);chapters.push({title:page.chapter,index:page.index})}});const options=chapters.map((chapter)=>`<option value="${chapter.index}">${escapeHTML(chapter.title)}</option>`).join("");$("#ebook-chapter-select").innerHTML=options;$("#ebook-chapter-list").innerHTML=chapters.map((chapter)=>`<button type="button" data-ebook-page="${chapter.index}">${escapeHTML(chapter.title)}</button>`).join("")}
  function renderEBookPage(){const pages=state.content?.pages||[];if(!pages.length)return;state.page=Math.min(pages.length-1,Math.max(0,state.page));const page=pages[state.page];$("#reader-page-number").value=state.page+1;$("#ebook-page-chapter").textContent=page.chapter||"";$("#ebook-page-content").textContent=page.content;window.DaynestReadingTranslation?.setSource("ebook",page.content);$("#ebook-reader-page").textContent=`${state.page+1} / ${pages.length}`;$("#ebook-page-footer").textContent=`第 ${state.page+1} 页，共 ${pages.length} 页`;const progress=pages.length===1?100:state.page*100/(pages.length-1);$("#ebook-reader-progress-bar").style.width=`${progress}%`;$("#ebook-page-prev").disabled=state.page===0;$("#ebook-page-next").disabled=state.page===pages.length-1;$("#ebook-chapter-select").value=String([...$("#ebook-chapter-select").options].reverse().find((option)=>Number(option.value)<=state.page)?.value||0);$$('[data-ebook-page]').forEach((button)=>button.classList.toggle("active",Number(button.dataset.ebookPage)<=state.page&&(!button.nextElementSibling||Number(button.nextElementSibling.dataset.ebookPage)>state.page)));$("#ebook-page-stage>article").scrollTop=0;renderEBookTools();scheduleProgressSave()}
function renderEBookTools(){const reading=state.currentReading;if(!reading)return;$("#ebook-bookmarks").innerHTML=reading.bookmarks?.length?reading.bookmarks.map((bookmark)=>`<article class="ebook-tool-item"><strong>${escapeHTML(bookmark.label||`第 ${bookmark.page_index+1} 页`)}</strong><p>${escapeHTML(bookmark.excerpt||"")}</p><footer><span>第 ${bookmark.page_index+1} 页</span><span><button type="button" data-bookmark-goto="${bookmark.page_index}">跳转</button><button type="button" data-bookmark-delete="${bookmark.id}">删除</button></span></footer></article>`).join(""):'<div class="literature-empty">还没有书签。</div>';$("#ebook-notes").innerHTML=reading.notes?.length?reading.notes.map((note)=>`<article class="ebook-tool-item"><p>${escapeHTML(note.content)}</p><footer><span>第 ${note.page_index+1} 页</span><span><button type="button" data-note-goto="${note.page_index}">跳转</button><button type="button" data-note-edit="${note.id}">编辑</button><button type="button" data-note-delete="${note.id}">删除</button></span></footer></article>`).join(""):'<div class="literature-empty">还没有阅读笔记。</div>'}
  async function openEBook(readingID){
    const reading=state.shelf.find(item=>item.id===readingID); if(!reading)return;
    if($("#ebook-reader-dialog").open && state.currentReading && !(await saveProgress())) return;
    const version=++readerVersion;
    state.currentReading=reading; state.content=null; state.page=reading.page_index||0; state.readerStarted=0;
    setCompactReaderPanel("");
    $("#ebook-note-input").value="";
    $("#ebook-page-chapter").textContent="";
    $("#reader-save").classList.remove("is-needed");
    $("#ebook-reader-title").textContent=bookTitle(reading.book); $("#ebook-reader-author").textContent=authorLabel(reading.book);
    $("#ebook-page-content").textContent="正在载入正文…";
    window.DaynestReadingTranslation?.setSource("ebook");
    $("#ebook-page-stage").setAttribute("aria-busy","true");
    $("#reader-retry").classList.add("hidden");
    $("#ebook-content-origin").textContent="";
    $("#ebook-reader-page").textContent="加载中";
    $("#ebook-chapter-list").replaceChildren(); $("#ebook-chapter-select").replaceChildren();
    $("#ebook-source-link").removeAttribute("href"); $("#ebook-license-notice").textContent="";
    $("#reader-search-results").replaceChildren(); $("#reader-text-query").value="";
    $("#reader-save-status").textContent="正在打开书籍…";
    $("#ebook-page-prev").disabled=true; $("#ebook-page-next").disabled=true;
    if(!$("#ebook-reader-dialog").open)$("#ebook-reader-dialog").showModal();
    try{
      const content=await literatureAPI(`/api/v1/literature/shelf/${encodeURIComponent(readingID)}/content`);
      if(version!==readerVersion || !$("#ebook-reader-dialog").open)return;
      if(!content?.pages?.length)throw new Error("书籍没有可阅读的正文");
      state.content=content; state.readerStarted=document.hidden?0:Date.now();
      const source=content.book?.source_url||""; if(/^https:\/\//i.test(source))$("#ebook-source-link").href=source;
      $("#ebook-license-notice").textContent=content.license_notice||"";
      $("#ebook-content-origin").textContent={included:"服务器内置全文",cache:"服务器缓存全文",online:"Gutenberg 在线全文"}[content.content_origin]||"";
      $("#reader-page-number").max=content.pages.length;
      renderChapters();renderEBookPage();
    } catch(error) {
      if (version!==readerVersion) return;
      $("#ebook-page-content").textContent=error.message;
      $("#reader-save-status").textContent="正文暂未打开，书籍已留在书架";
      $("#reader-retry").classList.remove("hidden");
    } finally {
      if (version===readerVersion) $("#ebook-page-stage").setAttribute("aria-busy","false");
    }
  }
  function elapsedReadingSeconds(){if(!state.readerStarted)return 0;const seconds=Math.min(3600,Math.max(0,Math.floor((Date.now()-state.readerStarted)/1000)));state.readerStarted=Date.now();return seconds}
  async function saveProgress(status=""){
    if(progressPromise){if(!(await progressPromise))return false;return saveProgress(status)}
    if(!state.currentReading||!state.content)return true;
    window.clearTimeout(state.saveTimer);
    const id=state.currentReading.id, token=state.token;
    const payload={page_index:state.page,total_pages:state.content.pages.length,reading_seconds_delta:elapsedReadingSeconds(),status};
    $("#reader-save-status").textContent="正在保存阅读位置…";
    progressPromise=(async()=>{
      try{
        const updated=await literatureAPI(`/api/v1/literature/shelf/${encodeURIComponent(id)}/progress`,{method:"PATCH",body:JSON.stringify(payload)});
        if(token!==state.token)return false;
        if(state.currentReading?.id===id)state.currentReading={...state.currentReading,page_index:updated.page_index,progress:updated.progress,status:updated.status,reading_seconds:updated.reading_seconds};
        const index=state.shelf.findIndex(item=>item.id===id);if(index>=0)state.shelf[index]={...state.shelf[index],...updated};renderShelf();
        $("#reader-save-status").textContent="阅读位置已保存";progressFailed=false;$("#reader-save").classList.remove("is-needed");return true;
      }catch(error){progressFailed=true;$("#reader-save").classList.add("is-needed");$("#reader-save-status").textContent="保存失败，请点击重试保存";notify("阅读进度暂未保存："+error.message,"error");return false}
    })();
    const result=await progressPromise;progressPromise=null;return result;
  }
  function scheduleProgressSave(){window.clearTimeout(state.saveTimer);state.saveTimer=window.setTimeout(()=>saveProgress(),900)}
  function goToPage(page,restoreFocus=true){
    if(!state.content)return false;const target=Math.min(state.content.pages.length-1,Math.max(0,Math.floor(Number(page)||0)));
    if(target===state.page){setCompactReaderPanel("",restoreFocus);return true;}
    if($("#ebook-note-input").value.trim()){
      if(!window.confirm('本页笔记尚未保存，放弃草稿并翻页吗？'))return false;
      $("#ebook-note-input").value='';
    }
    setCompactReaderPanel("",restoreFocus);
    window.speechSynthesis?.cancel();state.page=target;$("#reader-page-number").value=target+1;renderEBookPage();
    $('.ebook-reader-body').classList.remove('show-navigation');$("#reader-nav-toggle").setAttribute('aria-expanded','false');
    return true;
  }
  async function addBookmark(){if(!state.currentReading||!state.content)return;const page=state.content.pages[state.page];try{const updated=await literatureAPI(`/api/v1/literature/shelf/${state.currentReading.id}/bookmarks`,{method:"POST",body:JSON.stringify({page_index:state.page,label:page.chapter||`第 ${state.page+1} 页`,excerpt:page.content.slice(0,180)})});syncReading(updated);notify("已收藏当前页。") }catch(error){notify(error.message,"error")}}
  async function addNote(){
    if(!state.currentReading||!state.content||$("#ebook-add-note").disabled)return;
    const content=$("#ebook-note-input").value.trim(),id=state.currentReading.id,page=state.page;
    if(!content){notify("请先写下笔记内容。","error");return}
    $("#ebook-add-note").disabled=true;
    try{
      const updated=await literatureAPI(`/api/v1/literature/shelf/${id}/notes`,{method:"POST",body:JSON.stringify({page_index:page,content})});
      if(state.currentReading?.id===id&&state.page===page&&$("#ebook-note-input").value.trim()===content)$("#ebook-note-input").value="";
      syncReading(updated);notify("阅读笔记已保存。");
    }catch(error){notify(error.message,"error")}
    finally{$("#ebook-add-note").disabled=false}
  }
  function syncReading(updated){if(state.currentReading?.id===updated.id){state.currentReading=updated;renderEBookTools()}const index=state.shelf.findIndex(item=>item.id===updated.id);if(index>=0)state.shelf[index]=updated;renderShelf()}
  async function removeBookmark(id){if(!state.currentReading||!window.confirm('移除这个书签？'))return;try{syncReading(await literatureAPI(`/api/v1/literature/shelf/${state.currentReading.id}/bookmarks/${id}`,{method:"DELETE"}))}catch(error){notify(error.message,"error")}}
  async function removeNote(id){if(!state.currentReading||!window.confirm('永久删除这条阅读笔记？此操作无法撤销。'))return;try{syncReading(await literatureAPI(`/api/v1/literature/shelf/${state.currentReading.id}/notes/${id}`,{method:"DELETE"}))}catch(error){notify(error.message,"error")}}
  function speakEBookPage(){if(!state.content||!window.speechSynthesis)return notify("当前浏览器不支持语音朗读。","error");window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(state.content.pages[state.page].content);utterance.lang="en-US";utterance.rate=.9;window.speechSynthesis.speak(utterance)}
  async function openClassic(workID) {
    const work=state.classics.find(item=>item.id===workID)||online.works.get(workID);
    if(!work||$("#classic-reader-dialog").open)return;
    readRecorded=false;
    state.currentWork=work;
    state.currentStudy=studyFor(workID)||null;
    state.translationVisible=true;
    const hasTranslation=work.translation?.some(Boolean);
    $("#classic-reader-meta").textContent=[work.dynasty,work.genre,work.difficulty].filter(Boolean).join(" · ");
    $("#classic-reader-title").textContent=work.title;
    $("#classic-reader-author").textContent=work.author;
    const source=$("#classic-reader-source");
    source.hidden=!work.collection;
    source.textContent=work.collection ? work.collection+" · 原文来源 ↗" : "";
    if(/^https:\/\/github\.com\/chinese-poetry\/chinese-poetry\//.test(work.source_url||""))source.href=work.source_url;
    $("#classic-toggle-translation").hidden=$("#classic-reader-translation-note").hidden=!hasTranslation;
    $("#classic-toggle-translation").textContent="隐藏译文";
    $("#classic-parallel-text").classList.toggle("translation-hidden",!hasTranslation);
    $("#classic-parallel-text").innerHTML=(work.text||[]).map((paragraph,index)=>`<article class="classic-paragraph"><div class="classic-original">${escapeHTML(paragraph)}</div>${hasTranslation?`<div class="classic-translation">${escapeHTML(work.translation[index]||"")}</div>`:""}</article>`).join("");
    $("#classic-background").textContent=work.background||"";
    $("#classic-background").closest("section").hidden=!work.background;
    $("#classic-appreciation").textContent=work.appreciation||"";
    $("#classic-appreciation").closest("section").hidden=!work.appreciation;
    $("#classic-annotations").innerHTML=(work.annotations||[]).map(item=>`<article class="classic-annotation"><strong>${escapeHTML(item.term)}</strong><p>${escapeHTML(item.meaning)}</p></article>`).join("");
    $("#classic-annotations").closest("section").hidden=!work.annotations?.length;
    renderClassicStudy();
    if($("#classic-notes")) openClassicNote();
    $("#classic-reader-dialog").showModal();
    $("#classic-reader-dialog").scrollTop=0;
    $("#classic-reader-dialog").dataset.verse=String(work.genre==="诗"||work.genre==="词");
    if(!state.currentStudy){
      try{await updateClassicStudy({status:"learning"},false);if(state.currentWork===work)renderClassicStudy()}
      catch(error){if(state.currentWork===work)notify(error.message,"error")}
    }
  }
  let readRecorded=false;
  const pendingStudies=new Set();
  function renderClassicStudy(){
    const study=state.currentStudy, busy=pendingStudies.has(state.currentWork?.id);
    const mastered=study?.status==="mastered", favorite=!!study?.favorite;
    const star=$("#classic-favorite"),read=$("#classic-recite"),master=$("#classic-master");
    star.textContent=favorite?"★ 已收藏":"☆ 收藏";
    star.setAttribute("aria-pressed",String(favorite));
    star.disabled=master.disabled=busy;
    master.setAttribute("aria-pressed",String(mastered));
    master.textContent=mastered?"改回学习中":"标为已掌握";
    read.textContent=readRecorded?"✓ 本次已读":"读完一次";
    read.disabled=busy||readRecorded;
    $("#classic-study-state").textContent=(mastered?"已掌握":"学习中")+" · 已读 "+(study?.recitation_count||0)+" 次";
  }
  async function changeStudy(action) {
    const work=state.currentWork;
    if(!work || pendingStudies.has(work.id) || (action==="read" && readRecorded))return;
    const payload=action==="read"?{increment_recitation:true}:action==="favorite"?{favorite:!state.currentStudy?.favorite}:
      {status:state.currentStudy?.status==="mastered"?"learning":"mastered"};
    try {
      await updateClassicStudy(payload);
      if(work!==state.currentWork)return;
      if(action==="read")readRecorded=true;
      renderClassicStudy();
    } catch(error){notify(error.message,"error")}
  }
  async function updateClassicStudy(payload,rerender=true){
    if(!state.currentWork)return;
    const id=state.currentWork.id,token=state.token;
    pendingStudies.add(id);renderClassicStudy();
    try {
    const study=await literatureAPI(`/api/v1/literature/classic-studies/${encodeURIComponent(id)}`,{method:"PUT",body:JSON.stringify(payload)});
    if(token!==state.token)return;
    if(state.currentWork?.id===id)state.currentStudy=study;
    const index=state.studies.findIndex(item=>item.work_id===study.work_id);
    if(index>=0)state.studies[index]=study;else state.studies.unshift(study);
    if(rerender){
      if(state.currentWork?.id===id)renderClassicStudy();
      if(!id.startsWith("online-"))renderClassics();
      else if(Object.hasOwn(payload,"favorite"))loadOnlineClassics(online.favorites ? 0 : online.offset);
      literatureAPI("/api/v1/literature/overview").then(value=>{
        if(token===state.token){state.overview=value;renderOverview()}
      }).catch(()=>{});
    }
    return study;
    } finally {pendingStudies.delete(id);if(state.currentWork?.id===id)renderClassicStudy();}
  }

  let classicNote;
  function openClassicNote() {
    const account=window.DaynestAccount?.current?.(), saved=state.currentStudy?.notes||"";
    const key=account && `daynest.classic-draft.v1:${JSON.stringify([account.server,account.userID,state.currentWork.id])}`;
    classicNote={key,saved,pending:false,retained:true};
    let value=saved;
    try{ if(key)value=localStorage.getItem(key)??saved; }catch{}
    $("#classic-notes").value=value;
    $("#classic-note-status").textContent=value===saved?"":"已恢复本机草稿";
    $("#classic-save-notes").disabled=value===saved;
  }

  function rememberClassicNote() {
    if(!classicNote)return;
    const {key,saved,pending}=classicNote,value=$("#classic-notes").value;
    classicNote.retained=value===saved;
    $("#classic-save-notes").disabled=pending||value===saved;
    try{
      if(key){
        if(value===saved)localStorage.removeItem(key);
        else localStorage.setItem(key,value);
        classicNote.retained=true;
      }
      $("#classic-note-status").textContent=value===saved?"":key?"草稿已保存在本机":"笔记尚未同步";
    }catch{ $("#classic-note-status").textContent="无法保存本机草稿，请同步笔记后退出"; }
  }

  function canCloseClassicNote() {
    return !classicNote || classicNote.retained || window.confirm("这篇笔记尚未保存。要关闭阅读页并放弃草稿吗？");
  }

  async function saveClassicNote() {
    const note=classicNote,field=$("#classic-notes"),status=$("#classic-note-status");
    if(!note||note.pending||field.value===note.saved)return;
    const submitted=field.value;
    note.pending=true;
    $("#classic-save-notes").disabled=true;
    status.textContent="正在同步笔记…";
    try{
      const study=await updateClassicStudy({notes:submitted.trim()});
      const saved=study.notes||"";
      if(note===classicNote || (note.key && note.key===classicNote?.key)){
        classicNote.saved=saved;
        if(field.value===submitted)field.value=saved;
        rememberClassicNote();
        if(field.value===saved)status.textContent="笔记已同步";
      }else if(note.key){
        try{ if(localStorage.getItem(note.key)===submitted)localStorage.removeItem(note.key); }catch{}
      }
    }catch(error){ if(note===classicNote)status.textContent=`同步失败，可重试。${error.message}`; }
    finally{
      note.pending=false;
      if(note===classicNote)$("#classic-save-notes").disabled=field.value===note.saved;
    }
  }
  let narration=0;
  function stopClassic() {
    narration++;
    window.DaynestSpeech?.stop?.();
    window.speechSynthesis?.cancel();
    $("#classic-speak").textContent="朗读原文";
  }
  async function speakClassic(){
    const work=state.currentWork, button=$("#classic-speak");
    if(!work)return;
    if(button.textContent==="停止朗读"){stopClassic();return;}
    const id=++narration;
    const text=[work.title,work.author,...work.text].filter(Boolean).join("\n");
    button.textContent="停止朗读";
    try {
      if(window.DaynestSpeech){
        const chars=Array.from(text);
        for(let i=0;i<chars.length && id===narration;i+=1600)
          await window.DaynestSpeech.speak({text:chars.slice(i,i+1600).join(""),locale:"zh-CN"});
      } else {
        if(!window.speechSynthesis) throw Error("当前浏览器不支持语音朗读。");
        window.speechSynthesis.cancel();
        const utterance=new SpeechSynthesisUtterance(text);
        utterance.lang="zh-CN";utterance.rate=.78;
        await new Promise((resolve,reject)=>{
          utterance.onend=resolve;utterance.onerror=()=>reject(Error("请检查中文语音设置。"));
          window.speechSynthesis.speak(utterance);
        });
      }
    } catch(error){if(id===narration)notify(error.message,"error");}
    finally {if(id===narration)button.textContent="朗读原文";}
  }
  function bind(){document.querySelector('[data-view="literature"]')?.addEventListener("click",()=>{syncAccount();if(!state.initialized)loadLiterature()});$$('[data-literature-mode]').forEach((button)=>button.addEventListener("click",()=>setMode(button.dataset.literatureMode)));$("#ebook-search-form").addEventListener("submit",searchBooks);$("#ebook-reset-search").addEventListener("click",()=>{$("#ebook-search").value="";searchBooks()});$("#classics-search").addEventListener("input",()=>{state.classicQuery=$("#classics-search").value.trim();renderClassics();scheduleOnlineClassics()});$("#classics-dynasty").addEventListener("change",()=>{state.dynasty=$("#classics-dynasty").value;renderClassics();scheduleOnlineClassics()});$("#classics-genre").addEventListener("change",()=>{state.genre=$("#classics-genre").value;renderClassics();scheduleOnlineClassics()});$("#classics-random").addEventListener("click",()=>{const items=filteredClassics();if(items.length)renderClassics(items[Math.floor(Math.random()*items.length)])});$("#ebook-reader-close").addEventListener("click",()=>{saveProgress();window.speechSynthesis?.cancel();$("#ebook-reader-dialog").close()});$("#ebook-reader-tools-toggle").addEventListener("click",()=>$(".ebook-reader-tools").classList.toggle("open"));$("#ebook-page-prev").addEventListener("click",()=>goToPage(state.page-1));$("#ebook-page-next").addEventListener("click",()=>goToPage(state.page+1));$("#ebook-chapter-select").addEventListener("change",(event)=>goToPage(event.target.value));$("#ebook-add-bookmark").addEventListener("click",addBookmark);$("#ebook-add-note").addEventListener("click",addNote);$("#ebook-speak-page").addEventListener("click",speakEBookPage);$("#ebook-finish-reading").addEventListener("click",async()=>{await saveProgress("completed");notify("这本书已标记为读完。")});$("#ebook-font-size").addEventListener("input",(event)=>{const value=`${event.target.value}px`;$("#ebook-font-output").textContent=value;$("#ebook-page-content").style.fontSize=value});$("#ebook-line-height").addEventListener("input",(event)=>{const value=(Number(event.target.value)/100).toFixed(2);$("#ebook-line-output").textContent=value;$("#ebook-page-content").style.lineHeight=value});$$('[data-ebook-theme]').forEach((button)=>button.addEventListener("click",()=>{$("#ebook-page-stage").dataset.readerTheme=button.dataset.ebookTheme;$$('[data-ebook-theme]').forEach((item)=>item.classList.toggle("active",item===button))}));$$('[data-ebook-tool]').forEach((button)=>button.addEventListener("click",()=>{$$('[data-ebook-tool]').forEach((item)=>item.classList.toggle("active",item===button));$$('.ebook-tool-panel').forEach((panel)=>panel.classList.toggle("hidden",panel.id!==`ebook-tool-${button.dataset.ebookTool}`))}));$("#classic-reader-close").addEventListener("click",()=>{if(canCloseClassicNote())$("#classic-reader-dialog").close()});$("#classic-speak").addEventListener("click",speakClassic);$("#classic-toggle-translation").addEventListener("click",()=>{state.translationVisible=!state.translationVisible;$("#classic-parallel-text").classList.toggle("translation-hidden",!state.translationVisible);$("#classic-toggle-translation").textContent=state.translationVisible?"隐藏译文":"显示译文"});for(const [id,action] of [["favorite","favorite"],["recite","read"],["master","master"]])$("#classic-"+id).addEventListener("click",()=>changeStudy(action));
    document.addEventListener("click",async(event)=>{const add=event.target.closest("[data-ebook-add]");if(add)await addOrOpenBook(add.dataset.ebookAdd,add);const open=event.target.closest("[data-ebook-open]");if(open)await openEBook(open.dataset.ebookOpen);const remove=event.target.closest("[data-ebook-remove]");if(remove&&window.confirm("从书架移除这本书？阅读进度、书签和笔记也会删除。")){try{await literatureAPI(`/api/v1/literature/shelf/${remove.dataset.ebookRemove}`,{method:"DELETE"});state.shelf=state.shelf.filter((item)=>item.id!==remove.dataset.ebookRemove);renderShelf();renderCatalog();state.overview=await literatureAPI("/api/v1/literature/overview");renderOverview();notify("已从书架移除。") }catch(error){notify(error.message,"error")}}const page=event.target.closest("[data-ebook-page]");if(page)goToPage(page.dataset.ebookPage);const bookmarkGo=event.target.closest("[data-bookmark-goto]");if(bookmarkGo)goToPage(bookmarkGo.dataset.bookmarkGoto);const bookmarkDelete=event.target.closest("[data-bookmark-delete]");if(bookmarkDelete)await removeBookmark(bookmarkDelete.dataset.bookmarkDelete);const noteGo=event.target.closest("[data-note-goto]");if(noteGo)goToPage(noteGo.dataset.noteGoto);const noteDelete=event.target.closest("[data-note-delete]");if(noteDelete)await removeNote(noteDelete.dataset.noteDelete);const classic=event.target.closest("[data-classic-open]");if(classic)await openClassic(classic.dataset.classicOpen);const retry=event.target.closest("[data-literature-retry]");if(retry)loadLiterature()});document.addEventListener("keydown",(event)=>{if(!$("#ebook-reader-dialog").open||$(".ebook-reader-body").dataset.compactPanel||event.target.closest?.("input,textarea,select,button,a,summary,[contenteditable]"))return;if(event.key==="ArrowLeft"){event.preventDefault();goToPage(state.page-1)}if(event.key==="ArrowRight"||event.key===" "){event.preventDefault();goToPage(state.page+1)}});const panel=$("#panel-literature");if(panel){new MutationObserver(()=>{if(panel.classList.contains("active")){syncAccount();if(!state.initialized)loadLiterature()}}).observe(panel,{attributes:true,attributeFilter:["class"]});if(panel.classList.contains("active"))loadLiterature()}}
  let readerVersion=0, searchVersion=0, progressPromise=null, progressFailed=false;
  function findInBook(pages,query){
    const needle=query.trim();if(needle.length<2)return [];
    const pattern=new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"iu");
    const results=[];
    for(const [index,page] of pages.entries()){
      const found=pattern.exec(page.content);
      if(!found)continue;
      const offset=found.index, length=found[0].length;
      results.push({index,offset,length,before:page.content.slice(Math.max(0,offset-45),offset),match:found[0],after:page.content.slice(offset+length,offset+length+100)});
      if(results.length===60)break;
    }
    return results;
  }
  function readerSettings(){
    return {font:Number($("#ebook-font-size").value),line:Number($("#ebook-line-height").value),theme:$("#ebook-page-stage").dataset.readerTheme||"paper"};
  }
  function persistReaderSettings(){try{localStorage.setItem("studyflow.reader.settings",JSON.stringify(readerSettings()))}catch(_){}}
  let compactReaderOpener;
  function setCompactReaderPanel(panel, restoreFocus=false) {
    const body=$(".ebook-reader-body");
    body.dataset.compactPanel=panel;
    $("#ebook-page-stage").inert=Boolean(panel);
    $("#reader-compact-dismiss").hidden=$("#reader-compact-backdrop").hidden=!panel;
    $$("[data-reader-panel]").forEach(button=>button.setAttribute("aria-expanded",String(button.dataset.readerPanel===panel)));
    if(panel==="search")$("#ebook-reader-search").open=true;
    if(["settings","bookmarks","notes"].includes(panel))$(`[data-ebook-tool="${panel}"]`).click();
    if(!panel){
      if(restoreFocus)compactReaderOpener?.focus({preventScroll:true});
      compactReaderOpener=null;
    }
  }

  function setupCompactReader() {
    const narrow=window.matchMedia("(max-width:760px)");
    const jump=$("#reader-jump-form"), anchor=document.createComment("reader page jump");
    jump.before(anchor);
    function layout() {
      if(narrow.matches)$("#ebook-reader-nav").prepend(jump);
      else anchor.after(jump);
      setCompactReaderPanel("");
    }
    narrow.addEventListener("change",layout);
    layout();
    for(const button of $$("[data-reader-panel]"))button.addEventListener("click",()=>{
      const panel=button.dataset.readerPanel;
      compactReaderOpener=button;
      setCompactReaderPanel(panel);
      $("#reader-compact-dismiss").focus({preventScroll:true});
    });
    for(const id of ["reader-compact-backdrop","reader-compact-dismiss"])$("#"+id).addEventListener("click",()=>setCompactReaderPanel("",true));
    const reading=$("#ebook-reading-scroll");
    let start;
    reading.addEventListener("touchstart",event=>{
      start=null;
      if(event.touches.length===1&&!event.target.closest("button,a,input,textarea,select,[data-translation-panel]")) {
        start={x:event.touches[0].clientX,y:event.touches[0].clientY};
      }
    },{passive:true});
    reading.addEventListener("touchcancel",()=>{start=null},{passive:true});
    reading.addEventListener("touchend",event=>{
      if(!start||event.touches.length)return;
      const dx=event.changedTouches[0].clientX-start.x,dy=event.changedTouches[0].clientY-start.y;
      start=null;
      if(narrow.matches&&Math.abs(dx)>=65&&Math.abs(dx)>1.7*Math.abs(dy)&&!window.getSelection()?.toString())goToPage(state.page+(dx<0?1:-1));
    },{passive:true});
  }

  function setupProduct(){
    setupCompactReader();
    $("#classic-notes")?.addEventListener("input",rememberClassicNote);
    $("#classic-save-notes")?.addEventListener("click",saveClassicNote);
    $("#classic-reader-dialog").addEventListener("cancel",event=>{if(!canCloseClassicNote())event.preventDefault()});
    $("#classic-reader-dialog").addEventListener("close",stopClassic);
    window.addEventListener("daynest:mobile-pause",()=>{
      if($("#classic-reader-dialog").open)stopClassic();
    });
    document.addEventListener("daynest:account-leaving",()=>{
      classicNote=null;
      if($("#classic-notes"))$("#classic-notes").value="";
      if($("#classic-reader-dialog").open)$("#classic-reader-dialog").close();
    });
    $("#classics-online-more").addEventListener("click",()=>loadOnlineClassics(online.next));
    $("#literature-classics-view").addEventListener("daynest:classic-source",event=>{
      online.favorites=event.currentTarget.dataset.source==="favorites";
      event.currentTarget.querySelector(".literature-section-head h3").textContent=online.favorites?"馆藏收藏":"馆藏精选";
      $("#classics-online-title").textContent=online.favorites?"联网收藏":"今日联网推荐";
      renderClassics();
      if(event.currentTarget.dataset.source!=="library")loadOnlineClassics();
    });
    $("#classics-online-favorites").addEventListener("click",event=>{
      online.favorites=!online.favorites;
      event.currentTarget.setAttribute("aria-pressed",String(online.favorites));
      $("#classics-online-title").textContent=online.favorites?"在线篇目收藏":"今日联网推荐";
      loadOnlineClassics();
    });
    $("#ebook-shelf").addEventListener("click", event => {
      if (event.target.closest('[data-literature-show="discover"]')) {
        setMode("discover");
        $('[data-literature-mode="discover"]').focus();
      }
      if (event.target.closest("[data-shelf-clear]")) {
        $("#shelf-query").value = $("#shelf-status").value = "";
        renderShelf();
        $("#shelf-query").focus();
      }
    });
    let editingNote=null;
    const cancelEdit=event=>{
      if(editingNote&&$("#reading-note-edit-content").value!==editingNote.content&&!window.confirm('放弃尚未保存的笔记修改？')){event?.preventDefault();return}
      $("#reading-note-edit-dialog").close();editingNote=null;
    };
    $("#reading-note-edit-cancel").addEventListener('click',cancelEdit);
    $("#reading-note-edit-dialog").addEventListener('cancel',cancelEdit);
    document.addEventListener('click',event=>{
      const button=event.target.closest('[data-note-edit]');if(!button||!state.currentReading)return;
      const note=state.currentReading.notes?.find(item=>item.id===button.dataset.noteEdit);if(!note)return;
      editingNote={...note,readingID:state.currentReading.id};
      $("#reading-note-edit-content").value=note.content;$("#reading-note-edit-status").textContent=`第 ${note.page_index+1} 页 · 修改不会改变原页码`;
      $("#reading-note-edit-dialog").showModal();$("#reading-note-edit-content").focus();
    });
    $("#reading-note-edit-form").addEventListener('submit',async event=>{
      event.preventDefault();if(!editingNote||$("#reading-note-edit-save").disabled)return;
      const note=editingNote,content=$("#reading-note-edit-content").value.trim();
      if(!content){$("#reading-note-edit-status").textContent='笔记不能为空';return}
      $("#reading-note-edit-save").disabled=true;$("#reading-note-edit-status").textContent='正在保存…';
      try{
        const updated=await literatureAPI(`/api/v1/literature/shelf/${note.readingID}/notes/${note.id}`,{method:'PATCH',body:JSON.stringify({content})});
        syncReading(updated);
        if(editingNote===note){
          if($("#reading-note-edit-content").value.trim()===content){editingNote=null;$("#reading-note-edit-dialog").close()}
          else{editingNote.content=content;$("#reading-note-edit-status").textContent='已保存提交内容，仍有新修改待保存'}
        }
      }catch(error){$("#reading-note-edit-status").textContent=error.message}
      finally{$("#reading-note-edit-save").disabled=false}
    });
    new MutationObserver(()=>{
      const token=localStorage.getItem('studyflow.token')||'';
      if(token!==state.token){readerVersion++;searchVersion++;progressFailed=false;state.readerStarted=0;window.clearTimeout(state.saveTimer);window.speechSynthesis?.cancel();$("#ebook-reader-dialog").close();$("#classic-reader-dialog").close();$("#reading-note-edit-dialog").close();editingNote=null;syncAccount()}
    }).observe($("#app-view"),{attributes:true,attributeFilter:['class']});
    try{
      const settings=JSON.parse(localStorage.getItem("studyflow.reader.settings")||"null");
      if(settings){
        if(Number.isFinite(settings.font)&&settings.font>=15&&settings.font<=28){$("#ebook-font-size").value=settings.font;$("#ebook-font-output").textContent=settings.font+'px';$("#ebook-page-content").style.fontSize=settings.font+'px'}
        if(Number.isFinite(settings.line)&&settings.line>=150&&settings.line<=230){$("#ebook-line-height").value=settings.line;$("#ebook-line-output").textContent=(settings.line/100).toFixed(2);$("#ebook-page-content").style.lineHeight=settings.line/100}
        if(['paper','sepia','night'].includes(settings.theme)){$("#ebook-page-stage").dataset.readerTheme=settings.theme;$$('[data-ebook-theme]').forEach(button=>button.classList.toggle('active',button.dataset.ebookTheme===settings.theme))}
      }
    }catch(_){}
    $("#ebook-font-size").addEventListener('input',persistReaderSettings);$("#ebook-line-height").addEventListener('input',persistReaderSettings);
    $$('[data-ebook-theme]').forEach(button=>button.addEventListener('click',persistReaderSettings));
    $("#shelf-query").addEventListener('input',renderShelf);$("#shelf-status").addEventListener('change',renderShelf);
    $("#reader-jump-form").addEventListener('submit',event=>{event.preventDefault();if(state.content)goToPage(Number($("#reader-page-number").value)-1)});
    $("#reader-nav-toggle").addEventListener('click',()=>{const open=$('.ebook-reader-body').classList.toggle('show-navigation');$("#reader-nav-toggle").setAttribute('aria-expanded',String(open))});
    $("#reader-focus").addEventListener('click',()=>{const focused=$('.ebook-reader-body').classList.toggle('reader-focused');$("#reader-focus").setAttribute('aria-pressed',String(focused));$("#reader-focus").textContent=focused?'退出沉浸':'沉浸阅读'});
    $("#reader-stop-speech").addEventListener('click',()=>window.speechSynthesis?.cancel());
    $("#reader-retry").addEventListener('click',()=>{if(state.currentReading)openEBook(state.currentReading.id)});
    $("#reader-save").addEventListener('click',()=>saveProgress());
    let readerMatches=[];
    $("#reader-search-form").addEventListener('submit',event=>{
      event.preventDefault();if(!state.content)return;
      readerMatches=findInBook(state.content.pages,$("#reader-text-query").value);
      $("#reader-search-results").innerHTML=readerMatches.length?`<p>找到 ${readerMatches.length}${readerMatches.length===60?'（最多显示 60）':''} 个匹配页面</p>`+readerMatches.map((item,index)=>`<button type="button" data-reader-match="${index}"><strong>第 ${item.index+1} 页</strong> ${escapeHTML(item.before)}<mark>${escapeHTML(item.match)}</mark>${escapeHTML(item.after)}</button>`).join(''):'没有匹配的原文，请尝试其他词句。';
    });
    $("#reader-search-results").addEventListener("click",event=>{
      const button=event.target.closest("[data-reader-match]");
      const result=button&&readerMatches[Number(button.dataset.readerMatch)];
      if(!result || !goToPage(result.index,false))return;
      const content=$("#ebook-page-content"), text=state.content.pages[state.page].content;
      const mark=document.createElement("mark");
      mark.textContent=result.match;
      mark.tabIndex=-1;
      content.replaceChildren(text.slice(0,result.offset),mark,text.slice(result.offset+result.length));
      mark.focus({preventScroll:true});
      mark.scrollIntoView({block:"center"});
    });
    $("#reader-export").addEventListener('click',()=>{
      const reading=state.currentReading;if(!reading)return;
      const text=`# ${reading.book.title}\n\n${authorLabel(reading.book)}\n\n## 阅读笔记\n\n`+(reading.notes||[]).map(note=>`### 第 ${note.page_index+1} 页\n\n${note.content}`).join('\n\n')+'\n\n## 书签\n\n'+(reading.bookmarks||[]).map(bookmark=>`- 第 ${bookmark.page_index+1} 页：${bookmark.label}`).join('\n');
      const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download=reading.book.title.replace(/[\\/:*?"<>|]/g,'-').slice(0,100)+'-阅读笔记.md';link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    const close=async event=>{
      event.preventDefault();event.stopImmediatePropagation();
      if(event.type==="cancel"&&$(".ebook-reader-body").dataset.compactPanel){setCompactReaderPanel("",true);return}
      if($("#ebook-note-input").value.trim()&&!window.confirm('有尚未保存的阅读笔记，仍要关闭吗？'))return;
      const pending=saveProgress();state.readerStarted=0;
      if(!(await pending))return;
      readerVersion++;window.clearTimeout(state.saveTimer);state.readerStarted=0;state.currentReading=null;state.content=null;window.speechSynthesis?.cancel();$("#ebook-reader-dialog").close();
    };
    $("#ebook-reader-close").addEventListener('click',close,true);$("#ebook-reader-dialog").addEventListener('cancel',close,true);
    $("#ebook-finish-reading").addEventListener('click',async event=>{event.stopImmediatePropagation();if(state.content&&await saveProgress('completed'))notify('这本书已标记为读完。')},true);
    document.addEventListener('visibilitychange',()=>{if(!$("#ebook-reader-dialog").open)return;if(document.hidden){saveProgress();state.readerStarted=0;window.speechSynthesis?.cancel()}else if(state.content)state.readerStarted=Date.now()});
    window.setInterval(()=>{if(!document.hidden&&$("#ebook-reader-dialog").open&&state.content)saveProgress()},60000);
    window.DaynestUI?.registerGuard?.('literature', () => progressPromise||progressFailed||($("#ebook-reader-dialog").open&&state.content));window.addEventListener('beforeunload',event=>{if(progressPromise||progressFailed||($("#ebook-reader-dialog").open&&state.content)){event.preventDefault();event.returnValue=''}});
  }
  bind();
  setupProduct();
})();
