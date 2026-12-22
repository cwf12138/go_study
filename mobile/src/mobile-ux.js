const mobileTabs = [
  ['dashboard', '首页'], ['calendar', '日历'], ['moods', '心情'], ['all', '功能'],
];
const mobileTabViews = new Set(mobileTabs.map(([view]) => view));

const mobileGroups = [
  ['日常', [
    ['daily-checkins', '每日打卡', 'clipboard-check', '记录每天完成的任务'],
    ['destinations', '目的地推荐', 'compass', '联网查找适合出游的地方'],
  ]],
  ['记录', [
    ['ledger', '生活账本', 'wallet', '每日账户余额与变化'],
    ['timeline', '生活足迹', 'map-pin', '日常记录、商场与打卡点'],
  ]],
  ['学习', [
    ['vocabulary', '单词学习', 'languages', '安装词书和背单词'],
    ['english', '英语精读', 'newspaper', '读外刊和回看收藏'],
    ['literature', '阅读书房', 'book-open', '世界名著和古诗文'],
  ]],
];

// Native-only navigation and viewport behavior. Business actions keep using the
// existing page controls, including their draft and account protections.
export function installMobileUX() {
  const mount = () => {
    if (document.getElementById('mobile-tabs')) return;
    const app = document.getElementById('app-view');
    const functions = document.getElementById('panel-all');
    if (!app || !functions) return;
    const iconNames = {dashboard:'house',calendar:'calendar-days',moods:'smile',all:'layout-grid',settings:'sliders-horizontal',
      today:'calendar-check',add:'plus',review:'chart-no-axes-column',back:'chevron-left'};
    const icon = name => window.DaynestIcons.create(iconNames[name] || name);
    const routes = new Map();
    for (const node of document.querySelectorAll('.nav-link[data-view]')) {
      if (!routes.has(node.dataset.view)) routes.set(node.dataset.view, node);
    }
    routes.set('all', document.getElementById('mobile-functions-route'));
    const groups = mobileGroups.map(([title, entries]) => ({
      title,
      pages: entries
        .filter(([view]) => routes.has(view))
        .map(([view, label, iconName, description]) => ({ view, label, iconName, description })),
    }));
    document.body.classList.add('mobile-product');
    const narrow = window.matchMedia('(max-width:920px)');
    setupClassicReading();
    // Only the sheet header owns this gesture. Content retains normal scrolling.
    document.addEventListener('pointerdown', event => {
      if (!narrow.matches || !event.isPrimary || event.button !== 0 || event.target.closest('button,a,input')) return;
      const header = event.target.closest('dialog.mobile-product-sheet[open] > header');
      if (!header) return;
      const sheet = header.parentElement;
      const {pointerId, clientY} = event;
      const events = new AbortController();
      const options = {signal: events.signal};
      header.setPointerCapture(pointerId);
      function finish(end) {
        if (end.pointerId !== undefined && end.pointerId !== pointerId) return;
        events.abort();
        sheet.style.removeProperty('translate');
        if (end.type === 'pointerup' && end.clientY - clientY >= 72 && sheet.open) {
          if (sheet.requestClose) sheet.requestClose();
          else if (sheet.dispatchEvent(new Event('cancel',{cancelable:true}))) sheet.close();
        }
      }
      header.addEventListener('pointermove', move => {
        if (move.pointerId === pointerId) sheet.style.translate = `0 ${Math.max(0,move.clientY-clientY)}px`;
      }, options);
      for (const type of ['pointerup','pointercancel','lostpointercapture']) header.addEventListener(type,finish,options);
      sheet.addEventListener('close',finish,options);
    });
    const byID = id => document.getElementById(id);
    const topbar = app.querySelector('.topbar');
    const channelBack = document.createElement('button');
    channelBack.id = 'mobile-channel-back';
    channelBack.type = 'button';
    channelBack.hidden = true;
    channelBack.setAttribute('aria-label', '返回功能');
    channelBack.append(icon('back'));
    byID('page-title')?.before(channelBack);
    const profileButton = document.createElement('button');
    profileButton.type = 'button';
    profileButton.id = 'mobile-profile-open';
    profileButton.setAttribute('aria-label', '我的');
    profileButton.setAttribute('aria-haspopup', 'dialog');
    profileButton.setAttribute('aria-controls', 'mobile-profile');
    topbar?.prepend(profileButton);
    const pageAction = document.createElement('button');
    pageAction.id = 'mobile-page-action'; pageAction.type = 'button';
    topbar?.querySelector('.user-actions:not(.topbar-glance)')?.append(pageAction);
    const habitManage = document.createElement('button');
    habitManage.id='mobile-habit-manage';
    habitManage.type='button';
    habitManage.setAttribute('aria-label','管理习惯');
    habitManage.append(icon('sliders-horizontal'));
    habitManage.onclick=()=>byID('dci-manage').click();
    pageAction.after(habitManage);
    const mood = installMobileMood(narrow, icon);
    const vocabulary = installMobileVocabulary(narrow);
    const englishLibrary = byID('english-library');
    const actions = {
      ledger: ['查看余额历史', '历史', 'ledger-history'],
      'daily-checkins': ['新建打卡任务', '新建', 'dci-create'],
      vocabulary: ['选择或安装词书', '词书', 'vocab-open-catalog'],
      english: ['打开我的阅读', '我的阅读', 'english-library-toggle'],
    };
    const dashboard = byID('panel-dashboard');
    const dashboardGrid = dashboard?.querySelector('.today-grid');
    const profile = installProfile(profileButton, byID);
    const shortcuts = dashboard.querySelector('.today-shortcuts');
    const visitMark = document.createElement('span');
    visitMark.setAttribute('aria-hidden','true');
    visitMark.append(icon('map-pin'));
    byID('today-visit').firstElementChild.replaceWith(visitMark);
    dashboard.append(shortcuts);
    const agendaLink = dashboard.querySelector('.today-agenda [data-goto="calendar"]');
    agendaLink.replaceChildren('日历', icon('chevron-right'));
    dashboard.querySelector('.today-agenda h3').prepend(icon('calendar-check'));
    const restoreLayout = new Map();
    function moveForPhone(node, parent, before = null) {
      if (!node || !parent) return;
      if (!restoreLayout.has(node)) {
        const marker = document.createComment('standard layout');
        node.before(marker); restoreLayout.set(node, marker);
      }
      parent.insertBefore(node, before);
    }
    const calendarPanel = byID('panel-calendar');
    const fold = byID('calendar-fold');
    installMonthDrag(calendarPanel, fold, narrow);
    const search = document.createElement('button');
    search.id = 'calendar-phone-search'; search.type = 'button';
    search.setAttribute('aria-label','搜索日程'); search.append(icon('search'));
    search.setAttribute('aria-haspopup','dialog');
    search.setAttribute('aria-controls','calendar-find');
    search.onclick = () => {
      byID('calendar-find').showModal();
      byID('calendar-find-input').focus();
      byID('calendar-find-input').dispatchEvent(new Event('input'));
    };
    byID('calendar-today').after(search);
    const more = icon('ellipsis'); more.classList.add('calendar-more-icon');
    byID('calendar-filter-open').append(more);
    byID('calendar-create').firstElementChild.replaceChildren(icon('plus'));
    byID('calendar-phone-info').onclick = () => {
      const card = calendarPanel.querySelector('.calendar-day-card');
      card.open = true; card.scrollIntoView({block:'nearest'});
    };
    byID('calendar-weather').onclick = () => document.querySelector('.weather-widget')?.click();
    function arrangePages() {
      byID('calendar-tools-title').textContent = narrow.matches ? '日历选项' : '视图与筛选';
      if (narrow.matches) {
        moveForPhone(byID('topbar-glance'), dashboard, shortcuts);
        moveForPhone(byID('today-date'), byID('page-title')?.parentElement);
        moveForPhone(dashboardGrid?.querySelector('.today-agenda'), dashboardGrid, dashboardGrid?.firstElementChild);
        const calendar = byID('panel-calendar');
        const dateNavigation = byID('calendar-date-navigation');
        const viewOptions = byID('calendar-view-options');
        moveForPhone(byID('calendar-prev'), dateNavigation);
        moveForPhone(byID('calendar-next'), dateNavigation);
        moveForPhone(calendar?.querySelector('.calendar-view-switch'), viewOptions);
        moveForPhone(viewOptions, calendar.querySelector('.calendar-toolbar'));
        moveForPhone(calendar?.querySelector('.calendar-tool-icons'), calendar?.querySelector('.calendar-nav-actions'), byID('calendar-create'));
        moveForPhone(byID('calendar-create'), calendar.querySelector('.calendar-nav-actions'), search);
        moveForPhone(byID('daily-trigger'), byID('topbar-glance'));
        const calendarSurface = calendar?.querySelector('.calendar-main-card');
        moveForPhone(calendar?.querySelector('.calendar-toolbar'), calendarSurface, calendarSurface?.firstChild);
        if (dateNavigation) dateNavigation.hidden = false;
        if (viewOptions) viewOptions.hidden = false;
        const lesson = byID('panel-vocabulary');
        moveForPhone(lesson?.querySelector('.vocab-status-bar'), lesson, lesson?.querySelector('.vocab-study-tools'));
        moveForPhone(lesson?.querySelector('.vocab-stat-grid'), lesson, lesson?.querySelector('.vocab-footnote'));
      } else {
        for (const [node, marker] of restoreLayout) marker.after(node);
        for (const id of ['calendar-date-navigation', 'calendar-view-options']) {
          const section = byID(id);
          if (section) section.hidden = true;
        }
      }
    }
    narrow.addEventListener('change', () => { arrangePages(); schedule(); });
    arrangePages();
    function launchAction(view) {
      if (view === 'calendar') {
        byID('calendar-today')?.click();
        byID('calendar-create')?.click();
        return;
      }
      if (view === 'moods') { mood?.today(); return; }
      if (view === 'english' && !englishLibrary?.classList.contains('hidden')) { byID('english-library-close')?.click(); return; }
      const action = actions[view], target = byID(action?.[2]);
      if (!target || target.disabled) return;
      if (!action[3]) { target.click(); return; }
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      target.focus({ preventScroll: true });
    }
    pageAction.addEventListener('click', () => launchAction(document.body.dataset.mobileView));
    byID('today-visit')?.addEventListener('click', () => {
      if (!go('timeline')) return;
      byID('trail-open-visited').click();
      byID('walk-here').click();
    });
    // Only mood capture opens an editor. Daily check-ins use standard navigation.
    dashboard.addEventListener('click', event => {
      if (!narrow.matches || !event.target.closest('.today-shortcuts [data-goto="moods"]')) return;
      event.preventDefault(); event.stopPropagation();
      if (go('moods')) requestAnimationFrame(() => launchAction('moods'));
    });
    const nav = document.createElement('nav'); nav.id = 'mobile-tabs'; nav.className = 'mobile-tabs'; nav.setAttribute('aria-label', '主要功能'); nav.hidden = true;
    for (const [view, title] of mobileTabs) {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.mobileView = view;
      const label = document.createElement('span'); label.textContent = title;
      const mark = document.createElement('span'); mark.className = 'mobile-tab-mark'; mark.append(icon(view));
      button.append(mark, label); nav.append(button);
      if (view === 'moods') button.setAttribute('aria-label', '心情日历');
    }
    const all = nav.querySelector('[data-mobile-view=all]');
    document.body.append(nav);
    all.setAttribute('aria-controls', functions.id);
    const list = byID('mobile-functions-list');
    const recentSection = functions.querySelector('.mobile-functions-recent');
    const recentList = recentSection.querySelector('div');
    const secondaryPages = new Map(groups.flatMap(group => group.pages.map(page => [page.view, { ...page, group: group.title }])));
    for (const { title, pages } of groups) {
      if (!pages.length) continue;
      const section = document.createElement('section');
      section.dataset.mobileGroup = title;
      const heading = document.createElement('h2');
      heading.textContent = title;
      const grid = document.createElement('div');
      grid.className = 'mobile-functions-grid';
      for (const page of pages) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.mobileTarget = page.view;
        fillChannelCard(button, page, title);
        grid.append(button);
      }
      section.append(heading, grid);
      list.append(section);
    }
    let scheduled = false, functionTarget = '';
    let recentKey = '', recent = [];
    const authenticated = () => !app.classList.contains('hidden');
    function syncRecent(view) {
      const account = window.DaynestAccount?.current?.();
      const key = account ? 'daynest.mobile.recent.' + JSON.stringify([account.server, account.userID]) : '';
      if (key !== recentKey) {
        recentKey = key; recent = [];
        try {
          const stored = key && JSON.parse(localStorage.getItem(key));
          if (Array.isArray(stored)) recent = [...new Set(stored.filter(item => secondaryPages.has(item)))].slice(0, 4);
        } catch (_) { /* Navigation is available without local storage. */ }
      }
      if (!key || !secondaryPages.has(view) || recent[0] === view) return;
      recent = [view, ...recent.filter(item => item !== view)].slice(0, 4);
      try { localStorage.setItem(key, JSON.stringify(recent)); } catch (_) { /* Keep the in-memory history. */ }
    }
    function renderRecent() {
      recentSection.hidden = !recent.length;
      recentList.replaceChildren();
      for (const view of recent) {
        const page = secondaryPages.get(view);
        const button = document.createElement('button');
        button.type = 'button'; button.dataset.mobileRecent = view; button.dataset.channelGroup = page.group;
        const mark = document.createElement('span');
        mark.append(icon(page.iconName));
        button.append(mark, document.createTextNode(page.label));
        recentList.append(button);
      }
    }
    function go(view) {
      const page = routes.get(view);
      if (!authenticated() || !page) return false;
      const fromFunctions = functions.classList.contains('active');
      page.click();
      if (!byID('panel-' + view)?.classList.contains('active')) return false;
      if (fromFunctions && secondaryPages.has(view)) {
        functionTarget = view;
        byID('main-content')?.focus({ preventScroll: true });
      }
      return true;
    }
    function openFunctions() {
      if (!authenticated()) return;
      if (functions.classList.contains('active')) {
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      if (functionTarget && functionTarget === document.body.dataset.mobileView) {
        window.history.back();
        return;
      }
      if (go('all')) {
        window.scrollTo({ top: 0, behavior: 'instant' });
        byID('main-content')?.focus({ preventScroll: true });
      }
    }
    channelBack.addEventListener('click', () => window.history.back());
    nav.addEventListener('click', event => {
      const button = event.target.closest('[data-mobile-view]'); if (!button) return;
      const view = button.dataset.mobileView;
      if (view === 'all') { openFunctions(); return; }
      if (view === 'moods' && byID('panel-moods')?.classList.contains('active')) { mood?.calendar(); return; }
      if (byID('panel-' + view)?.classList.contains('active')) { window.scrollTo({ top: 0, behavior: 'instant' }); return; }
      go(view);
    });
    const menu = document.getElementById('mobile-menu');
    menu?.addEventListener('click', event => { event.preventDefault(); event.stopImmediatePropagation(); openFunctions(); },true);
    if (menu) {
      menu.setAttribute('aria-controls', functions.id);
      menu.setAttribute('aria-label','打开功能');
      menu.removeAttribute('aria-expanded');
    }
    if (menu) menu.replaceChildren(icon('all'));
    document.getElementById('diagnostics-open')?.replaceChildren(icon('settings'));
    functions.addEventListener('click',event=>{
      const recentButton = event.target.closest('[data-mobile-recent]');
      if (recentButton) { go(recentButton.dataset.mobileRecent); return; }
      const target = event.target.closest('[data-mobile-target]'); if (target) { go(target.dataset.mobileTarget); return; }
    });
    let entrance;
    function stopEntrance() {
      entrance?.cancel();
      entrance = undefined;
    }
    narrow.addEventListener('change', stopEntrance);
    function enterPanel(panel, previous, view) {
      stopEntrance();
      if (!previous || !view || !panel?.animate || !narrow.matches || document.hidden) return;
      const push = (previous === 'all' || previous === 'dashboard') && secondaryPages.has(view);
      const pop = (view === 'all' || view === 'dashboard') && secondaryPages.has(previous);
      const lateral = mobileTabViews.has(previous) && mobileTabViews.has(view);
      if ((!push && !pop && !lateral) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (lateral) {
        const mark = nav.querySelector(`[data-mobile-view="${view}"] .mobile-tab-mark`);
        entrance = mark?.animate([{scale:'.84'},{scale:'1.06',offset:.65},{scale:'1'}],
          {duration:190,easing:'ease-out'});
        return;
      }
      const distance = push?10:-8;
      entrance = panel.animate([{transform:'translate3d(' + distance + 'px,0,0)'}, {transform:'none'}], {
        id:'daynest-page', duration:210, easing:'cubic-bezier(.18,.82,.23,1)'
      });
      entrance.onfinish = event => { if (entrance === event.target) entrance = undefined; };
    }
    function sync() {
      scheduled = false;
      const panel = document.querySelector('.panel.active');
      const visible = authenticated(), view = panel?.id.replace(/^panel-/,'') || 'dashboard';
      const previous = document.body.dataset.mobileView;
      const next = visible ? view : '';
      nav.hidden = !visible; document.body.classList.toggle('mobile-has-tabs',visible);
      if (previous !== next) {
        document.body.dataset.mobileView = next;
        enterPanel(panel, previous, next);
      }
      if (!visible || functionTarget !== view) functionTarget = '';
      channelBack.hidden = !functionTarget;
      syncRecent(visible ? view : '');
      if (visible && view === 'all' && previous !== view) renderRecent();
      profile.sync(visible && view === 'dashboard' ? byID('user-name')?.textContent : '');
      if (view === 'moods') byID('page-title').textContent = '心情日历';
      const action = actions[view], target = byID(action?.[2]);
      pageAction.hidden = !visible || !action || !!(action[2] && !target);
      pageAction.disabled = !!target?.disabled;
      habitManage.hidden = !visible || view!=='daily-checkins';
      if (action) {
        const inLibrary = view === 'english' && englishLibrary && !englishLibrary.classList.contains('hidden');
        pageAction.setAttribute('aria-label', inLibrary ? '返回精读文章列表' : action[0]); pageAction.textContent = inLibrary ? '回文章' : action[1];
        if(view==='daily-checkins')pageAction.replaceChildren(icon('plus'));
        pageAction.classList.toggle('mobile-action-label',view!=='daily-checkins');
      }
      for (const button of nav.querySelectorAll('[data-mobile-view]')) {
        const selected = button.dataset.mobileView === view;
        const nested = button === all && !mobileTabViews.has(view);
        button.classList.toggle('active',selected || nested);
        if (selected) button.setAttribute('aria-current','page'); else button.removeAttribute('aria-current');
      }
      if (!visible || (previous === 'moods' && view !== 'moods')) mood?.reset();
      if (!visible || (previous === 'vocabulary' && view !== 'vocabulary')) vocabulary?.close();
      if (visible && previous !== next) for (const tabs of app.querySelectorAll('.workspace-tabs:not(.hidden)')) {
        const selected = tabs.querySelector('.nav-link.active');
        if (selected) tabs.scrollLeft += selected.getBoundingClientRect().left - tabs.getBoundingClientRect().left - (tabs.clientWidth - selected.offsetWidth) / 2;
      }
      if (!visible) for (const id of ['mobile-share-connection']) { const overlay = document.getElementById(id); if (overlay?.open) overlay.close(); }
    }
    const schedule = () => { if (!scheduled) { scheduled = true; queueMicrotask(sync); } };
    const observer = new MutationObserver(schedule);
    for (const node of [app,...document.querySelectorAll('.panel'),englishLibrary].filter(Boolean)) observer.observe(node,{attributes:true,attributeFilter:['class']});
    for (const [, , id] of Object.values(actions)) if (byID(id)) observer.observe(byID(id), { attributes: true, attributeFilter: ['disabled'] });
    document.addEventListener('daynest:account-ready',schedule); window.addEventListener('hashchange',schedule);
    document.addEventListener('daynest:account-name-changed', schedule);
    document.addEventListener('daynest:account-leaving', () => profile.sync(''));

    const textField = node => node?.matches?.('textarea,input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]):not([type=color]):not([type=file])');
    let baseline = window.innerHeight, viewportWidth = window.innerWidth;
    function viewport() {
      const height = window.visualViewport?.height || window.innerHeight;
      if (Math.abs(window.innerWidth - viewportWidth) > 80) { baseline = height; viewportWidth = window.innerWidth; }
      if (!textField(document.activeElement)) baseline = Math.max(baseline,height);
      const keyboard = !!textField(document.activeElement) && baseline-height > 120;
      document.documentElement.style.setProperty('--mobile-viewport-height',height+'px');
      document.body.classList.toggle('mobile-keyboard-open',keyboard);
    }
    window.visualViewport?.addEventListener('resize',viewport); window.addEventListener('resize',viewport);
    document.addEventListener('focusin',event=>{viewport();if(textField(event.target))setTimeout(()=>{if(document.activeElement===event.target)event.target.scrollIntoView({block:'nearest',behavior:'instant'});},250);});
    document.addEventListener('focusout',()=>setTimeout(viewport,100));

    window.DaynestMobileUX = {
      openVocabularyBooks: () => vocabulary?.openBooks(),
      vocabularyBookReady: () => vocabulary?.bookReady(),
      back() {
        if (!narrow.matches) return false;
        const view = document.body.dataset.mobileView;
        if (view==='timeline' && document.querySelector('.atlas-book .book-back:not([hidden])')) {
          byID('book-return').click(); return true;
        }
        if (view === 'moods' && mood?.back()) return true;
        if (view === 'english' && englishLibrary && !englishLibrary.classList.contains('hidden')) {
          byID('english-library-close')?.click(); pageAction.focus({ preventScroll: true }); return true;
        }
        return false;
      },
    };
    sync(); viewport();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true}); else mount();
}

