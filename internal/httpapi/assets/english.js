(() => {
  "use strict";

  let loadVersion = 0;
  let lastAttempt = 0;

  const state = { feed: null, articles: [], practice: [], practiceLoading: false, mode: "news", library: [], overview: {}, books: [], selected: null, words: [], initialized: false, loading: false, query: "", category: "", level: "", token: "" };
  let feedScroll = 0;
  const $ = (selector) => document.querySelector(selector);
  const escapeHTML = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");

  async function englishAPI(path, options = {}) {
    const headers = new Headers(options.headers || {});
    const token = localStorage.getItem("studyflow.token") || "";
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (options.body) headers.set("Content-Type", "application/json");
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(path, { ...options, headers, signal: controller.signal, cache: "no-store" });
      if (token !== (localStorage.getItem("studyflow.token") || "")) throw new Error("账号已切换，请重新加载。");
      if (response.status === 204) return null;
      const payload = await response.json().catch(() => null);
      if (token !== (localStorage.getItem("studyflow.token") || "")) throw new Error("账号已切换，已忽略旧响应。");
      if (!response.ok) throw new Error(payload?.error?.message || `请求失败（${response.status}），请检查后端版本与登录状态。`);
      if (!payload || !("data" in payload)) throw new Error("服务返回格式异常，请确认访问的是当前版本后端。");
      return payload.data;
    } catch (error) {
      if (error.name === "AbortError") throw new Error("请求超时，请稍后重试。");
      throw error;
    } finally { window.clearTimeout(timer); }
  }

  function notify(message, type = "success") {
    if (window.DaynestUI) return window.DaynestUI.notify(message, type);
    const toast = $("#toast"); if (!toast) return;
    toast.textContent = message; toast.className = `toast visible ${type === "error" ? "error" : ""}`;
    window.setTimeout(() => { if (toast.textContent === message) toast.className = "toast"; }, 3200);
  }

  function formatPublished(value) {
    const date = new Date(value); if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 2000) return "未提供发布时间";
    const diff = Date.now() - date.getTime();
    if (diff >= 0 && diff < 3_600_000) return `${Math.max(1, Math.floor(diff / 60_000))} 分钟前`;
    if (diff >= 0 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
    return new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(date);
  }

  const categoryLabel = (value) => ({ world: "生活", science: "科学", technology: "科技", space: "太空", learning: "学习方法" }[value] || "综合");
  const articleDate = (article) => article.offline ? "原创练习" : formatPublished(article.published_at);
  const existingReading = (articleID) => state.library.find((item) => item.article?.id === articleID);

  function setRefreshBusy(busy) {
    const button = $("#english-refresh");
    if (!button) return;
    button.disabled = busy;
    button.textContent = busy ? "↻ 更新中…" : "↻ 更新内容";
    button.setAttribute("aria-busy", String(busy));
  }

  function syncEnglishAccount() {
    const token = localStorage.getItem("studyflow.token") || "";
    if (token === state.token) return token;
    loadVersion++; state.loading = false;
    setRefreshBusy(false);
    state.token = token; state.feed = null; state.articles = []; state.practice = []; state.practiceLoading = false; state.library = []; state.overview = {}; state.books = []; state.selected = null; state.words = []; state.initialized = false;
    $("#english-library-filter").value = "";
    renderLibrary();
    return token;
  }

  function filteredArticles() {
    const query = state.query.toLowerCase();
    const articles = state.mode === "practice" ? state.practice : state.articles;
    return articles.filter((article) => (!state.category || article.category === state.category) && (!state.level || article.difficulty === state.level) && (!query || `${article.title} ${article.summary} ${article.source}`.toLowerCase().includes(query)));
  }

  function articleCard(article) {
    const reading = existingReading(article.id);
    return `<article class="english-article-card"><div class="english-card-top"><span class="english-source-label">${escapeHTML(article.source)}</span><span class="english-level">${escapeHTML(article.difficulty)}</span></div><h3>${escapeHTML(article.title)}</h3><p>${escapeHTML(article.summary)}</p><div class="english-card-foot"><span>${categoryLabel(article.category)} · ${article.reading_minutes || 1} 分钟 · ${articleDate(article)}</span><button type="button" data-english-open="${escapeHTML(article.id)}">${reading?.status === "completed" ? "再次阅读" : reading ? "继续阅读" : "开始精读"} →</button></div></article>`;
  }

  function renderFeed() {
    const articles = filteredArticles();
    const featured = $("#english-featured"); const grid = $("#english-article-grid");
    const filtered = Boolean(state.query || state.category || state.level);
    const count = $("#english-result-count");
    $("#english-search-clear").hidden = !$("#english-search").value;
    $(".english-filters").setAttribute("data-filtered", String(filtered));
    count.textContent = "";
    featured.hidden = false;
    if (state.mode === "practice" && !state.practice.length) {
      featured.innerHTML = state.practiceLoading ? '<div class="english-loading">正在打开练习库…</div>' : '<div class="english-loading">练习库暂未加载。<button class="quiet" type="button" data-english-practice-retry>重试</button></div>';
      grid.innerHTML = "";
      return;
    }
    count.textContent = `${articles.length} 篇文章`;
    featured.hidden = filtered || !articles.length;
    if (!articles.length) {
      grid.innerHTML = filtered ? '<div class="english-empty">没有符合条件的文章。<button class="quiet" type="button" data-english-clear-filters>清除筛选</button></div>' : '<div class="english-empty">暂无可读文章。</div>';
      return;
    }
    if (filtered) {
      grid.innerHTML = articles.map(articleCard).join("");
      return;
    }
    const lead = articles[0];
    featured.innerHTML = `<div class="english-featured-content"><p class="eyebrow">${escapeHTML(lead.source)}</p><h2>${escapeHTML(lead.title)}</h2><p>${escapeHTML(lead.summary)}</p><div class="english-featured-meta"><span class="english-level">${escapeHTML(lead.difficulty)}</span><span>${categoryLabel(lead.category)}</span><span>约 ${lead.reading_minutes || 1} 分钟</span><span>${articleDate(lead)}</span></div><button class="english-featured-open" type="button" data-english-open="${escapeHTML(lead.id)}">开始精读 →</button></div>`;
    grid.innerHTML = articles.slice(1).map(articleCard).join("");
  }

  async function loadPractice() {
    const token = syncEnglishAccount();
    if (!token || state.practiceLoading) return;
    const status = $("#english-practice-status");
    const describe = () => state.practice.length + " 篇原创短文 · 可按 B1–C1 难度筛选";
    const embedded = state.articles.filter(article => article.offline);
    if (embedded.length) state.practice = embedded;
    if (state.practice.length) {
      status.textContent = describe();
      renderFeed();
      return;
    }
    state.practiceLoading = true;
    status.textContent = "正在加载原创短文…";
    renderFeed();
    try {
      const feed = await englishAPI("/api/v1/english/articles?mode=practice");
      if (token !== state.token || token !== (localStorage.getItem("studyflow.token") || "")) return;
      state.practice = Array.isArray(feed?.articles) ? feed.articles.filter(article => article.offline) : [];
      status.textContent = state.practice.length ? describe() : "请更新服务后重试加载练习库。";
    } catch (error) {
      if (token === state.token) status.textContent = error.message;
    } finally {
      if (token === state.token) {
        state.practiceLoading = false;
        if (state.mode === "practice") renderFeed();
      }
    }
  }

  function setReadingMode(mode) {
    state.mode = mode;
    document.querySelectorAll("[data-english-mode]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.englishMode === mode)));
    $("#english-feed-status").classList.toggle("hidden", mode !== "news");
    $("#english-practice-status").classList.toggle("hidden", mode !== "practice");
    if (mode === "practice") loadPractice();
    else if (state.feed) renderFeed();
    else loadEnglish();
  }

  function renderSources() {
    const sources = state.feed?.sources || [];
    $("#english-sources").innerHTML = sources.length ? sources.map((source) => `<div class="english-source-item"><div class="english-source-row ${source.available ? "available" : ""}"><span><i></i>${escapeHTML(source.name)}</span><b>${source.available ? `${source.count} 篇` : source.stale ? `缓存 ${source.count} 篇` : "暂不可用"}</b></div>${source.error ? `<small>${escapeHTML(source.error)}</small>` : ""}${source.stale && source.last_success_at ? `<small>最近成功：${escapeHTML(new Date(source.last_success_at).toLocaleString("zh-CN"))}</small>` : ""}</div>`).join("") : '<span class="english-loading">暂无状态信息</span>';
    const status = $("#english-feed-status");
    const offline = state.feed?.offline || (state.articles.length > 0 && state.articles.every((article) => article.offline));
    const checked = state.feed?.fetched_at ? new Date(state.feed.fetched_at).toLocaleString("zh-CN") : "尚未检查";
    status.classList.toggle("warning", !!state.feed?.degraded);
    status.textContent = offline ? `资讯暂不可达，当前为原创离线练习，并非最新新闻。检查于 ${checked}；页面打开期间将自动重试。` : `可用来源 ${sources.filter((source) => source.available).length}/${sources.length} · ${state.articles.length} 篇摘要${sources.some((source) => source.stale) ? "（含缓存内容）" : ""} · 检查于 ${checked}。按来源发布节奏更新，可手动刷新。`;
  }

  function renderOverview() {
    $("#english-week-count").textContent = state.overview.completed_this_week || 0;
    $("#english-saved-count").textContent = state.overview.saved || 0;
    $("#english-word-count").textContent = state.overview.new_words || 0;
    $("#english-streak-count").textContent = `${state.overview.streak_days || 0} 天`;
  }

  function setLibraryOpen(show) {
    const library = $("#english-library");
    if (show === !library.classList.contains("hidden")) return;
    if (show) feedScroll = window.scrollY;
    library.classList.toggle("hidden", !show);
    $("#english-browse").classList.toggle("hidden", show);
    $("#english-library-toggle").setAttribute("aria-expanded", String(show));
    if (show) $("#english-library-filter").focus({ preventScroll: true });
    window.scrollTo({ top: show ? 0 : feedScroll, behavior: "instant" });
  }

  function resetFilters() {
    state.query = state.category = state.level = "";
    for (const selector of ["#english-search", "#english-category", "#english-level"]) $(selector).value = "";
    renderFeed();
  }

  function renderLibrary() {
    const container = $("#english-library-list");
    const filter = $("#english-library-filter").value;
    const items = state.library.filter(reading => !filter || reading.status === filter);
    $("#english-library-count").textContent = `${items.length} 篇`;
    if (!items.length) { container.innerHTML = filter ? '<div class="english-empty">该状态下暂无记录。</div>' : '<div class="english-empty">阅读清单还是空的。打开文章后可保存为待读或标记完成。</div>'; return; }
    container.innerHTML = items.map((reading) => `<article class="english-library-row"><div><div><span class="english-library-status ${reading.status}">${reading.status === "completed" ? "已读" : "待读"}</span> <span class="english-source-label">${escapeHTML(reading.article.source)}</span></div><h4>${escapeHTML(reading.article.title)}</h4><p>${reading.article.reading_minutes || 1} 分钟 · ${reading.new_words?.length || 0} 个生词 · 更新于 ${formatPublished(reading.updated_at)}</p></div><div class="english-library-row-actions"><button class="quiet" type="button" data-english-open="${escapeHTML(reading.article.id)}">打开</button><button class="quiet" type="button" data-english-toggle="${escapeHTML(reading.id)}">${reading.status === "completed" ? "转为待读" : "标记完成"}</button><button class="quiet danger-text" type="button" data-english-delete="${escapeHTML(reading.id)}">删除</button></div></article>`).join("");
  }

  async function loadReadingData(version, token) {
    const [library, overview, books] = await Promise.allSettled([englishAPI("/api/v1/english/library"), englishAPI("/api/v1/english/overview"), englishAPI("/api/v1/word-books")]);
    if (version !== loadVersion || token !== (localStorage.getItem("studyflow.token") || "")) return;
    if (library.status === "fulfilled") state.library = library.value || [];
    if (overview.status === "fulfilled") state.overview = overview.value || {};
    if (books.status === "fulfilled") state.books = books.value || [];
    renderOverview(); renderLibrary();
    if (!$("#english-reader-dialog").open) renderWordBooks();
    if (state.feed) renderFeed();
  }

  async function loadEnglish(refresh = false) {
    if (!syncEnglishAccount()) {
      setRefreshBusy(false);
      if (refresh) notify("请先登录，再更新英语资讯。", "error");
      return;
    }
    if (state.loading) return; state.loading = true;
    const version = ++loadVersion, token = state.token;
    lastAttempt = Date.now();
    setRefreshBusy(true);
    $("#english-feed-status").textContent = "正在检查资讯来源…";
    const oldIDs = new Set(state.articles.map((article) => article.id));
    // Reading data must never hold the feed refresh button disabled.
    if (!refresh || !state.initialized) loadReadingData(version, token).catch(() => {});
    try {
      const feed = await englishAPI(`/api/v1/english/articles${refresh ? "?refresh=true" : ""}`);
      if (version !== loadVersion || token !== (localStorage.getItem("studyflow.token") || "")) return;
      if (!Array.isArray(feed?.articles)) throw new Error("资讯返回格式异常");
      state.feed = feed; state.articles = feed.articles; state.initialized = true;
      renderFeed(); renderSources();
      if (refresh) {
        const added = state.articles.filter((article) => !article.offline && !oldIDs.has(article.id)).length;
        if (feed.offline) notify("当前可读原创练习。资讯源的检查结果已更新。");
        else if (feed.degraded) notify(added ? added + " 篇新摘要已更新，部分来源暂不可用。" : "已更新可用来源的检查状态。");
        else notify(added ? `更新完成，新增 ${added} 篇摘要。` : "已检查最新资讯，暂无新增内容。");
      }
    } catch (error) {
      if (version !== loadVersion || token !== (localStorage.getItem("studyflow.token") || "")) return;
      $("#english-feed-status").classList.add("warning");
      $("#english-feed-status").textContent = `${error.message}${state.articles.length ? " 已保留上次内容。" : " 请点击更新内容重试。"}`;
      if (state.mode === "news" && !state.articles.length) {
        $("#english-featured").hidden = true;
        $("#english-result-count").textContent = "";
        $("#english-article-grid").innerHTML = '<div class="english-empty"><button class="quiet" type="button" data-english-retry>重新加载</button></div>';
      }
      notify(error.message, "error");
    } finally { if (version === loadVersion) { state.loading = false; setRefreshBusy(false); } }
  }

  function renderWordBooks() {
    const select = $("#english-wordbook");
    select.innerHTML = state.books.length ? state.books.map((book) => `<option value="${escapeHTML(book.id)}">${escapeHTML(book.name)}</option>`).join("") : '<option value="">暂无词书</option>';
  }

  function renderWordChips() {
    $("#english-word-chips").innerHTML = state.words.length ? state.words.map((word) => `<button type="button" data-english-word="${escapeHTML(word)}" class="${$("#english-wordbook-term").value === word ? "active" : ""}">${escapeHTML(word)}</button>`).join("") : "<small>选中或输入生词</small>";
  }

  function addWord(value) {
    const word = String(value || "").toLowerCase().trim().replace(/^[^a-z'-]+|[^a-z'-]+$/g, "");
    if (!word || !/[a-z]/.test(word) || word.includes(" ")) return;
    if (!state.words.includes(word)) state.words.push(word);
    $("#english-wordbook-term").value = word; $("#english-word-input").value = ""; renderWordChips();
  }

  function openReader(articleID) {
    const article = state.articles.find((item) => item.id === articleID) || state.practice.find((item) => item.id === articleID) || state.library.find((item) => item.article?.id === articleID)?.article;
    if (!article) return; state.selected = article;
    const reading = existingReading(article.id); state.words = [...(reading?.new_words || [])];
    $("#english-reader-source").textContent = article.source; $("#english-reader-title").textContent = article.title;
    $("#english-reader-meta").innerHTML = `<span class="english-level">${escapeHTML(article.difficulty)}</span><span>${categoryLabel(article.category)}</span><span>约 ${article.reading_minutes || 1} 分钟</span><span>${article.word_count || 0} 词</span>`;
    $("#english-reader-summary").textContent = article.summary; $("#english-reading-notes").value = reading?.notes || ""; $("#english-wordbook-term").value = ""; $("#english-wordbook-definition").value = "";
    const link = $("#english-original-link"), notice = $("#english-original-notice");
    const hasOriginal = !article.offline && /^https:\/\//i.test(article.url || "");
    $("#english-original-actions").hidden = !hasOriginal;
    if (hasOriginal) link.href = article.url;
    else link.removeAttribute("href");
    notice.textContent = hasOriginal ? "全文由原发布方提供" : "Daynest 原创短文";
    window.DaynestReadingTranslation?.setSource("english", [article.title, article.summary].join("\n\n"));
    $("#english-save-reading").textContent = reading ? "更新阅读笔记" : "保存稍后读"; renderWordChips(); renderWordBooks(); $("#english-reader-dialog").showModal();
  }

  async function saveReading(status) {
    if (!state.selected) return;
    const existing = existingReading(state.selected.id); const payload = { notes: $("#english-reading-notes").value.trim(), new_words: state.words, status };
    try {
      if (existing) await englishAPI(`/api/v1/english/library/${encodeURIComponent(existing.id)}`, { method: "PATCH", body: JSON.stringify(payload) });
      else await englishAPI("/api/v1/english/library", { method: "POST", body: JSON.stringify({ article: state.selected, ...payload }) });
      const [library, overview] = await Promise.all([englishAPI("/api/v1/english/library"), englishAPI("/api/v1/english/overview")]); state.library = library || []; state.overview = overview || {};
      renderFeed(); renderLibrary(); renderOverview(); notify(status === "completed" ? "已完成本次精读，记录已保存。" : "阅读内容已保存到清单。");
      if (status === "completed") $("#english-reader-dialog").close();
    } catch (error) { notify(error.message, "error"); }
  }

  async function saveWordToBook() {
    const bookID = $("#english-wordbook").value; const term = $("#english-wordbook-term").value.trim(); const definition = $("#english-wordbook-definition").value.trim();
    if (!bookID) { notify("请先在单词学习中创建词书。", "error"); return; }
    if (!term || !definition) { notify("请选择生词并填写语境释义。", "error"); return; }
    try { await englishAPI(`/api/v1/word-books/${encodeURIComponent(bookID)}/words`, { method: "POST", body: JSON.stringify({ term, definition, example: state.selected?.summary || "", notes: `来自英语精读：${state.selected?.title || ""}`, tags: ["english-reading"] }) }); $("#english-wordbook-definition").value = ""; notify(`“${term}”已加入词书。`); }
    catch (error) { notify(error.message, "error"); }
  }

  function speakArticle() {
    if (!state.selected || !window.speechSynthesis) { notify("当前浏览器不支持语音朗读。", "error"); return; }
    window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(`${state.selected.title}. ${state.selected.summary}`); utterance.lang = "en-US"; utterance.rate = .88; window.speechSynthesis.speak(utterance);
  }

  function bindEvents() {
    document.querySelector('[data-view="english"]')?.addEventListener("click", () => { syncEnglishAccount(); if (!state.initialized) loadEnglish(); });
    document.querySelectorAll("[data-english-mode]").forEach(button => button.addEventListener("click", () => setReadingMode(button.dataset.englishMode)));
    $("#english-featured").addEventListener("click", event => {
      if (event.target.closest("[data-english-practice-retry]")) loadPractice();
    });
    $("#english-refresh").addEventListener("click", () => loadEnglish(true));
    const search = $("#english-search");
    const applyQuery = event => {
      if (event?.isComposing) return;
      state.query = search.value.trim(); renderFeed();
    };
    search.addEventListener("input", applyQuery);
    search.addEventListener("compositionend", applyQuery);
    $("#english-search-clear").addEventListener("click", () => { search.value = ""; applyQuery(); search.focus(); });
    $("#english-reset-filters").addEventListener("click", resetFilters);
    $("#english-article-grid").addEventListener("click", event => {
      if (event.target.closest("[data-english-clear-filters]")) { resetFilters(); search.focus(); }
    });
    $("#english-category").addEventListener("change", () => { state.category = $("#english-category").value; renderFeed(); });
    $("#english-level").addEventListener("change", () => { state.level = $("#english-level").value; renderFeed(); });
    $("#english-library-toggle").addEventListener("click", () => setLibraryOpen(true));
    $("#english-library-close").addEventListener("click", () => {
      setLibraryOpen(false);
      if (document.activeElement?.closest("#english-library")) $("#english-library-toggle").focus({ preventScroll: true });
    });
    $("#english-library-filter").addEventListener("change", renderLibrary);
    $("#english-reader-close").addEventListener("click", () => $("#english-reader-dialog").close());
    $("#english-reader-dialog").addEventListener("click", (event) => { if (event.target === event.currentTarget) event.currentTarget.close(); });
    $("#english-speak").addEventListener("click", speakArticle); $("#english-speak-stop").addEventListener("click", () => window.speechSynthesis?.cancel());
    $("#english-add-word").addEventListener("click", () => addWord($("#english-word-input").value));
    $("#english-word-input").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); addWord(event.currentTarget.value); } });
    $("#english-reader-summary").addEventListener("mouseup", () => { const selected = window.getSelection()?.toString().trim() || ""; if (/^[a-zA-Z][a-zA-Z'-]{1,39}$/.test(selected)) addWord(selected); });
    $("#english-save-reading").addEventListener("click", () => saveReading(existingReading(state.selected?.id)?.status || "saved")); $("#english-complete-reading").addEventListener("click", () => saveReading("completed")); $("#english-save-word").addEventListener("click", saveWordToBook);
    document.addEventListener("click", async (event) => {
      const open = event.target.closest("[data-english-open]"); if (open) openReader(open.dataset.englishOpen);
      const word = event.target.closest("[data-english-word]"); if (word) { const value = word.dataset.englishWord; $("#english-wordbook-term").value = value; renderWordChips(); }
      const retry = event.target.closest("[data-english-retry]"); if (retry) loadEnglish(true);
      const toggle = event.target.closest("[data-english-toggle]"); if (toggle) { const reading = state.library.find((item) => item.id === toggle.dataset.englishToggle); if (reading) { await englishAPI(`/api/v1/english/library/${encodeURIComponent(reading.id)}`, { method: "PATCH", body: JSON.stringify({ status: reading.status === "completed" ? "saved" : "completed" }) }); await loadEnglish(); } }
      const remove = event.target.closest("[data-english-delete]"); if (remove && window.confirm("从阅读清单中删除这条记录？")) { await englishAPI(`/api/v1/english/library/${encodeURIComponent(remove.dataset.englishDelete)}`, { method: "DELETE" }); await loadEnglish(); notify("阅读记录已删除。"); }
    });
    const panel = $("#panel-english");
    if (panel) {
      new MutationObserver(() => { if (panel.classList.contains("active")) { syncEnglishAccount(); if (!state.initialized) loadEnglish(); } }).observe(panel, { attributes: true, attributeFilter: ["class"] });
      if (panel.classList.contains("active")) loadEnglish();
    }
  }

  bindEvents();
  window.setInterval(() => {
    if (document.hidden || !$("#panel-english")?.classList.contains("active") || $("#english-reader-dialog")?.open || state.loading) return;
    const next = Date.parse(state.feed?.next_refresh_at || "") || 0;
    if (Date.now() >= next && Date.now() - lastAttempt >= 60000) loadEnglish();
  }, 60000);
})();
