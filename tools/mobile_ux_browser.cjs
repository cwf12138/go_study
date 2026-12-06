// Real packaged UI + isolated Go service; native bridge is mocked, not a device test.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), net = require('node:net'), crypto = require('node:crypto');
const assert = require('node:assert/strict'), { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..'), web = path.join(root, 'mobile/www'), out = path.join(root, '.local/checks/mobile-ux');
fs.mkdirSync(out, { recursive: true });
const report = { fixtures_only: true, native_bridge: 'mocked', passed: false, checks: [], errors: [] };
const pass = name => { report.checks.push({ name, passed: true }); console.log('PASS ' + name); };
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
let api, server, browser, page;
async function contained(locator, label) {
  const box = await locator.boundingBox(), viewport = page.viewportSize();
  assert(box && box.x >= -1 && box.x + box.width <= viewport.width + 1 && box.y >= -1 && box.y + box.height <= viewport.height + 1, label + ': ' + JSON.stringify(box));
}
async function go(view) {
  await page.evaluate(view => document.querySelector('.nav-link[data-view="' + view + '"]').click(), view);
  await page.waitForFunction(view => document.body.dataset.mobileView === view, view);
}
async function setCalendarView(view) {
  await page.click('#calendar-filter-open');
  await page.click(`#calendar-view-options [data-calendar-view=${view}]`);
  await page.locator('#calendar-tools-dialog').waitFor({state:'hidden'});
}
(async () => {
  const reservation = net.createServer(), port = await listen(reservation); await new Promise(resolve => reservation.close(resolve));
  const origin = 'http://127.0.0.1:' + port, chosen = 'https://mobile-fixture.daynest.test';
  const data = fs.mkdtempSync(path.join(root, '.local/mobile-ux-fixture-'));
  api = spawn(process.env.DAYNEST_TEST_API || path.join(root, '.local/offline-api.exe'), [], { cwd: root, windowsHide: true, env: { ...process.env, HTTP_ADDR: '127.0.0.1:' + port, JWT_SECRET: crypto.randomBytes(32).toString('hex'), DATA_FILE: path.join(data, 'fixture.json'), SNAPSHOT_INTERVAL: '2s' }, stdio: 'ignore' });
  let ready = false;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(origin + '/healthz')).ok) { ready = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 100)); }
  assert(ready, 'isolated API starts');
  const fixturePassword = crypto.randomBytes(24).toString('hex');
  const account = (await (await fetch(origin + '/api/v1/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Mobile UX', email: 'mobile-ux@example.test', password: fixturePassword }) })).json()).data;
  const bridge = fs.readFileSync(path.join(root, 'mobile/src/core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'mobile/src/mobile-client.js'), 'utf8').replace('export function boot', 'function boot') + '\n' + fs.readFileSync(path.join(root, 'mobile/src/mobile-ux.js'), 'utf8').replace('export function installMobileUX', 'function installMobileUX') + '\n' +
    fs.readFileSync(path.join(root, 'mobile/src/mobile-today.js'), 'utf8').replaceAll('export function ', 'function ') + '\n' +
    fs.readFileSync(path.join(root, 'mobile/src/mobile-reminders.js'), 'utf8').replaceAll('export function ', 'function ') + '\n' +
    fs.readFileSync(path.join(root, 'mobile/src/mobile-browsers.js'), 'utf8').replace('export function ', 'function ') + `
    window.__nativeEvents={}; window.__nativeSaved=[]; window.__nativeCopied=[]; let exportName='',parts=[];
    boot({Http:{request:options=>window.__nativeHTTP(options)},Files:{configure:async()=>{},setSession:async()=>{},cancel:async()=>{},writeClipboard:async value=>window.__nativeCopied.push(value.text),beginExport:async value=>{exportName=value.filename;parts=[];return{id:'ux-export'};},appendExport:async value=>parts.push(value.data),finishExport:async()=>window.__nativeSaved.push({name:exportName,data:parts.join('')})},App:{addListener:async(name,handler)=>{window.__nativeEvents[name]=handler;},minimizeApp:async()=>{}}}); installMobileUX(); installMobileToday();
    window.__browserOpens = [];
    window.__checkinMaps = [];
    window.DaynestCheckinMap = {
      pick: async () => ({lng:114.38,lat:30.57}),
      openPlace: async (point,name) => window.__checkinMaps.push({point,name}),
      openLink: async url => window.__checkinMaps.push({url}),
    };
    window.__spokenWords = [];
    window.DaynestSpeech = {speak: async options => window.__spokenWords.push(options), stop: async () => {}};
    installMobileBrowsers({openArticle:async options => window.__browserOpens.push(options)});
    let reminders = {enabled:false,permitted:true,exact:true,count:0,quietEnabled:false,quietStart:1320,quietEnd:480};
    installMobileReminders({addListener(){}},{
      async status() { return {...reminders}; }, async takeOpenDate() { return {}; }, addListener(){}, async clear(){},
      async setQuietHours(hours) {
        window.__quietSettings = hours;
        reminders = {...reminders,quietEnabled:hours.enabled,quietStart:hours.start,quietEnd:hours.end};
        return {...reminders};
      }
    });`;
  server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/mobile-bridge.js') { response.writeHead(200, { 'Content-Type': 'text/javascript' }); response.end(bridge); return; }
    const file = path.resolve(web, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(web + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'Content-Type': ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' })[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  const webPort = await listen(server);
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE });
  page = await browser.newPage({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, timezoneId: 'Asia/Shanghai' });
  page.on('pageerror', error => report.errors.push(error.message)); page.on('dialog', dialog => dialog.dismiss());
  const translationRequests = [], destinationRequests = [];
  let destinationStatus = 200;
  let milestoneFixture;
  let delayedTranslation, serviceAvailable = true, canVerifyAccount = true;
  await page.exposeFunction('__nativeHTTP', async options => {
    const url = new URL(options.url); assert.equal(url.origin, chosen);
    if (!serviceAvailable) throw Error('测试服务暂不可达');
    if (milestoneFixture && url.pathname === `/api/v1/habits/${milestoneFixture.id}/checkins/${milestoneFixture.today}`) {
      const {checked}=JSON.parse(options.data);
      const dates=milestoneFixture.checkins.filter(day=>day!==milestoneFixture.today);
      if(checked)dates.push(milestoneFixture.today);
      Object.assign(milestoneFixture,{checkins:dates,current_streak:dates.length,longest_streak:dates.length,total:dates.length});
      return {status:200,data:JSON.stringify({data:milestoneFixture}),url:options.url};
    }
    if (url.pathname === '/api/v1/me' && !canVerifyAccount) return { status: 503, data: '{}', url: options.url };
    if (url.pathname === '/api/v1/literature/classics/discover') {
      const second = url.searchParams.get('offset') === '12';
      const item = {id: second ? 'online-second' : 'online-first', title: second ? '第二批在线篇目' : '第一批在线篇目', author: '李白', dynasty: '唐', genre: '诗', text: ['白发三千丈'], collection: '唐诗三百首', source_url: 'https://github.com/chinese-poetry/chinese-poetry'};
      const data = {items: [item], total: 13, next_offset: second ? 0 : 12};
      return {status: 200, data: JSON.stringify({data}), url: options.url};
    }
    if (url.pathname === '/api/v1/literature/classic-studies/online-second') {
      return {status: 200, data: JSON.stringify({data: {work_id: 'online-second', status: 'reading'}}), url: options.url};
    }
    if (url.pathname === '/api/v1/destinations/recommend') {
      assert.equal(options.method, 'POST');
      assert.equal(options.readTimeout, 65000);
      assert.equal(options.headers.authorization, 'Bearer ' + account.token);
      destinationRequests.push(JSON.parse(options.data));
      const data = { searched_at: new Date().toISOString(), places: [{
        name: '城北公园', area: '城市北部', reason: '适合半天散步', note: '核对开放时间',
        sources: [{ title: '公园官方介绍', url: 'https://city.example/park', publisher: '市政网站' }],
      }] };
      const payload = destinationStatus === 200 ? { data } : { error: { message: '实时搜索暂不可用' } };
      return { status: destinationStatus, data: JSON.stringify(payload), url: options.url };
    }
    if (url.pathname === '/api/v1/reading/translate') {
      assert.equal(options.method, 'POST');
      assert.equal(options.readTimeout, 65000);
      assert.equal(options.headers.authorization, 'Bearer ' + account.token);
      const input = JSON.parse(options.data);
      assert.deepEqual(Object.keys(input), ['text']);
      translationRequests.push(input.text);
      await delayedTranslation;
      return {status: 200, data: JSON.stringify({data:{translation:'保留段落的测试译文。'}}), url: options.url};
    }
    const response = await fetch(origin + url.pathname + url.search, { method: options.method, headers: options.headers, body: options.data });
    if (milestoneFixture && url.pathname === '/api/v1/habits' && options.method === 'GET' && response.ok) {
      const {data}=await response.json();
      return {status:200,data:JSON.stringify({data:[...data,milestoneFixture]}),url:options.url};
    }
    return { status: response.status, data: response.status === 204 ? '' : await response.text(), headers: Object.fromEntries(response.headers.entries()), url: options.url };
  });
  await page.addInitScript(({ server, token }) => {
    if (sessionStorage.getItem('fixture-seeded')) return;
    localStorage.setItem('daynest.mobile.connection.v1', JSON.stringify({ server, httpAcknowledged: false }));
    localStorage.setItem('studyflow.token', token);
    sessionStorage.setItem('fixture-seeded', '1');
  }, { server: chosen, token: account.token });
  await page.goto('http://127.0.0.1:' + webPort); await page.waitForFunction(() => !!window.DaynestAccount?.current?.() && !document.getElementById('mobile-tabs').hidden);
  const views = await page.locator('.nav-link[data-view]').evaluateAll(nodes => [...new Set(nodes.map(node => node.dataset.view))]);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const view of views) {
      await go(view); await page.waitForTimeout(150);
      const contentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert(contentWidth <= width + 1, `${view} page is ${contentWidth}px wide in a ${width}px viewport`);
      await contained(page.locator('#mobile-tabs'), 'bottom tabs');
      assert.equal(await page.locator('#content-search-trigger').isVisible(), view === 'dashboard');
      assert.equal(await page.locator('#mobile-menu').isVisible(), false, 'portrait navigation stays in the bottom tabs');
      assert.equal(await page.locator('.workspace > .topbar').isVisible(), !['calendar', 'moods'].includes(view));
      if (view === 'calendar') {
        for (const selector of ['#calendar-date-open', '#calendar-today', '#calendar-filter-open', '#calendar-create']) {
          const control = page.locator('#panel-calendar ' + selector);
          await contained(control, selector);
          assert((await control.boundingBox()).height >= 44, selector + ' should have a 44px touch target');
        }
      }
      const action = await page.locator('#mobile-page-action').boundingBox();
      const leadingControl = await page.locator(view === 'dashboard' ? '#content-search-trigger' : '#page-title').boundingBox();
      if (view === "moods") assert(await page.locator("#mood-month-open").isVisible());
      if (['calendar', 'moods', 'literature', 'destinations'].includes(view)) assert.equal(action, null);
      else assert(action && leadingControl && leadingControl.x + leadingControl.width <= action.x + 1, `${view} primary action should be reachable beside its leading control`);
      pass('layout_' + view + '_' + width);
    }
  }
  await page.setViewportSize({ width: 369, height: 815 });
  const insets = await page.addStyleTag({ content: '.mobile-product { padding-top: 38px !important; --dn-app-height: calc(100dvh - 38px); }' });
  for (const view of ['moods']) {
    await go(view);
    assert(await page.evaluate(() => document.scrollingElement.scrollHeight - innerHeight <= 1), view + ' fits inside the phone safe area');
  }
  await insets.evaluate(node => node.remove());
  pass('mood_fits_phone_safe_area');
  await page.setViewportSize({ width: 360, height: 800 });
  await go('dashboard');
  assert.equal(await page.locator('#panel-habits,#parcel-dialog,#parcel-open').count(), 0);
  await page.click('#id-open');
  await page.locator('#id-dialog[open]').waitFor();
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#id-dialog[open]').waitFor({ state: 'detached' });
  await page.evaluate(() => window.scrollTo(0, 0));
  pass('today_removes_habits_and_parcels_and_keeps_important_dates');
  await page.setViewportSize({width:320,height:700});
  await page.locator('#gr-trigger').click();
  await page.locator('#gr-dialog[open]').waitFor();
  await contained(page.locator('#gr-dialog'), 'light reminder sheet');
  await page.locator('#gr-settings > summary').click();
  await page.locator('#gr-window-enabled').check();
  await page.locator('#gr-window-start').fill('22:00');
  await page.locator('#gr-window-end').fill('07:00');
  await page.locator('[data-gr-preset="water:30"]').click();
  await page.locator('#gr-save').click();
  await page.waitForFunction(()=>document.getElementById('gr-schedule-summary').textContent==='22:00–07:00');
  assert.equal(await page.locator('#gr-water-interval').textContent(),'每 30 分钟');
  assert(await page.locator('#gr-dialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth+1));
  await page.locator('#gr-close').click();
  await page.locator('#gr-dialog[open]').waitFor({state:'detached'});
  await page.setViewportSize({width:360,height:800});
  pass('gentle_reminders_fit_narrow_phone_and_save_cross_midnight_window');
  assert.equal(await page.locator('.today-grid > article').first().getAttribute('class'), 'surface today-agenda');
  const agenda = await page.locator('.today-agenda').boundingBox();
  const tabbar = await page.locator('#mobile-tabs').boundingBox();
  assert(agenda && tabbar && agenda.y + 60 < tabbar.y, 'today agenda starts above the navigation');
  await page.screenshot({ path: path.join(out, 'today-redesign.png'), animations: 'disabled' });
  await page.getByRole('tab', {name:'记录', exact:true}).click();
  assert(await page.locator('[data-home-target=ledger]').isVisible());
  assert.equal(await page.locator('.today-agenda').isVisible(), false);
  await page.getByRole('tab', {name:'记录', exact:true}).press('ArrowRight');
  assert(await page.locator('[data-home-target=english]').isVisible());
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  assert(await page.locator('.today-agenda').isVisible());
  await page.getByRole('tab', {name:'学习', exact:true}).click();
  await page.locator('[data-home-target=english]').click();
  await page.waitForFunction(() => document.body.dataset.mobileView === 'english');
  await go('dashboard');
  await page.getByRole('tab', {name:'今日', exact:true}).click();
  pass('home_sections_support_touch_keyboard_navigation_and_android_back');
  await page.click('#mobile-profile-open');
  assert.equal(await page.locator('[data-profile-name]').textContent(), 'Mobile UX');
  await page.screenshot({ path: path.join(out, 'profile-redesign.png'), animations: 'disabled' });
  await page.click('[data-profile-action=data]');
  await page.locator('#dc-panel:not([hidden])').waitFor();
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  await page.locator('#dg-dialog[open]').waitFor({state:'detached'});
  pass('profile_opens_scoped_data_center_and_back_returns_to_home');
  await page.click('#mobile-tabs [data-mobile-view=moods]');
  await page.waitForFunction(() => document.body.dataset.mobileView === 'moods' && !document.querySelector('#mood-form button[type=submit]').disabled);
  assert.equal(await page.locator('#mobile-tabs [aria-current=page]').getAttribute('aria-label'), '心情日历');
  assert.equal(await page.locator('#mobile-tabs [data-mobile-view=memos]').count(), 0);
  assert(await page.locator('.mood-calendar-card').isVisible());
  assert.equal(await page.locator('.mood-entry-card').isVisible(), false);
  await page.locator('#toast-dismiss').evaluate(button => button.click());
  const moodGrid = await page.locator('#mood-calendar').boundingBox();
  const moodTabs = await page.locator('#mobile-tabs').boundingBox();
  const moodDock = await page.locator('.mobile-mood-footer').boundingBox();
  const moodAdd = await page.locator('#mobile-mood-add').boundingBox();
  assert(moodGrid && moodTabs && moodGrid.y + moodGrid.height < moodTabs.y, 'mood calendar fits above the bottom tabs');
  assert(moodDock && moodAdd && moodAdd.height >= 44 && Math.abs(moodAdd.x + moodAdd.width / 2 - 180) < 2, 'record button is centered and has a full touch target');
  assert(moodDock.y + moodDock.height <= moodTabs.y + 1, 'mood controls fit above the bottom tabs ' + JSON.stringify({ moodGrid, moodDock, moodTabs }));
  const moodScene = await page.locator('.mobile-mood-scene').boundingBox();
  assert(moodScene && moodScene.y >= moodDock.y + moodDock.height - 1, 'mood actions follow the grid before the artwork');
  await page.screenshot({path:path.join(out,'mood-content-first.png')});
  const currentMoodDate = await page.locator('#mood-calendar [aria-current=date]').getAttribute('data-mood-date');
  const [moodYear, moodMonth] = currentMoodDate.split('-').map(Number);
  const previousMonth = new Date(Date.UTC(moodYear,moodMonth-2,1)).toISOString().slice(0,7);
  const showcase = ['good','neutral','great','low','good','awful','neutral','great','good','low'];
  for (const [index,mood] of showcase.entries()) {
    const date = previousMonth + '-' + String(3 + index * 2).padStart(2,'0');
    const response = await fetch(origin+'/api/v1/moods/'+date, {
      method:'PUT',headers:{Authorization:'Bearer '+account.token,'Content-Type':'application/json'},
      body:JSON.stringify({mood,stress:3,energy:3,note:index===3?'散步后轻松了些':'',activities:[],tags:[]}),
    });
    assert(response.ok,'fixture mood created');
  }
  await page.click('#mood-month-open');
  const monthSheet = page.locator('#mood-month-dialog[open]');
  await monthSheet.waitFor();
  await monthSheet.evaluate(dialog => Promise.all(dialog.getAnimations().map(animation => animation.finished)));
  const monthBox = await monthSheet.boundingBox();
  assert(monthBox && Math.abs(monthBox.y + monthBox.height - 800) < 2, 'month picker opens at the bottom ' + JSON.stringify(monthBox));
  await page.fill('#mood-month-input', previousMonth);
  await page.click('#mood-month-form button[type=submit]');
  await page.waitForFunction(n=>document.querySelectorAll('#mood-calendar .has-entry').length===n,showcase.length);
  await page.locator('#mood-calendar .mood-avatar').evaluateAll(images => Promise.all(images.map(img => img.decode())));
  for (const width of [320,360,390]) {
    await page.setViewportSize({width,height:800});
    const sizes = await page.locator('#mood-calendar').evaluate(calendar=>{
      const recorded = calendar.querySelector('.mood-day.has-entry');
      const rowTop = recorded.getBoundingClientRect().top;
      const unrecorded = [...calendar.querySelectorAll('button.mood-day:not(.has-entry)')]
        .find(day=>Math.abs(day.getBoundingClientRect().top-rowTop)<1);
      const image = recorded.querySelector('.mood-avatar').getBoundingClientRect();
      const circle = unrecorded.querySelector('.mood-date').getBoundingClientRect();
      return {width:image.width,height:image.height,circleWidth:circle.width,circleHeight:circle.height,
        topOffset:image.top-circle.top};
    });
    assert(sizes.width>=36 && Math.abs(sizes.topOffset)<1, JSON.stringify({viewport:width,...sizes}));
    assert.equal(sizes.width,sizes.circleWidth);
    assert.equal(sizes.height,sizes.circleHeight);
  }
  await page.setViewportSize({width:360,height:800});
  assert.equal(await page.locator('#mood-calendar img[src$="-wisp-v4.png"]').count(),showcase.length);
  pass('all_mood_stickers_and_date_circles_have_equal_size_and_alignment');
  assert(await page.locator('.mobile-mood-scene').isVisible());
  assert(await page.evaluate(async()=>{
    const img=new Image();
    img.src='/static/mood-art/late-autumn-lake.webp';
    await img.decode();
    return img.naturalWidth===1152;
  }));
  await page.screenshot({ path:path.join(out,'mood-calendar.png'),animations:'disabled' });
  await page.evaluate(()=>document.getElementById('theme-toggle').click());
  await page.screenshot({ path:path.join(out,'mood-calendar-dark.png'),animations:'disabled' });
  await page.evaluate(()=>document.getElementById('theme-toggle').click());
  await page.evaluate(()=>{
    const calendar=document.getElementById('mood-calendar');
    const start=new Touch({identifier:1,target:calendar,clientX:264,clientY:308});
    const end=new Touch({identifier:1,target:calendar,clientX:82,clientY:316});
    calendar.dispatchEvent(new TouchEvent('touchstart',{touches:[start],bubbles:true}));
    calendar.dispatchEvent(new TouchEvent('touchend',{changedTouches:[end],bubbles:true,cancelable:true}));
  });
  await page.waitForFunction(date=>document.querySelector('#mood-calendar [aria-current=date]')?.dataset.moodDate===date,currentMoodDate);
  assert(await page.locator('.mood-calendar-card').isVisible());
  pass('mood_month_picker_swipe_and_original_art');

  await page.click('#mood-calendar button[aria-current=date]');
  const moodEntry = page.locator('#mobile-mood-entry');
  await moodEntry.waitFor();
  await moodEntry.evaluate(dialog => Promise.all(dialog.getAnimations().map(animation => animation.finished)));
  assert(await page.locator('.mood-calendar-card').isVisible(), 'calendar stays in view behind the sheet');
  const entryBox = await moodEntry.boundingBox();
  assert(entryBox && Math.abs(entryBox.y + entryBox.height - 800) < 2, 'date editor opens at the bottom');
  await page.keyboard.press('Escape');
  await moodEntry.waitFor({state:'hidden'});
  await page.waitForFunction(() => document.activeElement.matches('#mood-calendar button[aria-current=date]'));
  await page.click('#mobile-mood-add');
  await moodEntry.waitFor();
  assert.equal(await page.locator('#mood-stress').isVisible(), false);
  await page.locator('.mobile-mood-optional summary').click();
  assert(await page.locator('#mood-stress').isVisible());
  await page.locator('.mobile-mood-optional summary').click();
  await page.click('[data-mood-choice=good]');
  await page.fill('#mood-note', '心情日历手机测试');
  await page.screenshot({ path: path.join(out, 'mood-entry.png') });
  await page.click('#mood-form button[type=submit]');
  await moodEntry.waitFor({state:'hidden'});
  const moodDate = await page.locator('#mood-calendar button[aria-current=date]').getAttribute('data-mood-date');
  await page.waitForFunction(() => document.querySelector('#mood-calendar .today').classList.contains('has-entry'));
  const moodResponse = await fetch(origin + '/api/v1/moods?month=' + moodDate.slice(0, 7), { headers: { Authorization: 'Bearer ' + account.token } });
  const moods = (await moodResponse.json()).data;
  assert(moods.some(entry => entry.date === moodDate && entry.mood === 'good' && entry.note === '心情日历手机测试'));
  assert(await page.locator('.mood-calendar-card').isVisible());
  await page.click('#mobile-mood-review');
  assert(await page.locator('.mood-insights-card').isVisible());
  assert((await page.locator('.mobile-mood-review-head h2').textContent()).startsWith(await page.locator('#mood-month-title').textContent()));
  await page.click('#mobile-mood-review-back');
  await page.click('#mobile-mood-add');
  assert.equal(await page.inputValue('#mood-note'), '心情日历手机测试');
  await page.fill('#mood-note', '留在编辑器中的草稿');
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await moodEntry.waitFor({state:'hidden'});
  await page.locator('#mood-calendar button:not(.today)').first().click();
  assert(!(await moodEntry.isVisible()), 'declining a date change keeps the draft in its original day');
  await page.click('#mobile-mood-add');
  assert.equal(await page.inputValue('#mood-note'), '留在编辑器中的草稿');
  await page.click('#mood-form button[type=submit]');
  await moodEntry.waitFor({state:'hidden'});
  await page.waitForFunction(() => document.querySelector('#mood-draft-status').textContent.includes('已提交'));
  await go('dashboard');
  await page.click('.today-shortcuts [data-goto=moods]');
  await moodEntry.waitFor();
  await page.click('#mobile-mood-entry-close');
  await moodEntry.waitFor({state:'hidden'});
  pass('mood_editor_sheet_restores_focus_retains_drafts_and_closes_after_save');

  await page.click('[data-mobile-view=all]'); await page.waitForFunction(() => document.getElementById('mobile-functions').open);
  assert.equal(await page.locator('[data-mobile-target]').count(), views.length);
  assert(await page.locator('.mobile-functions-recent').isVisible());
  assert(await page.locator('[data-mobile-recent]').count() <= 4);
  await page.screenshot({ path: path.join(out, 'mobile-channels.png'), animations: 'disabled' });
  await page.click('[data-mobile-category="学习"]');
  assert.equal(await page.locator('[data-mobile-target=ledger]').count(), 0);
  assert(await page.locator('[data-mobile-target=vocabulary]').isVisible());
  assert(!(await page.locator('.mobile-functions-recent').isVisible()));
  await page.fill('#mobile-functions-query', '账本');
  assert.equal(await page.locator('[data-mobile-target=ledger]').count(), 1, 'search crosses category boundaries');
  assert(!(await page.locator('.mobile-categories').isVisible()));
  await page.click('#mobile-functions-clear');
  assert(await page.locator('[data-mobile-category="学习"][aria-pressed=true]').isVisible());
  assert.equal(await page.locator('[data-mobile-target=ledger]').count(), 0, 'clearing search restores the category');
  await page.fill('#mobile-functions-query','不存在的功能');
  await page.getByRole('button', { name: '清除筛选' }).click();
  assert.equal(await page.locator('[data-mobile-target]').count(), views.length);
  await page.fill('#mobile-functions-query', '账本'); assert.equal(await page.locator('[data-mobile-target]').count(), 1);
  await page.press('#mobile-functions-query', 'Enter'); await page.waitForFunction(() => document.body.dataset.mobileView === 'ledger');
  assert.equal(await page.locator('dialog[open]').count(), 0); pass('all_functions_search_and_actual_page_navigation');
  await page.locator('#mobile-channel-back').click();
  assert.equal(await page.inputValue('#mobile-functions-query'), '账本');
  assert(await page.locator('[data-mobile-target=ledger]').isVisible());
  await page.click('#mobile-functions-clear');
  assert.equal(await page.locator('[data-mobile-recent]').first().getAttribute('data-mobile-recent'), 'ledger');
  await page.click('[data-mobile-recent=ledger]');
  await page.waitForFunction(() => !document.getElementById('mobile-functions').open);
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#mobile-functions[open]').waitFor();
  await page.click('#mobile-functions-close');
  assert(!(await page.locator('#mobile-channel-back').isVisible()));
  pass('channels_recent_order_cross_category_search_and_contextual_back');
  await page.click('#mobile-tabs [data-mobile-view=all]'); await page.fill('#mobile-functions-query', '不存在的功能');
  assert.equal(await page.locator('[data-mobile-target]').count(), 0);
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  assert.equal(await page.locator('dialog[open]').count(), 0); pass('all_functions_empty_state_and_android_back');
  await page.click('#mobile-tabs [data-mobile-view=all]');
  assert.equal(await page.locator('[data-mobile-target=memos],[data-mobile-target=inventory]').count(), 0);
  await page.locator('#mobile-functions-close').click();
  for (const view of ['memos','inventory','lab','knowledge']) {
    await page.evaluate(view => { location.hash = '#'+view; }, view);
    await page.waitForFunction(() => location.hash === '#dashboard' && document.body.dataset.mobileView === 'dashboard');
  }
  await page.click('#mobile-page-action');
  assert.equal(await page.locator('#mobile-capture [data-capture=memos]').count(), 0);
  assert(await page.locator('#mobile-capture [data-capture=calendar]').isVisible());
  await page.locator('#mobile-capture header button').click();
  pass('retired_memos_and_inventory_are_absent_and_old_links_return_home');
  const retired = ['todo', 'toolkit', 'focus'];
  assert.deepEqual(await page.locator('#mobile-tabs button').evaluateAll(nodes => nodes.map(node => node.dataset.mobileView)), ['dashboard', 'calendar', 'moods', 'all']);
  for (const view of retired) {
    assert.equal(await page.locator(`#panel-${view}, [data-view=${view}], [data-goto=${view}]`).count(), 0);
    await page.evaluate(view => { location.hash = '#' + view; }, view);
    await page.waitForFunction(() => location.hash === '#dashboard');
  }
  assert.equal(await page.locator('#today-todos,#metric-focus,#toolkit-running,#sound-mini').count(), 0);
  await page.click('#mobile-page-action');
  assert.deepEqual(await page.locator('#mobile-capture [data-capture]').evaluateAll(nodes => nodes.map(node => node.dataset.capture)), ['calendar', 'moods']);
  await page.click('#mobile-capture header button');
  await page.click('#content-search-trigger');
  assert.equal(await page.locator('[data-search-source=todos]').count(), 0);
  await page.click('#content-search-close');
  await page.click('#mobile-tabs [data-mobile-view=all]');
  for (const name of ['待办', '随身工具', '专注']) {
    await page.fill('#mobile-functions-query', name);
    assert.equal(await page.locator('[data-mobile-target]').count(), 0);
  }
  await page.click('#mobile-functions-close');
  pass('retired_mobile_features_are_absent_from_navigation_capture_search_and_old_links');

  for (const view of ['ledger','subscriptions']) {
    await go(view); await page.click('#mobile-page-action'); const dialog = page.locator('dialog[open]').last(); await dialog.waitFor();
    await contained(dialog, view + ' dialog');
    await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
    await page.waitForFunction(() => document.querySelectorAll('dialog[open]').length === 0);
    pass('dialog_' + view + '_fits_and_back_closes');
  }
  await go('calendar');
  await page.click('#calendar-filter-open');
  assert(await page.locator('#calendar-tools-dialog #daily-trigger').isVisible());
  assert.equal(await page.locator('.topbar #daily-trigger').count(),0);
  await page.click('#daily-trigger'); await page.locator('#daily-dialog[open]').waitFor();
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  assert(await page.locator('#calendar-tools-dialog[open]').isVisible());
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  pass('daily_card_is_accessible_from_calendar_tools');
  await page.evaluate(() => window.scrollTo(0, 0));
  await setCalendarView('month');
  const monthGrid = await page.locator('.calendar-month-grid').boundingBox();
  const tabs = await page.locator('#mobile-tabs').boundingBox();
  assert(monthGrid.height <= 360 && monthGrid.y + monthGrid.height <= tabs.y, 'complete month should fit above the mobile tabs');
  assert.equal(await page.locator('.calendar-main-card > .calendar-toolbar').count(), 1);
  assert(await page.locator('#calendar-view-options [data-calendar-view=agenda]').isHidden());
  const weekday = await page.locator('#calendar-weekdays span').first().boundingBox();
  const cell = await page.locator('.calendar-month-grid button').first().boundingBox();
  assert(Math.abs(weekday.x - cell.x) < 1 && Math.abs(weekday.width - cell.width) < 1, 'weekday headings align with the date columns');
  await page.screenshot({path:path.join(out,'calendar-integrated-month.png')}); pass('calendar_complete_month_fits_first_screen');
  await page.evaluate(() => document.getElementById('theme-toggle').click());
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.screenshot({path:path.join(out,'calendar-integrated-dark.png')});
  await page.evaluate(() => document.getElementById('theme-toggle').click());
  const previousTitle = await page.textContent('#calendar-title');
  await page.locator('#calendar-canvas').dispatchEvent('pointerdown', {clientX:250,clientY:300,pointerId:1,isPrimary:true,button:0});
  await page.locator('#calendar-canvas').dispatchEvent('pointerup', {clientX:100,clientY:305,pointerId:1,isPrimary:true,button:0});
  await page.waitForFunction(title=>document.getElementById('calendar-title').textContent!==title,previousTitle);
  await page.waitForTimeout(450); pass('calendar_horizontal_swipe_changes_month');
  await page.setViewportSize({ width: 320, height: 680 });
  for (const [view, label] of [['week', '下一周'], ['day', '下一天']]) {
    await setCalendarView(view);
    assert.equal(await page.locator(`[data-calendar-view=${view}]`).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#calendar-next').getAttribute('aria-label'), label);
    await contained(page.locator('#calendar-title'), view + ' title on narrow screen');
  }
  const dayTitle = await page.textContent('#calendar-title');
  await page.click('#calendar-date-open');
  await page.click('#calendar-next');
  assert.notEqual(await page.textContent('#calendar-title'), dayTitle);
  await page.click('#calendar-date-open');
  await page.click('#calendar-prev');
  assert.equal(await page.textContent('#calendar-title'), dayTitle);
  await page.click('#calendar-today');
  const today = await page.evaluate(() => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date()));
  await page.click('#calendar-date-open');
  assert.equal(await page.inputValue('#calendar-jump'), today);
  await page.click('#calendar-date-close');
  pass('calendar_narrow_header_switches_views_and_returns_to_today');
  await page.setViewportSize({ width: 360, height: 800 });
  await setCalendarView('month');
  await page.click('#calendar-date-open');
  assert(await page.locator('#calendar-date-dialog[open]').isVisible());
  assert(await page.locator('#calendar-tools-dialog').isHidden());
  await contained(page.locator('#calendar-date-dialog'), 'date jump sheet');
  await page.fill('#calendar-jump','2026-11-13');
  await page.screenshot({path:path.join(out,'calendar-integrated-date.png')});
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  await page.waitForFunction(() => document.activeElement.id === 'calendar-date-open');
  await page.click('#calendar-date-open');
  assert.equal(await page.inputValue('#calendar-jump'), today, 'canceling a date jump keeps the previous date');
  await page.fill('#calendar-jump','2026-11-13');
  await page.click('#calendar-date-form button[type=submit]');
  await page.waitForFunction(()=>document.querySelector('[data-calendar-date="2026-11-13"][aria-pressed=true]'));
  assert.match(await page.locator('#calendar-agenda-title').textContent(), /11月13日.*星期五/);
  await page.click('[data-calendar-date="2026-11-14"]');
  assert.match(await page.locator('#calendar-agenda-title').textContent(), /11月14日.*星期六/);
  await page.click('[data-calendar-date="2026-11-13"]');
  await page.click('#calendar-create');
  await page.locator('#calendar-event-dialog[open]').waitFor();
  assert((await page.inputValue('#calendar-event-start')).startsWith('2026-11-13'));
  await page.click('#calendar-dialog-close');
  pass('calendar_title_opens_direct_date_jump');
  await page.click('#calendar-filter-open');
  await page.screenshot({path:path.join(out,'calendar-view-options.png')});
  await page.getByRole('button', { name: '手机日程提醒', exact: true }).click();
  const quietDialog = page.locator('#mobile-calendar-reminders[open]');
  await quietDialog.getByLabel('启用免打扰').check();
  assert.equal(await quietDialog.getByLabel('开始', { exact: true }).inputValue(), '22:00');
  await quietDialog.getByLabel('开始', { exact: true }).fill('23:15');
  await quietDialog.getByLabel('结束', { exact: true }).fill('07:30');
  await quietDialog.getByRole('button', { name: '保存免打扰设置' }).click();
  await quietDialog.getByText('免打扰设置已保存到此设备。').waitFor();
  assert.deepEqual(await page.evaluate(() => window.__quietSettings), { enabled: true, start: 1395, end: 450 });
  await page.screenshot({ path: path.join(out, 'calendar-quiet-hours.png') });
  await quietDialog.getByRole('button', { name: '关闭手机日程提醒' }).click();
  await page.getByRole('button', { name: '手机日程提醒', exact: true }).click();
  assert.equal(await quietDialog.getByLabel('结束', { exact: true }).inputValue(), '07:30');
  await quietDialog.getByRole('button', { name: '关闭手机日程提醒' }).click();
  await page.click('#calendar-tools-done');
  pass('calendar_quiet_hours_accepts_cross_midnight_and_restores_saved_settings');
  await setCalendarView('day');
  await page.waitForFunction(()=>!!document.querySelector('.calendar-time-column'));
  await page.locator('.calendar-time-column').evaluate(node => {
    const { left, top } = node.getBoundingClientRect();
    node.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: left + 5, clientY: top + 5 }));
  });
  await page.locator('#calendar-event-dialog[open]').waitFor();
  assert((await page.inputValue('#calendar-event-start')).endsWith('T00:00'));
  assert((await page.inputValue('#calendar-event-end')).endsWith('T00:30'));
  await page.fill('#calendar-event-title','Calendar timeline fixture');
  await page.click('#calendar-event-save');
  await page.waitForFunction(()=>document.getElementById('calendar-event-save').textContent==='保存修改');
  await page.click('#calendar-dialog-close'); pass('calendar_time_slot_creates_event_with_selected_time');
  await setCalendarView('agenda');
  await page.getByRole('button',{name:/Calendar timeline fixture/}).first().waitFor();
  await page.screenshot({path:path.join(out,'calendar-agenda.png')}); pass('calendar_agenda_lists_saved_events');
  assert.equal(await page.locator('#calendar-search-open').count(), 0);
  await page.click('#calendar-filter-open');
  await page.selectOption('#calendar-source', 'event');
  await page.fill('#calendar-search', 'fixture');
  await page.locator('#calendar-search-status').getByText('当前范围内有 1 项符合条件').waitFor();
  await page.click('#calendar-clear-search');
  assert.equal(await page.inputValue('#calendar-source'), 'event');
  await page.fill('#calendar-search', '没有这个安排');
  await page.locator('#calendar-search-status').getByText('当前范围内有 0 项符合条件').waitFor();
  await page.click('#calendar-tools-done');
  await go('dashboard');
  await page.click('#content-search-trigger');
  await page.fill('#content-search-input', 'Calendar timeline fixture');
  await page.locator('#content-search-results').getByRole('button', { name: /Calendar timeline fixture/ }).tap();
  await page.getByRole('button',{name:/Calendar timeline fixture/}).first().waitFor();
  assert.equal(await page.locator('#calendar-filter-open').getAttribute('data-filtered'), 'false');
  pass('calendar_search_and_source_share_one_entry_and_record_search_reveals_result');
  await setCalendarView('day');
  const timeline = await page.locator('.calendar-time-scroll').boundingBox();
  assert(timeline.width <= 360);
  assert.equal(await page.locator('.calendar-time-grid').evaluate(node=>node.scrollWidth <= innerWidth),true);
  await setCalendarView('month');
  assert.equal(await page.locator('#panel-transfers,#panel-bookmarks,#panel-explore,[data-view=explore]').count(),0);
  await page.click('#mobile-tabs [data-mobile-view=all]'); await page.click('[data-mobile-target=vocabulary]'); assert(await page.locator('[data-workspace-views] button[data-view=vocabulary]').isVisible());
  await page.locator('[data-workspace-views] button[data-view=vocabulary]').click(); await page.waitForFunction(()=>document.body.dataset.mobileView==='vocabulary'); pass('learning_workspace_subpages');
  await page.click('#mobile-page-action');
  await page.locator('#mobile-vocab-books[open]').waitFor();
  assert(await page.locator('#vocab-catalog-drawer[open]').isVisible());
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#mobile-vocab-books[open]').waitFor({state:'detached'});
  async function vocabFixture(route, body) {
    const response = await fetch(origin + route, { method: 'POST', headers: { Authorization: 'Bearer ' + account.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert(response.ok, 'vocabulary fixture created');
    return (await response.json()).data;
  }
  const practiceBook = await vocabFixture('/api/v1/word-books', {name:'手机练习词书',language:'en',daily_new_limit:20});
  for (const [term, definition] of [['stride','步幅'],['harbor','港口'],['gentle','温和']]) {
    await vocabFixture('/api/v1/word-books/' + practiceBook.id + '/words', {term,definition,example:'This is a sample sentence for '+term+'.'});
  }
  await go('dashboard');
  await go('vocabulary');
  await page.click('#mobile-page-action');
  await page.locator('#mobile-vocab-books').getByRole('button',{name:/手机练习词书/}).click();
  await page.locator('#mobile-vocab-books[open]').waitFor({state:'detached'});
  assert.equal(await page.locator('#vocab-study-book').textContent(), '手机练习词书');
  await contained(page.locator('#vocab-reveal'), 'first vocabulary action');
  await page.locator('#toast-dismiss').evaluate(button => button.click());
  await page.screenshot({path:path.join(out,'vocab-lesson.png'), animations:'disabled'});
  const firstWord = await page.locator('#vocab-term').textContent();
  await page.click('#vocab-speak');
  await page.click('#vocab-speak-uk');
  assert.deepEqual(await page.evaluate(() => window.__spokenWords), [
    {text: firstWord, locale: 'en-US'}, {text: firstWord, locale: 'en-GB'},
  ]);
  await page.click('[data-vocab-mode="choice"]');
  const choices = page.locator('[data-vocab-choice]');
  assert.equal(await choices.count(), 3);
  assert(await page.locator('#vocab-answer').isHidden());
  const correctMeaning = {stride: '步幅', harbor: '港口', gentle: '温和'}[firstWord];
  await choices.filter({hasNotText: correctMeaning}).first().click();
  assert(await page.locator('#vocab-answer').isVisible());
  assert(await choices.filter({hasText: correctMeaning}).evaluate(button => button.classList.contains('is-correct')));
  assert.equal(await page.locator('.vocab-choice.is-incorrect').count(), 1);
  await page.screenshot({path:path.join(out,'vocab-choice.png'), animations:'disabled'});
  await page.click('[data-vocab-mode="flashcard"]');
  await page.click('#vocab-reveal');
  await contained(page.locator('#vocab-rating-actions'), 'vocabulary ratings');
  await page.click('[data-vocab-rating="3"]');
  await page.waitForFunction(word => document.getElementById('vocab-term').textContent !== word, firstWord);
  await page.click('[data-vocab-mode="spelling"]');
  assert(!(await page.locator('#vocab-spelling-input').evaluate(node => node === document.activeElement)), 'changing mode leaves the keyboard closed');
  await page.fill('#vocab-spelling-input', await page.locator('#vocab-term').textContent());
  await page.click('#vocab-spelling-mode button[type=submit]');
  await page.locator('#vocab-spelling-result').getByText(/拼写正确/).waitFor();
  await page.click('#vocab-open-library');
  const lookupSheet = page.locator('#mobile-vocab-library[open]');
  await lookupSheet.evaluate(dialog => Promise.all(dialog.getAnimations().map(animation => animation.finished)));
  await contained(lookupSheet, 'vocabulary lookup sheet');
  await page.fill('#vocab-search', '港口');
  await page.waitForFunction(() => document.querySelectorAll('.vocab-word-row').length === 1 && document.getElementById('vocab-word-list').textContent.includes('harbor'));
  await lookupSheet.locator('.vocab-lookup-details summary').click();
  assert.match(await lookupSheet.locator('.vocab-lookup-details .vocab-example').textContent(), /harbor/);
  await lookupSheet.getByRole('button',{name:'harbor 英音'}).click();
  assert.deepEqual((await page.evaluate(() => window.__spokenWords)).at(-1), {text:'harbor',locale:'en-GB'});
  await page.click('#vocab-search-clear');
  await page.waitForFunction(() => document.querySelectorAll('.vocab-word-row').length === 3);
  await page.screenshot({path:path.join(out,'vocab-lookup.png')});
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#mobile-vocab-library[open]').waitFor({state:'detached'});
  assert(await page.locator('#vocab-spelling-result').isVisible(), 'looking up a word keeps the current exercise');
  pass('vocabulary_book_sheet_flashcard_spelling_and_lookup_preserve_progress');
  await go('english');
  await page.click('#mobile-page-action');
  await page.locator('#english-library').waitFor();
  assert(await page.locator('#english-browse').isHidden());
  await page.waitForFunction(() => document.getElementById('mobile-page-action').textContent === '回文章');
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  assert.equal(await page.locator('#english-library').isVisible(), false);
  assert.equal(await page.locator('body').getAttribute('data-mobile-view'), 'english');
  pass('english_library_has_contextual_back');
  await page.click('[data-english-mode=practice]');
  await page.waitForFunction(() => document.getElementById('english-practice-status').textContent.includes('篇原创短文'));
  await page.click('.english-filters summary');
  await page.selectOption('#english-level', 'B1');
  assert.equal(await page.locator('.english-filters').getAttribute('data-filtered'), 'true');
  assert(await page.locator('#english-featured').isHidden());
  await page.fill('#english-search', 'no-such-mobile-fixture-article');
  await page.locator('#english-article-grid [data-english-open]').first().waitFor({state:'hidden'});
  await page.click('#english-search-clear');
  assert.equal(await page.locator('#english-level').inputValue(), 'B1');
  const filteredArticle = page.locator('#english-article-grid [data-english-open]').first();
  await filteredArticle.waitFor();
  await page.click('.english-filters summary');
  await contained(filteredArticle, 'filtered English article');
  await page.screenshot({path:path.join(out,'english-browse-redesign.png')});
  await filteredArticle.click();
  await page.locator('#english-reader-dialog[open]').waitFor();
  assert((await page.locator('#english-reader-summary').textContent()).trim().length > 80);
  await page.fill('#english-reading-notes', 'private fixture note');
  await page.click('[data-reading-translation=english] button');
  await page.waitForFunction(() => document.querySelector('#english-translation [data-translation-result]').textContent === '保留段落的测试译文。');
  assert(!translationRequests[0].includes('private fixture note'));
  await page.click('[data-reading-translation=english] button');
  await page.click('[data-reading-translation=english] button');
  assert.equal(translationRequests.length, 1);
  await page.evaluate(() => {
    document.getElementById('english-original-actions').hidden = false;
    document.getElementById('english-original-link').href = 'https://example.com/reading';
  });
  await page.click('#english-original-link');
  await page.waitForFunction(() => window.__browserOpens.length === 1);
  await page.click('#english-browser-choice');
  await page.waitForFunction(() => window.__browserOpens.length === 2);
  assert.deepEqual(await page.evaluate(() => window.__browserOpens), [
    {url:'https://example.com/reading', choose:false}, {url:'https://example.com/reading', choose:true},
  ]);
  await page.fill('#english-reading-notes', '');
  await page.click('#english-reader-close');
  pass('english_practice_filters_and_opens_on_mobile');
  pass('english_translation_sends_only_excerpt_and_opens_native_browser');

  await go('literature');
  await page.locator('#literature-books-view').waitFor();
  assert(await page.locator('#ebook-search').isHidden());
  await page.click('#ebook-shelf [data-literature-show=discover]');
  assert.equal(await page.locator('[data-literature-mode=discover]').getAttribute('aria-pressed'), 'true');
  const bookSearch = await page.locator('#ebook-search').boundingBox();
  const bookSubmit = await page.locator('#ebook-search-form button[type=submit]').boundingBox();
  assert(bookSearch && bookSubmit && Math.abs(bookSearch.y - bookSubmit.y) <= 1, 'book search has an inline submit button');
  await page.fill('#ebook-search', '爱丽丝梦游仙境');
  await page.click('#ebook-search-form button[type=submit]');
  await page.locator('#ebook-catalog [data-ebook-add=pg-11]').waitFor();
  await contained(page.locator('#ebook-catalog .ebook-card'), 'ebook search result');
  await page.screenshot({path:path.join(out,'literature-discover-redesign.png')});
  assert.match(await page.locator('#ebook-catalog .ebook-card').textContent(), /内置全文/);
  await page.click('#ebook-catalog [data-ebook-add=pg-11]');
  await page.waitForFunction(() => document.getElementById('ebook-content-origin').textContent === '服务器内置全文');
  assert((await page.locator('#ebook-page-content').textContent()).trim().length > 80);
  await contained(page.locator('#ebook-page-next'), 'reader next page');
  await page.screenshot({path:path.join(out,'literature-book-reader.png'), animations:'disabled'});
  await page.click('[data-reader-panel="contents"]');
  assert(await page.locator('#ebook-reader-nav').isVisible());
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  assert(await page.locator('#ebook-reader-dialog[open]').isVisible());
  assert(await page.locator('#ebook-reader-nav').isHidden());
  await page.click('[data-reader-panel="search"]');
  await page.fill('#reader-text-query', 'Alice');
  await page.click('#reader-search-form button[type="submit"]');
  const searchMatch=page.locator('#reader-search-results button').first();
  assert.match(await searchMatch.locator('mark').textContent(), /Alice/i);
  await searchMatch.click();
  assert.match(await page.locator('#ebook-page-content mark').textContent(), /Alice/i);
  assert(await page.locator('#ebook-page-content mark').evaluate(mark=>document.activeElement===mark));
  assert(await page.locator('#ebook-reader-search').isHidden());
  pass('reader_compact_panels_keep_book_open');
  let releaseTranslation;
  delayedTranslation = new Promise(resolve => { releaseTranslation = resolve; });
  await page.click('[data-reading-translation=ebook] button');
  await page.locator('#ebook-translation [role=status]').getByText('正在生成中文译文…').waitFor();
  await page.click('#ebook-page-next');
  await page.waitForFunction(() => document.getElementById('ebook-reader-page').textContent.startsWith('2 /'));
  releaseTranslation();
  delayedTranslation = undefined;
  assert(await page.locator('#ebook-translation').isHidden());
  await page.click('[data-reading-translation=ebook] button');
  await page.waitForFunction(() => document.querySelector('#ebook-translation [data-translation-result]').textContent === '保留段落的测试译文。');
  assert.equal(translationRequests.at(-1), await page.locator('#ebook-page-content').textContent());
  await page.click('#ebook-reader-close');
  await page.locator('#ebook-reader-dialog[open]').waitFor({state:'detached'});
  await page.click('[data-literature-mode=books]');
  await page.locator('#reading-resume [data-ebook-open]').waitFor();
  await contained(page.locator('#reading-resume'), 'reading resume');
  await page.screenshot({path:path.join(out,'literature-shelf-redesign.png')});
  await page.click('#reading-resume [data-ebook-open]');
  await page.waitForFunction(() => document.getElementById('ebook-reader-page').textContent.startsWith('2 /'));
  await page.click('#ebook-reader-close');
  await page.locator('#ebook-reader-dialog[open]').waitFor({state:'detached'});
  await page.click('[data-literature-mode=classics]');
  await page.locator('#literature-classics-view').waitFor();
  assert(await page.locator('#reading-resume').isHidden());
  await page.selectOption('#classics-dynasty', '唐');
  await page.locator('#classics-grid [data-classic-open]').first().waitFor();
  assert(await page.locator('#classics-featured').isHidden());
  await page.click('#classics-random');
  const recommended = page.locator('#classics-featured [data-classic-open]');
  const recommendedId = await recommended.getAttribute('data-classic-open');
  assert.equal(await page.locator(`#literature-classics-view [data-classic-open="${recommendedId}"]`).count(), 1);
  await page.screenshot({path:path.join(out,'literature-classics-redesign.png')});
  await recommended.click();
  await page.locator('#classic-reader-dialog[open]').waitFor();
  const classicDraft='这是收藏过程中仍要保留的古诗文笔记。';
  await page.fill('#classic-notes',classicDraft);
  await page.click('#classic-favorite');
  await page.locator('#classic-favorite').getByText(/已收藏/).waitFor();
  assert.equal(await page.locator('#classic-notes').inputValue(),classicDraft);
  await page.click('#classic-reader-close');
  await page.locator('#classic-reader-dialog[open]').waitFor({state:'detached'});
  await page.locator(`#classics-grid [data-classic-open="${recommendedId}"]`).click();
  assert.equal(await page.locator('#classic-notes').inputValue(),classicDraft);
  await page.locator('#classic-note-status').getByText('已恢复本机草稿').waitFor();
  await page.click('#classic-save-notes');
  await page.locator('#classic-note-status').getByText('笔记已同步').waitFor();
  await page.click('#classic-reader-close');
  await page.locator('#classic-reader-dialog[open]').waitFor({state:'detached'});
  await page.locator('#classics-online-grid [data-classic-open="online-first"]').waitFor();
  await page.click('#classics-online-more');
  await page.click('#classics-online-grid [data-classic-open="online-second"]');
  assert(await page.locator('#classic-reader-source').isVisible());
  assert(await page.locator('#classic-toggle-translation').isHidden());
  await page.click('#classic-reader-close');
  await page.locator('#classic-reader-dialog[open]').waitFor({state:'detached'});
  pass('classics_online_pages_show_primary_source');
  await page.click('[data-literature-mode=discover]');
  assert.equal(await page.locator('#ebook-search').inputValue(), '爱丽丝梦游仙境');
  await page.click('#ebook-reset-search');
  assert.equal(await page.locator('#ebook-search').inputValue(), '');
  pass('literature_bundled_book_can_resume_on_mobile');
  pass('literature_tabs_keep_catalog_query_until_reset');
  pass('literature_classics_filter_recommendation_and_reader');
  pass('ebook_translation_tracks_current_page');

  assert.equal(await page.locator('#panel-meals,[data-view=meals],#food-form').count(), 0);
  await page.evaluate(() => { location.hash = '#meals'; });
  await page.waitForFunction(() => location.hash === '#destinations' && document.body.dataset.mobileView === 'destinations');
  await page.fill('#destinations-form [name=area]', '城市周边');
  await page.fill('#destinations-form [name=date]', '2026-12-05');
  await page.selectOption('#destinations-form [name=duration]', '半天');
  await page.fill('#destinations-form [name=preference]', '散步');
  await page.click('#destinations-submit');
  await page.getByRole('heading', { name: '城北公园' }).waitFor();
  assert.deepEqual(destinationRequests, [{ area: '城市周边', date: '2026-12-05', duration: '半天', preference: '散步' }]);
  await page.locator('#destinations-results summary').click();
  await page.getByRole('link', { name: '公园官方介绍' }).click();
  assert.deepEqual((await page.evaluate(() => window.__browserOpens)).at(-1), { url: 'https://city.example/park', choose: false });
  destinationStatus = 503;
  await page.click('#destinations-submit');
  await page.locator('#destinations-status').filter({ hasText: '实时搜索暂不可用' }).waitFor();
  assert.equal(await page.locator('.destinations-card').count(), 0);
  pass('destinations_replaces_meals_and_shows_grounded_results_and_errors');

  const fitnessDay='2026-01-03';
  const storedFitness=await fetch(origin+`/api/v1/fitness/fitness-checkin-${fitnessDay}`,{
    method:'PUT',headers:{Authorization:'Bearer '+account.token,'Content-Type':'application/json'},
    body:JSON.stringify({kind:'checkin',date:fitnessDay,revision:0}),
  });
  assert.equal(storedFitness.status,200);
  await page.evaluate(()=>{location.hash='fitness';});
  await page.waitForFunction(()=>location.hash==='#dashboard'&&document.body.dataset.mobileView==='dashboard');
  assert.equal(await page.locator('#panel-fitness,#fit-running,[data-view=fitness]').count(),0);
  await page.click('[data-mobile-view=all]');
  await page.fill('#mobile-functions-query','运动日常');
  assert.equal(await page.locator('[data-mobile-target]').count(),0);
  await page.click('#mobile-functions-close');
  await go('calendar');
  await page.evaluate(date=>window.dispatchEvent(new CustomEvent('daynest:calendar-date',{detail:{date,reveal:true}})),fitnessDay);
  await page.locator('#calendar-day-agenda').getByText('手动打卡 · 未填写运动时长').waitFor();
  assert.equal(await page.locator('[data-calendar-fitness]').count(),0);
  pass('retired_fitness_routes_to_today_and_keeps_calendar_history');
  await go('daily-checkins');
  await page.locator('#dci-today-count').getByText('0 / 0').waitFor();
  await page.click('#mobile-page-action');
  await contained(page.locator('#dci-editor'),'daily check-in editor');
  await page.fill('#dci-name','读书 10 分钟');
  await page.fill('#dci-description','读任意一本书');
  await page.click('#dci-save');
  const habit=page.locator('.dc-task').filter({hasText:'读书 10 分钟'});
  await habit.getByRole('button',{name:'今日打卡：读书 10 分钟'}).click();
  await page.locator('#dci-today-count').getByText('1 / 1').waitFor();
  await habit.getByRole('button',{name:'读书 10 分钟',exact:true}).click();
  await page.locator('#dci-month-summary').getByText('本月已打卡 1 / 1 天',{exact:false}).waitFor();
  await page.locator('#dci-calendar button.is-today').click();
  await page.click('#dci-day-check');
  await page.locator('#dci-month-summary').getByText('本月已打卡 0 / 1 天',{exact:false}).waitFor();
  await page.click('[data-dc-view=today]');
  await habit.getByRole('button',{name:'编辑：读书 10 分钟'}).click();
  await page.fill('#dci-name','晚间阅读');
  await page.click('#dci-save');
  const updatedHabit=page.locator('.dc-task').filter({hasText:'晚间阅读'});
  await updatedHabit.getByRole('button',{name:'编辑：晚间阅读'}).click();
  await page.evaluate(()=>{const confirm=window.confirm;window.confirm=()=>{window.confirm=confirm;return true;}});
  await page.click('#dci-archive-action');
  await page.click('#dci-archive-title');
  await updatedHabit.getByRole('button',{name:'恢复',exact:true}).click();
  await page.locator('#dci-tasks').getByText('晚间阅读').waitFor();
  const currentDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date());
  const yesterday=new Date(currentDay+'T00:00:00Z');yesterday.setUTCDate(yesterday.getUTCDate()-1);
  const start=new Date(yesterday);start.setUTCDate(start.getUTCDate()-1);
  milestoneFixture={id:'browser-streak-fixture',title:'写日记',description:'写三句话',start_date:start.toISOString().slice(0,10),today:currentDay,
    checkins:[start.toISOString().slice(0,10),yesterday.toISOString().slice(0,10)],current_streak:2,longest_streak:2,total:2,archived:false};
  await go('dashboard');await go('daily-checkins');
  await page.getByRole('button',{name:'今日打卡：写日记'}).click();
  await page.locator('#dci-celebration').getByText('写日记 · 连续 3 天').waitFor();
  await page.screenshot({path:path.join(out,'daily-checkins-today.png')});
  await page.getByRole('button',{name:'写日记',exact:true}).click();
  await page.locator('#dci-milestones [data-tier="3"].is-earned').waitFor();
  await page.screenshot({path:path.join(out,'daily-checkins-month.png')});
  await page.click('[data-dc-view=today]');
  await page.getByRole('button',{name:'撤销今日打卡：写日记'}).click();
  await page.getByRole('button',{name:'今日打卡：写日记'}).click();
  await page.getByRole('button',{name:'撤销今日打卡：写日记'}).waitFor();
  assert(await page.locator('#dci-celebration').isHidden(),'undo and re-check cannot repeat a celebration');
  pass('daily_checkin_crud_month_history_and_streak_milestone');
  for (const [oldRoute, destination] of [['goals','vocabulary'],['tasks','dashboard'],['planner','calendar']]) {
    await page.evaluate(route => { location.hash=route; }, oldRoute);
    await page.waitForFunction(view => document.body.dataset.mobileView===view, destination);
    assert.equal(new URL(page.url()).hash, '#'+destination);
  }
  assert.equal(await page.locator('#panel-goals,#panel-tasks,#panel-planner').count(),0);
  pass('retired_learning_links_redirect');
  await page.evaluate(() => { location.hash = 'explore'; });
  await page.waitForFunction(() => location.hash === '#timeline' && document.body.dataset.mobileView === 'timeline');
  await page.click('[data-mobile-view=all]');
  assert.equal(await page.locator('#mobile-functions [data-mobile-target=explore]').count(),0);
  await page.click('#mobile-functions-close');
  pass('retired_keepsakes_link_redirects_to_life_timeline');
  assert(!(await page.locator('#trail-history').evaluate(node=>node.open)));
  await page.click('#mobile-page-action');
  assert(await page.locator('#trail-history').evaluate(node=>node.open));
  await page.click('#trail-history > summary');
  await page.click('#trail-open-checkins');
  await contained(page.locator('#trail-checkins-dialog'),'check-in places');
  await page.click('#trail-add-checkin');
  await contained(page.locator('#trail-checkin-dialog'),'check-in form');
  await page.fill('#trail-checkin-name','东湖绿道');
  await page.fill('#trail-checkin-city','武汉');
  await page.fill('#trail-checkin-date','2026-01-02');
  await page.fill('#trail-checkin-notes','沿湖骑车');
  await page.click('#trail-checkin-search');
  const searchURL=new URL((await page.evaluate(()=>window.__checkinMaps.at(-1))).url);
  assert.equal(searchURL.origin+searchURL.pathname,'https://uri.amap.com/search');
  assert.equal(searchURL.searchParams.get('keyword'),'东湖绿道');
  await page.click('#trail-checkin-pick');
  assert.equal(await page.locator('#trail-checkin-coordinates').inputValue(),'114.380000,30.570000');
  await page.click('#trail-checkin-save');
  const place=page.locator('.trail-place-card').filter({hasText:'东湖绿道'});
  await place.getByText('沿湖骑车').waitFor();
  await place.getByRole('link',{name:/在高德查看/}).click();
  assert.deepEqual(await page.evaluate(()=>window.__checkinMaps.at(-1)),{name:'东湖绿道',point:{lng:114.38,lat:30.57,coordinate:'gcj02'}});
  await place.getByRole('button',{name:'再记一次'}).click();
  assert.equal(await page.locator('#trail-checkin-name').inputValue(),'东湖绿道');
  assert.equal(await page.locator('#trail-checkin-city').inputValue(),'武汉');
  assert.match(await page.locator('#trail-checkin-coordinates').inputValue(),/114.38/);
  assert.equal(await page.locator('#trail-checkin-notes').inputValue(),'');
  await page.fill('#trail-checkin-date','2026-01-02');
  await page.click('#trail-checkin-save');
  await page.getByText('这个地点当天已有到访。',{exact:false}).waitFor();
  await page.fill('#trail-checkin-date','2026-02-03');
  await page.fill('#trail-checkin-notes','沿湖看日落');
  await page.click('#trail-checkin-save');
  await place.getByText('沿湖看日落').waitFor();
  assert.equal(await page.locator('.trail-place-card').count(),1);
  assert.equal(await page.locator('#trail-place-total').textContent(),'1');
  assert.equal(await page.locator('#trail-visit-total').textContent(),'2');
  await page.fill('#trail-place-search','没有匹配');
  assert.equal(await page.locator('.trail-place-card').count(),0);
  await page.fill('#trail-place-search','武汉');
  await place.locator('summary').click();
  const visit=place.locator('li').filter({hasText:'2026-02-03'});
  await visit.getByRole('button',{name:'编辑'}).click();
  await page.fill('#trail-checkin-notes','沿湖散步');
  await page.fill('#trail-checkin-coordinates','https://uri.amap.com/marker?position=114.4%2C30.6&coordinate=wgs84');
  await page.click('#trail-checkin-save');
  await visit.getByText('沿湖散步').waitFor();
  assert.match(await place.getByRole('link').getAttribute('href'),/coordinate=wgs84/);
  await page.evaluate(()=>{const confirm=window.confirm;window.confirm=()=>{window.confirm=confirm;return true;}});
  await visit.getByRole('button',{name:'删除'}).click();
  await visit.waitFor({state:'detached'});
  assert.equal(await page.locator('#trail-visit-total').textContent(),'1');
  await page.screenshot({path:path.join(out,'timeline-checkin-places.png')});
  await page.click('#trail-checkins-close');
  await page.click('#trail-history > summary');
  await page.fill('#trail-month','2026-01');
  await page.selectOption('#trail-kind','checkin');
  await page.click('#trail-filter button[type="submit"]');
  await page.getByRole('button',{name:'查看到访'}).click();
  await place.getByText('沿湖骑车').waitFor();
  await page.click('#trail-checkins-close');
  pass('timeline_checkin_groups_revisits_across_months_and_amap_marker');
  await page.evaluate(() => { location.hash = 'care'; });
  await page.waitForFunction(() => location.hash === '#dashboard' && document.body.dataset.mobileView === 'dashboard');
  assert.equal(await page.locator('#panel-care,[data-view=care],#calendar-source option[value=care]').count(),0);
  await page.click('[data-mobile-view=all]');
  assert.equal(await page.locator('#mobile-functions [data-mobile-target=care]').count(),0);
  await page.click('#mobile-functions-close');
  pass('retired_care_entry_and_calendar_source_removed');

  await page.click('[data-mobile-view=all]'); await page.click('[data-mobile-action=settings]');
  await page.locator('#dg-dialog[open]').waitFor();
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#dg-dialog[open]').waitFor({ state: 'detached' });
  pass('settings_accessible_from_function_header');
  await go('dashboard'); await page.click('#mobile-profile-open'); await page.click('[data-profile-action=theme]');
  await page.click('[data-profile-close]');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.click('[data-mobile-view=all]'); await contained(page.locator('#mobile-functions'), 'dark function list');
  await page.screenshot({ path: path.join(out, 'functions-dark.png') }); pass('dark_mode_function_list');
  assert.equal(await page.locator('#mobile-functions [data-mobile-action=save],#mobile-functions [data-mobile-action=refresh],#mobile-functions [data-mobile-action=connection]').count(), 0);
  await page.click('[data-mobile-action=settings]');
  await page.click('#dg-connection'); await page.waitForFunction(() => document.getElementById('mobile-connection').open);
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true })); pass('connection_settings_remain_reachable');
  await page.setViewportSize({ width: 800, height: 390 }); await go('dashboard');
  assert(await page.locator('#mobile-menu').isVisible()); await page.click('#mobile-menu'); await contained(page.locator('#mobile-functions'), 'landscape function list');
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true })); pass('landscape_keeps_function_navigation_reachable');
  await page.setViewportSize({ width: 360, height: 800 }); await page.click('#mobile-profile-open'); await page.click('[data-profile-action=logout]');
  await page.waitForFunction(() => document.getElementById('mobile-tabs').hidden && !document.getElementById('mobile-functions').open);
  pass('logout_hides_authenticated_navigation_and_function_list');
  await page.locator('#login-form').waitFor();
  assert.equal(await page.locator('#mobile-auth-settings').isVisible(), false);
  assert.equal(await page.locator('#mobile-auth-offline').isVisible(), false);
  serviceAvailable = false;
  await page.evaluate(() => window.__nativeEvents.appStateChange({ isActive: true }));
  await page.locator('#mobile-auth-settings').waitFor();
  assert(await page.locator('#mobile-auth-offline').isVisible());
  serviceAvailable = true;
  await page.click('[data-mobile-retry]');
  await page.locator('#mobile-auth-settings').waitFor({state:'hidden'});
  pass('auth_connection_actions_only_appear_during_recovery');
  assert.equal(await page.locator('#mobile-auth-heading').textContent(), '欢迎回来');
  assert.equal(await page.locator('[data-auth-tab=login]').isVisible(), false);
  await page.screenshot({ path: path.join(out, 'auth-dark.png') });
  await page.click('[data-auth-tab=register]');
  await page.locator('#register-form').waitFor();
  for (const viewport of [{ width: 320, height: 680 }, { width: 800, height: 390 }]) {
    await page.setViewportSize(viewport);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.locator('#register-form button[type=submit]').scrollIntoViewIfNeeded();
    await contained(page.locator('#register-form button[type=submit]'), 'register submit');
  }
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#login-form').waitFor();
  pass('mobile_auth_dark_mode_and_small_screen_registration');

  await page.setViewportSize({ width: 360, height: 800 });
  await page.fill('#login-email', 'mobile-ux@example.test');
  await page.fill('#login-password', fixturePassword);
  await page.click('#login-form button[type=submit]');
  await page.locator('#app-view').waitFor();
  canVerifyAccount = false;
  await page.reload();
  await page.locator('#auth-connection-status').getByText(/登录状态已保留/).waitFor();
  assert(await page.locator('#login-form').isHidden());
  assert(await page.evaluate(() => !!localStorage.getItem('studyflow.token')));
  await page.locator('#auth-view[data-mobile-connection=ready]').waitFor();
  canVerifyAccount = true;
  await page.evaluate(() => window.__nativeEvents.appStateChange({ isActive: true }));
  await page.locator('#app-view').waitFor();
  pass('saved_login_survives_restart_and_temporary_account_api_failure');

  serviceAvailable = false;
  await page.reload();
  await page.locator('#mobile-auth-offline').waitFor();
  assert(await page.evaluate(() => !!localStorage.getItem('studyflow.token')));
  serviceAvailable = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.locator('#app-view').waitFor();
  pass('offline_start_restores_saved_login_when_network_returns');

  await page.evaluate(() => localStorage.setItem('studyflow.token', 'invalid-fixture-session'));
  await page.reload();
  await page.locator('#auth-session-expired').waitFor();
  await page.locator('#login-form input[type=email]').waitFor();
  assert(await page.evaluate(() => !localStorage.getItem('studyflow.token')));
  pass('rejected_saved_login_prompts_for_password_without_retry_loop');
  assert.deepEqual(report.errors, []); report.passed = true;
})().catch(async error => { console.error(error); report.error = error.message; process.exitCode = 1; try { await page?.screenshot({ path: path.join(out, 'failure.png') }); } catch {} }).finally(async () => {
  fs.writeFileSync(path.join(out, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close(); await new Promise(resolve => server ? server.close(resolve) : resolve()); api?.kill();
});