function installMonthDrag(panel, fold, narrow) {
  const canvas = panel.querySelector('#calendar-canvas');
  const layout = panel.querySelector('.calendar-main-card');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let drag, motion, frame, blocked = false;
  const clamp = n => Math.max(0, Math.min(1, n));
  const collapsed = () => panel.classList.contains('week-strip');

  // Measure once per gesture, before any writes. Keep the selected row in view.
  function measure() {
    const grid = canvas.querySelector('.calendar-month-grid');
    const selected = grid?.querySelector('.selected');
    if (!selected) return;
    const row = selected.getBoundingClientRect().height;
    const rows = Number(grid.style.getPropertyValue('--month-rows'));
    if (!row || rows < 2) return;
    return { grid, row, travel:row * (rows - 1), shift:row * Number(selected.dataset.week),
      progress:motion?.progress ?? (collapsed() ? 1 : 0) };
  }
  function draw(m, progress) {
    m.progress = progress;
    canvas.style.height = (m.row + m.travel * (1 - progress)) + 'px';
    m.grid.style.transform = 'translate3d(0,' + Math.round(-m.shift * progress) + 'px,0)';
  }
  function finish(close) {
    cancelAnimationFrame(frame);
    panel.classList.toggle('week-strip',close);
    fold.setAttribute('aria-expanded',String(!close));
    fold.setAttribute('aria-label',close ? '展开月历' : '收起月历');
    panel.classList.remove('month-dragging');
    canvas.style.removeProperty('height');
    motion?.grid.style.removeProperty('transform');
    motion = drag = null;
  }
  function settle(close) {
    const m = motion || measure();
    if (!m || reduced.matches) return finish(close);
    motion = m;
    panel.classList.add('month-dragging');
    cancelAnimationFrame(frame);
    const from = m.progress, delta = Number(close) - from;
    const duration = 110 + Math.abs(delta) * 145;
    const start = performance.now();
    function tick(now) {
      const t = clamp((now - start) / duration);
      if (t >= 1 || !m.grid.isConnected) return finish(close);
      draw(m, from + delta * (1 - (1 - t) ** 3));
      frame = requestAnimationFrame(tick);
    }
    draw(m, from);
    frame = requestAnimationFrame(tick);
  }
  layout.addEventListener('pointerdown', e => {
    blocked = false;
    if (!narrow.matches || panel.dataset.calendarMode !== 'month' || !e.isPrimary || e.button !== 0 ||
        !e.target.closest('#calendar-fold,#calendar-canvas,#calendar-weekdays')) return;
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, last:e.clientY, time:e.timeStamp, speed:0 };
  });
  layout.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dy = e.clientY - drag.y, dx = e.clientX - drag.x;
    if (!drag.m) {
      if (Math.max(Math.abs(dx),Math.abs(dy)) < 6) return;
      if (Math.abs(dx) > Math.abs(dy)) { drag = null; return; }
      const m = measure();
      if (!m) return;
      cancelAnimationFrame(frame);
      motion = drag.m = m;
      drag.from = m.progress;
      layout.setPointerCapture(e.pointerId);
      panel.classList.add('month-dragging');
      blocked = true;
    }
    const dt = e.timeStamp - drag.time;
    if (dt > 0) drag.speed = (e.clientY - drag.last) / dt;
    drag.time = e.timeStamp; drag.last = e.clientY;
    const m = drag.m;
    m.progress = clamp(drag.from - dy / m.travel);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draw(m,m.progress));
  }, {passive:true});
  function release(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.m) return;
    const velocity = e.timeStamp - d.time < 85 ? d.speed : 0;
    const close = Math.abs(velocity) > .46 ? velocity < 0 : d.m.progress >= .5;
    settle(e.type === 'pointerup' ? close : collapsed());
  }
  layout.addEventListener('pointerup', release);
  layout.addEventListener('pointercancel', release);
  layout.addEventListener('lostpointercapture', e => { if (e.target === layout) release(e); });
  layout.addEventListener('click', e => {
    if (blocked && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); }
    blocked = false;
  }, true);
  fold.addEventListener('click', () => settle(!collapsed()));
  const reset = () => { if (motion || drag) finish(collapsed()); };
  new MutationObserver(reset).observe(canvas,{childList:true});
  new MutationObserver(reset).observe(panel,{attributes:true,attributeFilter:['data-calendar-mode']});
  window.addEventListener('resize',reset);
  document.addEventListener('daynest:account-leaving', () => finish(false));
}

function setupClassicReading() {
  const view = document.getElementById('literature-classics-view');
  const reader = document.getElementById('classic-reader-dialog');
  if (!view || !reader) return;
  const controls = document.createElement('div');
  controls.className = 'classic-sources';
  controls.setAttribute('role','group');
  controls.setAttribute('aria-label','篇目来源');
  controls.innerHTML = '<button type="button" data-source="library">馆藏精选</button><button type="button" data-source="remote">联网推荐</button><button type="button" data-source="favorites">我的收藏</button>';
  function select(source) {
    view.dataset.source = source;
    for(const tab of controls.children) tab.setAttribute('aria-pressed',String(tab.dataset.source===source));
  }
  controls.onclick = event=>{
    const source=event.target.dataset.source;
    if(!source || source===view.dataset.source)return;
    select(source);
    view.dispatchEvent(new Event('daynest:classic-source'));
  };
  view.prepend(controls);
  select('library');
  const tools = reader.querySelector('.classic-reading-actions');
  const status = reader.querySelector('#classic-study-state');
  status.setAttribute('role','status');
  reader.querySelector('.classic-study-actions').before(status);
  const size = document.createElement('button');
  size.type = 'button';
  size.className = 'quiet';
  size.id = 'classic-font-size';
  const sizes = ['标准','大字','特大'];
  function setSize(index) {
    reader.dataset.fontSize = String(index);
    size.textContent = sizes[index];
    size.setAttribute('aria-label', '字号：'+sizes[index]+'，切换至'+sizes[(index+1)%3]);
  }
  const key = 'daynest.classics.font';
  let initial = 0;
  try { initial = Number(localStorage.getItem(key)); } catch {}
  setSize([0,1,2].includes(initial) ? initial : 0);
  size.onclick = () => {
    setSize((Number(reader.dataset.fontSize)+1)%3);
    try { localStorage.setItem(key,reader.dataset.fontSize); } catch {}
  };
  tools.querySelector('#classic-toggle-translation').after(size);
  reader.querySelector('#classic-speak').textContent = '朗读原文';
  reader.querySelector('#classic-reader-translation-note').textContent = '译文与赏析仅供学习参考';
  document.addEventListener('daynest:account-leaving',()=>select('library'));
}

function fillChannelCard(button, page, group) {
  button.dataset.channelGroup = group;
  const mark = document.createElement('span');
  mark.className = 'mobile-function-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.append(window.DaynestIcons.create(page.iconName));
  const text = document.createElement('span');
  text.className = 'mobile-function-copy';
  const title = document.createElement('strong');
  const description = document.createElement('small');
  title.textContent = page.label;
  description.textContent = page.description;
  text.append(title, description);
  button.append(mark, text);
}

function installProfile(trigger, byID) {
  const symbol = window.DaynestIcons.markup;
  trigger.innerHTML = '<span class="mobile-profile-trigger-initial" aria-hidden="true"></span><span>我的</span>';
  const dialog = document.createElement('dialog');
  dialog.id = 'mobile-profile';
  dialog.className = 'mobile-product-sheet';
  dialog.setAttribute('aria-labelledby', 'mobile-profile-title');
  dialog.innerHTML = `
    <header><h2 id="mobile-profile-title">我的</h2><button type="button" aria-label="关闭我的" data-profile-close>${symbol('x')}</button></header>
    <div class="mobile-profile-body">
      <div class="mobile-profile-identity">
        <span aria-hidden="true" data-profile-initial></span><strong data-profile-name></strong>
        <button type="button" class="mobile-profile-rename" aria-label="修改用户名" aria-controls="mobile-profile-name-form" aria-expanded="false">${symbol('pencil')}改名</button>
      </div>
      <form id="mobile-profile-name-form" hidden>
        <label for="mobile-profile-name">用户名</label>
        <input id="mobile-profile-name" name="name" type="text" autocomplete="nickname" enterkeyhint="done" maxlength="80" required>
        <p role="status" aria-live="polite" class="mobile-profile-name-status"></p>
        <div><button type="button" class="quiet" data-cancel-rename>取消</button><button type="submit" class="primary">保存</button></div>
      </form>
      <div class="mobile-profile-actions">
        <button type="button" role="switch" aria-checked="false" data-profile-action="theme">
          <span class="mobile-profile-icon">${symbol('sliders-horizontal')}</span><span class="mobile-profile-copy">深色模式</span><span class="mobile-profile-switch" aria-hidden="true"></span>
        </button>
        <button type="button" aria-haspopup="dialog" data-profile-action="data">
          <span class="mobile-profile-icon">${symbol('notebook-pen')}</span><span class="mobile-profile-copy">我的数据<small>导出个人记录</small></span>${symbol('chevron-right')}
        </button>
        <button type="button" aria-haspopup="dialog" aria-controls="content-search-dialog" data-profile-action="search">
          <span class="mobile-profile-icon">${symbol('search')}</span><span class="mobile-profile-copy">搜索记录</span>${symbol('chevron-right')}
        </button>
        <button type="button" aria-haspopup="dialog" data-profile-action="connection">
          <span class="mobile-profile-icon">${symbol('repeat')}</span><span class="mobile-profile-copy">服务连接<small data-profile-connection></small></span>${symbol('chevron-right')}
        </button>
      </div>
      <button type="button" class="mobile-profile-logout" data-profile-action="logout">退出账号</button>
    </div>`;
  document.body.append(dialog);
  const initialBadge = trigger.querySelector('.mobile-profile-trigger-initial');
  const theme = dialog.querySelector('[data-profile-action="theme"]');
  const connection = dialog.querySelector('[data-profile-connection]');
  const displayedName = dialog.querySelector('[data-profile-name]');
  const rename = dialog.querySelector('.mobile-profile-rename');
  const nameForm = dialog.querySelector('#mobile-profile-name-form');
  const nameField = nameForm.elements.name;
  const nameStatus = nameForm.querySelector('[role="status"]');
  const saveName = nameForm.querySelector('[type="submit"]');
  const cancelName = nameForm.querySelector('[data-cancel-rename]');
  function editName(open, focus = false) {
    rename.setAttribute('aria-expanded', String(open));
    nameForm.hidden = !open;
    nameStatus.textContent = '';
    if (open) nameField.value = displayedName.textContent;
    if (focus) (open ? nameField : rename).focus({ preventScroll: true });
  }
  rename.addEventListener('click', () => {
    if (!saveName.disabled) editName(nameForm.hidden, true);
  });
  cancelName.addEventListener('click', () => editName(false, true));
  nameForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (saveName.disabled) return;
    const name = nameField.value.trim();
    if (!name || [...name].length > 40 || /\p{Cc}/u.test(name)) {
      nameStatus.textContent = '请输入 1–40 个字符的用户名。';
      nameField.focus();
      return;
    }
    if (name === displayedName.textContent) { editName(false, true); return; }
    const account = window.DaynestAccount;
    nameField.readOnly = saveName.disabled = cancelName.disabled = true;
    nameStatus.textContent = '正在保存…';
    try {
      await account.updateName(name);
      editName(false, dialog.open);
    } catch (error) {
      if (window.DaynestAccount === account && account?.current() && dialog.open) {
        nameStatus.textContent = [404, 405].includes(error.status)
          ? '服务需要更新后才能修改用户名。'
          : '保存失败，请稍后重试。';
      }
    } finally {
      nameField.readOnly = saveName.disabled = cancelName.disabled = false;
    }
  });
  function updateTheme() {
    theme.setAttribute('aria-checked', String(document.documentElement.dataset.theme === 'dark'));
  }
  function updateConnection() {
    const state = window.DaynestMobile?.getConnectionInfo?.()?.state;
    connection.textContent = {online:'已连接',offline:'暂不可达'}[state] || '尚未检查';
    connection.dataset.state = state || 'unknown';
  }
  window.addEventListener('daynest:connection-status', updateConnection);
  trigger.addEventListener('click', () => {
    if (trigger.hidden || dialog.open) return;
    updateTheme();
    updateConnection();
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    editName(false);
    if (!trigger.hidden && !document.querySelector('dialog[open]')) trigger.focus({ preventScroll: true });
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog || event.target.closest('[data-profile-close]')) { dialog.close(); return; }
    const action = event.target.closest('[data-profile-action]')?.dataset.profileAction;
    if (action === 'theme') { byID('theme-toggle')?.click(); updateTheme(); return; }
    if (action === 'search') {
      dialog.close();
      trigger.focus({ preventScroll: true });
      document.dispatchEvent(new CustomEvent('daynest:open-content-search'));
      return;
    }
    if (action === 'data') window.DaynestSettings?.openData();
    if (action === 'connection') window.DaynestMobile?.openConnectionSettings?.();
    if (action === 'logout') { dialog.close(); byID('logout')?.click(); }
  });

  const dataPanel = byID('dc-panel');
  const exportSection = byID('dc-export-section');
  const settings = byID('dg-dialog');
  if (dataPanel && exportSection && settings) {
    settings.classList.add('mobile-settings-dialog');
    const advanced = document.createElement('details');
    advanced.id = 'dc-advanced';
    const summary = document.createElement('summary');
    summary.textContent = '记录概览与高级工具';
    advanced.append(summary);
    for (const child of [...dataPanel.children]) advanced.append(child);
    dataPanel.append(exportSection,byID('calendar-local-data'),advanced);
    settings.addEventListener('close', () => { advanced.open = false; });
  }
  return {
    sync(name) {
      const initial = [...(name || '').trim()][0] || 'D';
      initialBadge.textContent = initial;
      trigger.hidden = !name;
      dialog.querySelector('[data-profile-initial]').textContent = initial;
      displayedName.textContent = name || '';
      if (!name && dialog.open) dialog.close();
    },
  };
}

function installMobileMood(narrow, icon) {
  const panel = document.getElementById('panel-moods');
  if (!panel) return null;
  const title = panel.querySelector('#mood-selected-date');
  const month = panel.querySelector('#mood-month-open'), today = panel.querySelector('#mood-today');
  const monthTitle = panel.querySelector('#mood-month-title');
  const monthSheet = document.getElementById('mood-month-dialog');
  const calendar = panel.querySelector('#mood-calendar');
  const calendarViewport = document.createElement('div');
  calendarViewport.className = 'mobile-mood-grid-viewport';
  calendar.before(calendarViewport);
  calendarViewport.append(calendar);
  const footer = document.createElement('div');
  footer.className = 'mobile-mood-footer';
  footer.setAttribute('role', 'group');
  footer.setAttribute('aria-label', '心情日历操作');
  const monthSummary = document.createElement('section');
  monthSummary.className = 'mobile-mood-summary';
  monthSummary.setAttribute('aria-label', '月历记录概览');
  const monthCopy = document.createElement('div');
  const monthCount = document.createElement('strong');
  const monthLatest = document.createElement('p');
  monthCopy.append(monthCount, monthLatest);
  monthSummary.append(icon('calendar-check'), monthCopy);
  calendarViewport.after(monthSummary, footer);

  function button(id, label, iconName) {
    const control = document.createElement('button');
    control.type = 'button'; control.id = id;
    if (iconName) control.append(icon(iconName));
    const text = document.createElement('span');
    text.textContent = label; control.append(text);
    return control;
  }
  const add = button('mobile-mood-add', '记今天', 'add');
  const review = button('mobile-mood-review', '月度回顾', 'review');
  footer.append(add, review);

  const reviewHeader = document.createElement('header');
  reviewHeader.className = 'mobile-mood-review-head';
  const reviewBack = button('mobile-mood-review-back', '月历', 'back');
  reviewBack.setAttribute('aria-label', '返回心情月历');
  const reviewTitle = document.createElement('h2');
  reviewTitle.tabIndex = -1;
  reviewHeader.append(reviewBack, reviewTitle);
  panel.prepend(reviewHeader);

  const card = panel.querySelector('.mood-entry-card');
  const cardAnchor = document.createComment('mood editor');
  card.before(cardAnchor);
  const sheet = document.createElement('dialog');
  sheet.id = 'mobile-mood-entry';
  sheet.className = 'mobile-product-sheet';
  sheet.setAttribute('aria-labelledby', title.id);
  sheet.setAttribute('aria-describedby', 'mood-draft-status');
  add.setAttribute('aria-haspopup', 'dialog');
  add.setAttribute('aria-controls', sheet.id);
  panel.append(sheet);
  const close = button('mobile-mood-entry-close', '', 'x');
  close.setAttribute('aria-label', '关闭心情记录');
  const deleteButton = card.querySelector('#delete-mood-entry');
  const deleteAnchor = document.createComment('delete mood');
  deleteButton.before(deleteAnchor);
  title.tabIndex = -1;

  const form = panel.querySelector('#mood-form');
  const optional = document.createElement('details'); optional.className = 'mobile-mood-optional';
  const summary = document.createElement('summary'); summary.textContent = '压力、精力与其他细节'; optional.append(summary);
  form.querySelector('.mood-writing-meta').before(optional);
  const fields = [form.querySelector('.mood-level-grid'), form.querySelector('#mood-activities').parentElement, form.querySelector('#mood-tags').closest('label')];
  const anchors = fields.map(field => { const anchor = document.createComment('mood field'); field.before(anchor); return anchor; });
  const todayAnchor = document.createComment('today button'); today.before(todayAnchor);

  function showReview(show, focus = false) {
    panel.dataset.mobileMoodPane = show ? 'review' : 'calendar';
    if (show) {
      reviewTitle.textContent = monthTitle.textContent + ' · 月度回顾';
      document.dispatchEvent(new Event('daynest:mood-review'));
    }
    if (!focus) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    (show ? reviewTitle : review).focus({ preventScroll: true });
  }

  let returnDate;
  function openEntry(date) {
    if (!narrow.matches || !panel.classList.contains('active') || sheet.open) return;
    returnDate = date;
    showReview(false);
    optional.open = false;
    sheet.showModal();
    sheet.scrollTop = 0;
    title.focus({ preventScroll: true });
  }
  function layout() {
    optional.hidden = !narrow.matches;
    monthSheet.classList.toggle('mobile-product-sheet', narrow.matches);
    if (narrow.matches) {
      footer.prepend(today);
      today.replaceChildren(icon('today'), document.createTextNode('回今天'));
      title.closest('.mood-entry-head').append(close);
      card.append(deleteButton);
      sheet.append(card);
      optional.append(...fields);
    } else {
      sheet.close();
      close.remove();
      cardAnchor.after(card);
      deleteAnchor.after(deleteButton);
      todayAnchor.after(today); today.textContent = '回到今天';
      for (const [index, field] of fields.entries()) anchors[index].after(field);
    }
    showReview(false);
    if (!narrow.matches) document.dispatchEvent(new Event('daynest:mood-review'));
  }
  add.addEventListener('click', recordToday);
  review.addEventListener('click', () => showReview(true, true));
  reviewBack.addEventListener('click', () => showReview(false, true));
  close.addEventListener('click', () => sheet.close());
  for (const dialog of [sheet, monthSheet]) {
    dialog.addEventListener('click', event => {
      if (event.target === dialog && narrow.matches) dialog.close();
    });
  }
  sheet.addEventListener('close', () => {
    if (!narrow.matches || !panel.classList.contains('active') || sheet.open) return;
    const selected = calendar.querySelector('[aria-pressed="true"]');
    (returnDate && selected?.dataset.moodDate === returnDate ? selected : add).focus({ preventScroll: true });
  });
  document.addEventListener('daynest:mood-date-selected', () => {
    openEntry(calendar.querySelector('[aria-pressed="true"]')?.dataset.moodDate);
  });
  document.addEventListener('daynest:mood-saved', () => {
    if (sheet.open) sheet.close();
  });
  function recordToday() {
    if (!narrow.matches) return;
    const selectedToday = '.mood-day.today[aria-pressed="true"]';
    if (!panel.querySelector(selectedToday)) today.click();
    if (panel.querySelector(selectedToday)) openEntry();
  }
  const arrows = [panel.querySelector('#mood-prev-month'), panel.querySelector('#mood-next-month')];
  let gesture, dragFrame, monthAnimation;
  let blockClickUntil = 0;
  let displayedMonth = calendar.dataset.month;
  function animateGrid(from, opacity = 1) {
    monthAnimation?.cancel();
    calendar.style.transform = '';
    if (!from) return;
    monthAnimation = calendar.animate(
      [{ transform: `translateX(${from}px)`, opacity }, { transform: 'none', opacity: 1 }],
      { duration: 160, easing: 'ease-out' },
    );
  }
  calendarViewport.addEventListener('pointerdown', event => {
    if (!event.isPrimary) { gesture && finishSwipe(); return; }
    if (!narrow.matches || event.pointerType !== 'touch') return;
    blockClickUntil = 0;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, offset: 0, horizontal: false };
  });
  calendarViewport.addEventListener('pointermove', event => {
    if (gesture?.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.horizontal) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 9) return;
      if (Math.abs(dx) < 1.35 * Math.abs(dy)) { gesture = null; return; }
      gesture.horizontal = true;
      calendarViewport.setPointerCapture(event.pointerId);
      monthAnimation?.cancel();
    }
    gesture.offset = Math.max(-52, Math.min(52, dx * .36));
    if (!dragFrame) dragFrame = requestAnimationFrame(() => {
      dragFrame = undefined;
      calendar.style.transform = `translateX(${gesture.offset}px)`;
    });
  });
  function finishSwipe(event) {
    const start = gesture;
    gesture = null;
    cancelAnimationFrame(dragFrame);
    dragFrame = undefined;
    if (!start?.horizontal) return;
    blockClickUntil = performance.now() + 350;
    const dx = event ? event.clientX - start.x : 0;
    if (Math.abs(dx) >= 46) {
      const before = calendar.dataset.month;
      arrows[dx < 0 ? 1 : 0].click();
      if (calendar.dataset.month !== before) return;
    }
    animateGrid(start.offset);
  }
  calendarViewport.addEventListener('pointerup', event => {
    if (gesture?.id === event.pointerId) finishSwipe(event);
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    calendarViewport.addEventListener(type, event => {
      if (type === 'lostpointercapture' && event.target !== calendarViewport) return;
      if (gesture?.id === event.pointerId) finishSwipe();
    });
  }
  calendarViewport.addEventListener('click', event => {
    if (!event.detail || performance.now() > blockClickUntil) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);
  function summarizeMonth() {
    const days = calendar.querySelectorAll('.mood-day.has-entry');
    const last = days[days.length - 1];
    const load = calendar.dataset.load;
    const count = days.length ? `已记录 ${days.length} 天`
      : load === 'error' ? '暂时无法读取本月记录'
      : load === 'loading' ? '正在读取本月记录…' : '这个月还没有心情记录';
    const latest = load === 'error' ? '可点选日期后重试。'
      : last ? `最近一次 · ${Number(last.dataset.moodDate.slice(-2))}日 · ${last.getAttribute('aria-label').split('，')[1]}`
      : load === 'loading' ? '' : '点一个日期，记下那天的心情。';
    if (monthCount.textContent !== count) monthCount.textContent = count;
    if (monthLatest.textContent !== latest) monthLatest.textContent = latest;
  }
  new MutationObserver(() => {
    summarizeMonth();
    const next = calendar.dataset.month;
    if (next === displayedMonth) return;
    const previous = displayedMonth;
    displayedMonth = next;
    finishSwipe();
    if (!previous || !narrow.matches || !panel.classList.contains('active') || panel.dataset.mobileMoodPane !== 'calendar') return;
    animateGrid(next > previous ? 24 : -24, .86);
  }).observe(calendar, { childList: true, attributes: true, attributeFilter: ['data-month', 'data-load'] });
  summarizeMonth();
  narrow.addEventListener('change', layout); layout();
  return {
    reset() {
      if (sheet.open) sheet.close();
      if (monthSheet.open) monthSheet.close();
      showReview(false);
    },
    calendar() {
      if (!narrow.matches) return;
      showReview(false);
      window.scrollTo({ top: 0, behavior: 'instant' });
      month.focus({ preventScroll: true });
    },
    today: recordToday,
    back() {
      if (!narrow.matches || panel.dataset.mobileMoodPane === 'calendar') return false;
      showReview(false, true); return true;
    },
  };
}

function installMobileVocabulary(narrow) {
  const panel = document.getElementById('panel-vocabulary');
  const installed = panel?.querySelector('.vocab-books-card');
  const catalog = document.getElementById('vocab-catalog-drawer');
  const library = panel?.querySelector('.vocab-library-card');
  if (!installed || !catalog || !library) return null;
  function sheet(id, title) {
    const dialog = document.createElement('dialog');
    dialog.id = id;
    dialog.className = 'mobile-product-sheet mobile-vocab-sheet';
    dialog.setAttribute('aria-labelledby', id + '-title');
    const header = document.createElement('header');
    const heading = document.createElement('h2');
    heading.id = id + '-title'; heading.textContent = title;
    const close = document.createElement('button');
    close.type = 'button'; close.textContent = '×'; close.setAttribute('aria-label', '关闭' + title);
    close.addEventListener('click', () => dialog.close());
    const body = document.createElement('div'); body.className = 'mobile-vocab-sheet-body';
    header.append(heading, close); dialog.append(header, body); panel.append(dialog);
    return { dialog, body };
  }
  const books = sheet('mobile-vocab-books', '词书');
  const browse = sheet('mobile-vocab-library', '本书单词');
  const positions = [[installed, books.body], [catalog, books.body], [library, browse.body]].map(([node, body]) => {
    const anchor = document.createComment('vocabulary layout');
    node.before(anchor);
    return { node, body, anchor };
  });
  function close() {
    for (const { dialog } of [books, browse]) if (dialog.open) dialog.close();
  }
  function layout() {
    if (narrow.matches) {
      for (const { node, body } of positions) body.append(node);
    } else {
      close();
      for (const { node, anchor } of positions) anchor.after(node);
    }
  }
  function open(dialog) {
    if (!narrow.matches) return false;
    if (!dialog.open) { dialog.showModal(); dialog.scrollTop = 0; }
    return true;
  }
  const libraryButton = document.getElementById('vocab-open-library');
  libraryButton.addEventListener('click', () => open(browse.dialog));
  narrow.addEventListener('change', layout);
  layout();
  return {
    openBooks() { return open(books.dialog); },
    bookReady() {
      if (!books.dialog.open) return;
      books.dialog.close();
      const heading = document.getElementById('vocab-study-book');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    },
    close,
  };
}
