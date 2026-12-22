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
  await page.evaluate(view => document.querySelector(view === 'all' ? '#mobile-functions-route' : '.nav-link[data-view="' + view + '"]').click(), view);
  await page.waitForFunction(view => document.body.dataset.mobileView === view, view);
}
async function setCalendarView(view) {
  await page.locator('#calendar-view-options').waitFor();
  await page.click(`#calendar-view-options [data-calendar-view=${view}]`);
  await page.locator('#calendar-tools-dialog').waitFor({state:'hidden'});
}
async function openRecordSearch() {
  await go('dashboard');
  await page.locator('#mobile-profile-open').click();
  await page.locator('[data-profile-action=search]').click();
  await page.locator('#content-search-dialog[open]').waitFor();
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
  const mallBridge = require('../mobile/node_modules/esbuild').buildSync({bundle:true,write:false,stdin:{
    resolveDir:path.join(root,'mobile/src'),contents:"import {installMobileMalls} from './mobile-malls.js'; installMobileMalls(window.DaynestCheckinMap); import {installMobileCommute} from './mobile-commute.js'; installMobileCommute();"
  }}).outputFiles[0].text;
  const bridge = fs.readFileSync(path.join(root, 'mobile/src/core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'mobile/src/mobile-client.js'), 'utf8').replace('export function boot', 'function boot') + '\n' + fs.readFileSync(path.join(root, 'mobile/src/mobile-ux.js'), 'utf8').replace('export function installMobileUX', 'function installMobileUX') + '\n' +
    fs.readFileSync(path.join(root, 'mobile/src/mobile-place-book.js'), 'utf8').replace('export function ', 'window.DaynestInstallPlaces = function ') + ';\n' +
    fs.readFileSync(path.join(root, 'mobile/src/mobile-today.js'), 'utf8').replaceAll('export function ', 'function ') + '\n' +
    fs.readFileSync(path.join(root, 'mobile/src/mobile-reminders.js'), 'utf8').replaceAll('export function ', 'function ') + '\n' +
    fs.readFileSync(path.join(root, 'mobile/src/mobile-browsers.js'), 'utf8').replace('export function ', 'function ') + `
    window.__nativeEvents={}; window.__nativeSaved=[]; window.__nativeCopied=[]; let exportName='',parts=[];
    boot({Http:{request:options=>window.__nativeHTTP(options)},Files:{configure:async()=>{},setSession:async()=>{},cancel:async()=>{},writeClipboard:async value=>window.__nativeCopied.push(value.text),beginExport:async value=>{exportName=value.filename;parts=[];return{id:'ux-export'};},appendExport:async value=>parts.push(value.data),finishExport:async()=>window.__nativeSaved.push({name:exportName,data:parts.join('')})},App:{addListener:async(name,handler)=>{window.__nativeEvents[name]=handler;},minimizeApp:async()=>{}}}); installMobileUX(); installMobileToday();
    if (${!!process.env.DAYNEST_GENTLE_CHECK}) {
      let info={permitted:true,exact:true,scheduled:false};
      window.DaynestGentleNative={
        addListener:async()=>{},takeOpen:async()=>({}),stop:async()=>({}),
        status:async()=>info,configure:async c=>(info={...info,scheduled:c.enabled,moveDue:c.enabled?Date.now()+3600000:0}),
        test:async()=>({...info,testDue:Date.now()+15000})
      };
    }
    window.__browserOpens = [];
    window.__checkinMaps = [];
    window.DaynestCheckinMap = {
      cancelLocate: async () => {},
      locate: async () => ({lat:30.58,lng:114.40,coordinate:'gcj02',name:'定位测试地点',city:'武汉',address:'测试地址'}),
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
    });\n${mallBridge}`;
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
  const onlineStars = new Set();
  let destinationStatus = 200;
  let milestoneFixture;
  let delayedTranslation, serviceAvailable = true, canVerifyAccount = true;
  let diagnosticsRequests = 0, dataOverviewRequests = 0, dashboardRequests = 0;
  let rejectNameUpdate = false;
  let heldMoodMonth, heldMoodEntries, heldMoodInsights;
  await page.exposeFunction('__nativeHTTP', async options => {
    const url = new URL(options.url); assert.equal(url.origin, chosen);
    if (url.pathname === '/api/v1/weather') return {status:200, url:options.url, data:JSON.stringify({data:{
      current:{temperature_2m:19,relative_humidity_2m:73,wind_speed_10m:15,weather_code:0,is_day:1,time:Math.floor(Date.now()/1000)},
      daily:{temperature_2m_min:[17],temperature_2m_max:[21]}
    }})};
    if (rejectNameUpdate && url.pathname === '/api/v1/me' && options.method === 'PATCH') {
      return {status:503, data:'{}', url:options.url};
    }
    if (url.pathname === '/api/v1/system/diagnostics') diagnosticsRequests++;
    if (url.pathname === '/api/v1/dashboard') dashboardRequests++;
    if (url.pathname === '/api/v1/data-center') dataOverviewRequests++;
    if (!serviceAvailable) throw Error('测试服务暂不可达');
    if (heldMoodMonth && url.searchParams.get('month') === heldMoodMonth) {
      if (url.pathname === '/api/v1/moods') await heldMoodEntries;
      if (url.pathname === '/api/v1/moods/insights') await heldMoodInsights;
    }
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
      const data = url.searchParams.get('favorites')==='1'
        ? {items:onlineStars.has(item.id)?[item]:[],total:onlineStars.size,next_offset:0}
        : {items: [item], total: 13, next_offset: second ? 0 : 12};
      return {status: 200, data: JSON.stringify({data}), url: options.url};
    }
    if (/^\/api\/v1\/literature\/classic-studies\/online-(first|second)$/.test(url.pathname)) {
      const id=url.pathname.split('/').at(-1), update=JSON.parse(options.data);
      if ('favorite' in update) update.favorite ? onlineStars.add(id) : onlineStars.delete(id);
      return {status: 200, data: JSON.stringify({data: {work_id:id,status:'learning',favorite:onlineStars.has(id)}}), url: options.url};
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
    localStorage.setItem('studyflow.weather.location', JSON.stringify({name:'光明区', latitude:22.76,longitude:113.91}));
    sessionStorage.setItem('fixture-seeded', '1');
  }, { server: chosen, token: account.token });
  await page.addInitScript(()=>document.addEventListener('daynest:mobile-ready',()=>{window.__mobileReady=true;}));
  await page.goto('http://127.0.0.1:' + webPort); await page.waitForFunction(() => window.__mobileReady && !!window.DaynestAccount?.current?.() && !document.getElementById('mobile-tabs').hidden);
  const views = await page.locator('.nav-link[data-view]').evaluateAll(nodes => [...new Set(nodes.map(node => node.dataset.view))]);
  if (process.env.DAYNEST_DAILY_CHECK) {
    page.setDefaultTimeout(6000);
    for (const width of [320,390]) {
      await page.setViewportSize({width,height:width===320?720:844});
      await go('daily-checkins');
      await page.locator('#dci-create:enabled').waitFor({state:'attached'});
      const title=width===320?'阅读 30 分钟':'晚间散步';
      await page.click('#mobile-page-action');
      await page.fill('#dci-name',title);
      await page.click('#dci-save');
      const result=width===320?'失败':'成功';
      await page.getByRole('button',{name:result+'：'+title}).click();
      await page.getByRole('button',{name:'撤销'+result+'：'+title}).waitFor();
      await page.reload();
      await page.waitForFunction(()=>window.__mobileReady && !!window.DaynestAccount?.current?.());
      await go('daily-checkins');
      await page.getByRole('button',{name:'撤销'+result+'：'+title}).waitFor();
      for(const view of ['today','month']){
        if(view==='month')await page.locator('#dci-tasks .dc-task-title').first().click();
        await page.waitForTimeout(300);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await page.screenshot({path:path.join(out,`habit-${width}-${view}.png`)});
        if(view==='month'){
          await page.click('#dci-calendar .is-today');
          await page.locator('#dci-day-dialog').evaluate(d=>Promise.allSettled(d.getAnimations().map(a=>a.finished)));
          await contained(page.locator('#dci-day-dialog'),'daily result sheet');
          await page.click('#dci-day-close');
          await page.focus('#dci-tab-month');
          await page.keyboard.press('ArrowLeft');
          await page.locator('#dci-today').waitFor();
        }
      }
      await page.locator('#dci-today').waitFor();
      await page.evaluate(()=>document.getElementById('theme-toggle').click());
    }
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
    const days=Array.from({length:84},(_,i)=>new Date(Date.parse(today+'T00:00:00Z')-i*86400000).toISOString().slice(0,10));
    milestoneFixture={id:'month-fixture',title:'晨间英语',description:'跟读 15 分钟',icon:'listen',start_date:days[83],today,
      checkins:days.filter((_,i)=>i%4&&i%7),failed_dates:days.filter((_,i)=>i%4===0&&i%7),current_streak:3,longest_streak:3,total:54,archived:false};
    await go('dashboard');await go('daily-checkins');
    await page.locator('#dci-tasks article').nth(2).waitFor();
    assert.equal(await page.locator('#dci-week,#dci-trends,#dci-mode').count(),0);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#dci-tasks img,#dci-icons,.dc-art,[data-move]').count(),0);
    await page.screenshot({path:path.join(out,'habit-record.png')});
    const pair=page.locator('#dci-tasks article:nth-child(-n+2) [data-result=success]');
    await pair.evaluateAll(buttons=>buttons.forEach(b=>b.click()));
    await page.waitForFunction(()=>!document.querySelector('#panel-daily-checkins[aria-busy]'));
    assert.deepEqual(await pair.evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-pressed'))),['true','false']);
    const finger=await page.context().newCDPSession(page);
    const glide=async (type,x)=>finger.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:290}]:[]});
    await glide('touchStart',60);
    await glide('touchMove',210);
    await page.waitForTimeout(44);
    await glide('touchMove',300);
    await glide('touchEnd');
    await page.locator('#dci-now').waitFor();
    await page.click('#dci-date-open');
    await page.locator('#dci-month').waitFor();
    assert.equal(await page.inputValue('#dci-review-task'),'month-fixture');
    await page.click('#dci-month-prev');
    assert(await page.locator('#dci-calendar .is-checked').count()>0);
    await page.locator('#dci-calendar .is-failed').first().click();
    await page.click('#dci-show-date');
    await page.click('#dci-now');
    await page.click('#mobile-habit-manage');
    assert.equal(await page.locator('#dci-picker [data-move]').count(),0);
    await page.click('#dci-picker [data-dismiss]');
    await page.locator('#dci-tasks .dc-task-title').first().click();
    await page.locator('#dci-month').waitFor();
    await page.selectOption('#dci-review-task','month-fixture');
    await page.locator('#dci-calendar .is-today').waitFor();
    assert.equal(await page.inputValue('#dci-review-task'),'month-fixture');
    await page.waitForTimeout(300);
    assert((await page.locator('#dci-tab-month').boundingBox()).y >= 52,'tabs must clear the app header');
    await page.screenshot({path:path.join(out,'habit-detail.png'),animations:'disabled'});
    await page.click('#dci-tab-today');
    for(const title of ['喝水','写日记']){
      await page.click('#mobile-page-action');
      await page.fill('#dci-name',title);
      await page.click('#dci-save');
      await page.getByRole('button',{name:title,exact:true}).waitFor();
    }
    for(const [width,height] of [[320,720],[390,844]]){
      await page.setViewportSize({width,height});
      await page.waitForTimeout(350);
      const dimensions=await page.evaluate(()=>({
        page:document.scrollingElement.scrollHeight,screen:innerHeight,
        bottom:document.querySelector('#dci-tasks').getBoundingClientRect().bottom,
        nav:document.querySelector('#mobile-tabs').getBoundingClientRect().top
      }));
      console.log('five tasks',width,dimensions);
      await page.screenshot({path:path.join(out,`habit-five-${width}.png`)});
      assert(dimensions.bottom<dimensions.nav && dimensions.page<=dimensions.screen+1,'five tasks must fit');
    }
    pass('daily_result_reload_and_layout');
    return;
  }
  if (process.env.DAYNEST_CALENDAR_CHECK) {
    page.setDefaultTimeout(6000);
    await go('calendar');
    await page.click('#calendar-create');
    await page.locator('#calendar-event-form').waitFor();
    assert(!await page.evaluate(()=>document.activeElement.matches('input,textarea')));
    assert(await page.isHidden('#calendar-event-export'));
    assert.equal(await page.locator('.calendar-dialog-actions button:visible').count(),1);
    await page.screenshot({path:path.join(out,'calendar-new.png')});
    await page.selectOption('#calendar-event-reminder','10');
    assert(await page.isVisible('#calendar-phone-settings'));
    await page.selectOption('#calendar-event-reminder','0');
    assert(await page.isHidden('#calendar-phone-settings'));
    await page.selectOption('#calendar-event-repeat','weekly');
    assert(await page.isVisible('#calendar-event-repeat-until'));
    await page.click('#calendar-event-more summary');
    assert(await page.isVisible('#calendar-event-location'));
    await page.selectOption('#calendar-event-repeat','none');
    await page.fill('#calendar-event-title','日历测试');
    await page.click('#calendar-event-save');
    await page.waitForFunction(()=>document.getElementById('calendar-editor-status').textContent.includes('日程已创建'));
    await page.click('#calendar-dialog-close');
    await page.click('#calendar-filter-open');
    assert.equal(await page.locator('#calendar-tools-dialog :is(#calendar-offline-open,#calendar-drafts-open)').count(),0);
    assert.equal(await page.locator('#dc-panel #calendar-local-data button').count(),3);
    await page.selectOption('#calendar-source','event');
    await page.click('#calendar-reset-filters');
    assert(await page.isDisabled('#calendar-reset-filters'));
    await page.screenshot({path:path.join(out,'calendar-options.png')});
    await page.click('#calendar-tools-done'); await setCalendarView('month');
    await page.locator('.calendar-month-grid').waitFor();
    const swipe = async (target,x,y) => {
      const node=page.locator(target);
      await node.dispatchEvent('pointerdown',{clientX:180,clientY:300,pointerId:2,isPrimary:true,button:0});
      await node.dispatchEvent('pointerup',{clientX:180+x,clientY:300+y,pointerId:2,isPrimary:true,button:0});
    };
    const title=()=>page.textContent('#calendar-title'), start=await title();
    await swipe('.calendar-agenda-card',12,110);
    assert.equal(await title(),start);
    await swipe('#calendar-day-agenda',-110,5);
    assert.notEqual(await title(),start);
    const agenda=await page.textContent('#calendar-agenda-title');
    await swipe('.calendar-history-card',100,5);
    assert.equal(await title(),start);
    assert.notEqual(await page.textContent('#calendar-agenda-title'),agenda);
    await swipe('#calendar-canvas',-110,5);
    assert.equal(await page.textContent('#calendar-agenda-title'),agenda);
    await page.setViewportSize({width:320,height:680});
    await page.click('#calendar-create');
    assert(await page.locator('.calendar-editor-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.click('#calendar-dialog-close');
    assert.deepEqual(report.errors,[]);
    pass('calendar_mobile_editor_filters_and_shared_navigation');report.passed=true;return;
  }
  if (process.env.DAYNEST_GENTLE_CHECK) {
    page.setDefaultTimeout(5000);
    await page.setViewportSize({width:320,height:680});
    await page.click('#gr-trigger');
    await page.click('#gr-toggle');
    await page.waitForFunction(()=>document.querySelector('#gr-state-help').textContent.includes('下次提醒'));
    for (const width of [320,390]){
      await page.setViewportSize({width,height:width===320?680:844});
      await page.evaluate(w=>document.documentElement.dataset.theme=w===320?'light':'dark',width);
      await contained(page.locator('#gr-dialog'),'reminder');
      await page.screenshot({path:path.join(out,'reminder-'+width+'.png'),animations:'disabled'});
    }
    await page.click('#gr-phone-test');
    await page.locator('#gr-notification-test-status').filter({hasText:'剩余'}).waitFor();
    await page.click('#gr-toggle');
    await page.waitForFunction(()=>document.querySelector('#gr-toggle').getAttribute('aria-checked')==='false');
    pass('native_gentle_toggle_and_test');
    return;
  }
  if (process.env.DAYNEST_TRAIL_CHECK) {
    page.setDefaultTimeout(5500);
    await page.setViewportSize({width:320,height:680});
    await page.screenshot({path:path.join(out,'visit-home.png')});
    const rows=page.locator('#visited-list article>button');
    await page.evaluate(()=>{
      let i=0;
      window.DaynestCheckinMap.locate=async()=>({lat:30.58,lng:114.4,coordinate:'gcj02',name:['黄鹤楼','武汉万象城','西湖风景区'][i++],city:i===3?'杭州市':'武汉市'});
    });
    await page.click('#today-visit');
    await rows.filter({hasText:'黄鹤楼'}).waitFor();
    await page.click('#walk-local');
    await rows.filter({hasText:'万象城'}).waitFor();
    await page.click('#walk-here');
    await rows.filter({hasText:'西湖'}).waitFor();
    await page.screenshot({path:path.join(out,'book-small.png'),animations:'disabled'});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:path.join(out,'book.png'),animations:'disabled'});
    await page.click('#book-order');
    assert.equal(await page.getAttribute('#book-order','aria-pressed'),'true');
    await page.click('#book-recent');
    await page.evaluate(()=>document.documentElement.dataset.theme='dark');
    await page.screenshot({path:path.join(out,'book-dark.png'),animations:'disabled'});
    await page.evaluate(()=>document.documentElement.dataset.theme='light');
    await page.click('#walk-result button');
    assert.equal(await page.inputValue('#trail-checkin-name'),'西湖风景区');
    await page.click('#trail-checkin-close');
    await page.click('[data-city=武汉]');
    assert.equal(await rows.count(),2);
    await page.fill('#visited-search','万象');
    assert.equal(await rows.count(),1);
    await rows.first().click();
    await page.locator('.mall-list-item[open]').waitFor();
    await page.screenshot({path:path.join(out,'point-mall.png')});
    await page.click('#trail-mall-slot .trail-place-actions button');
    assert.equal(await page.inputValue('#mall-dialog [name=mallName]'),'武汉万象城');
    await page.click('[data-mall-close]');
    await page.click('#trail-mall-slot .visit-tools button:first-child');
    await page.locator('#mall-dialog[open]').waitFor();
    await page.screenshot({path:path.join(out,'point-mall-edit.png')});
    await page.click('[data-mall-close]');
    await page.click('#book-return');
    await page.fill('#visited-search','');
    await rows.filter({hasText:'黄鹤楼'}).click();
    await page.locator('.trail-place-card[open]').waitFor();
    assert.equal(await page.locator('.trail-place-card').count(),1);
    for(const width of [320,390]){
      await page.setViewportSize({width,height:width===320?660:844});
      const header=await page.locator('.book-back').boundingBox();
      const place=await page.locator('.trail-place-card').boundingBox();
      assert(header.y+header.height<=place.y+1);
      await page.screenshot({path:path.join(out,'point-'+width+'.png')});
      await page.click('[data-visit-edit]');
      await contained(page.locator('#trail-checkin-dialog'),'edit visit');
      await page.screenshot({path:path.join(out,'point-edit-'+width+'.png')});
      await page.click('#trail-checkin-close');
    }
    await page.click('[data-visit-edit]');
    await page.setViewportSize({width:320,height:410});
    await page.fill('#trail-checkin-notes','沿江散步，记录一次到访');
    await page.click('#trail-checkin-close');
    assert.equal(await page.inputValue('#trail-checkin-notes'),'沿江散步，记录一次到访');
    assert(await page.locator('#trail-checkin-form').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.click('#trail-checkin-pin > summary');
    await page.click('#trail-clear-point');
    assert.equal(await page.inputValue('#trail-checkin-coordinates'),'');
    await page.click('#trail-checkin-save');
    await page.locator('.single-place .trail-visit-row').filter({hasText:'沿江散步'}).waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.click('#book-return');
    await page.click('#walk-history');
    await page.locator('#trail-list [data-trail-mall-visit]').waitFor();
    await page.screenshot({path:path.join(out,'point-history.png')});
    await page.locator('#trail-list [data-trail-mall-visit]').first().click();
    await page.locator('.mall-list-item[open]').waitFor();
    await page.evaluate(()=>window.__nativeEvents.backButton({canGoBack:true}));
    await page.locator('#trail-history').waitFor();
    await page.click('#book-return');
    await page.evaluate(()=>{
      window.__calls=0;
      window.DaynestCheckinMap.locate=async()=>{window.__calls++;return {lat:30.58,lng:114.4,coordinate:'gcj02',name:'武汉万象城',city:'武汉市'};};
      const b=document.querySelector('#walk-local'); b.click();b.click();
    });
    await page.locator('#walk-result').filter({hasText:'今天已记过'}).waitFor();
    assert.equal(await page.evaluate(()=>window.__calls),1);
    assert.equal(await rows.count(),3);
    await page.evaluate(()=>{window.DaynestCheckinMap.locate=()=>new Promise(resolve=>window.__finish=resolve)});
    await page.click('#walk-here');
    await page.click('#walk-history');
    await page.evaluate(()=>window.__finish({lat:30.58,lng:114.4,coordinate:'gcj02',name:'不应保存'}));
    await page.click('#book-return');
    assert.equal(await rows.count(),3);
    await page.evaluate(()=>{window.DaynestCheckinMap.locate=async()=>({lat:30.58,lng:114.40,coordinate:'gcj02',name:'中山路',poi:'武汉博物馆',area:'中山路88号',city:'武汉'})});
    await page.click('#walk-here');
    await rows.filter({hasText:'武汉博物馆'}).waitFor();
    await page.evaluate(()=>{window.DaynestCheckinMap.locate=async()=>({lat:30.58,lng:114.40,coordinate:'wgs84',name:'中山路',address:'武汉市中山路88号',nearby:['中山路','人民大道','88号','江汉关博物馆'],city:'武汉'})});
    let requests=0;
    await page.route('https://photon.komoot.io/reverse?**',route=>{
      requests++;
      return route.fulfill({json:{features:['中山路','武汉国际广场'].map(name=>({properties:{name},geometry:{coordinates:[114.4,30.5801]}}))},headers:{'access-control-allow-origin':'*'}});
    });
    await page.click('#walk-here');
    await page.locator('.walk-picker').waitFor();
    assert.equal(requests,0);
    assert.equal(await rows.count(),4);
    assert.equal(await page.locator('.walk-suggestions button').count(),1);
    await page.getByText('查找附近地标',{exact:true}).click();
    await page.locator('.walk-suggestions button').filter({hasText:'武汉国际广场'}).waitFor();
    assert.equal(await page.locator('.walk-suggestions button').count(),2);
    await page.screenshot({path:path.join(out,'choose-landmark.png'),animations:'disabled'});
    await page.locator('.walk-suggestions button').filter({hasText:'武汉国际广场'}).click();
    await rows.filter({hasText:'武汉国际广场'}).waitFor();
    assert.equal(await rows.filter({hasText:'中山路'}).count(),0);
    await page.unroute('https://photon.komoot.io/reverse?**');
    await page.setViewportSize({width:320,height:640});
    await page.evaluate(()=>{
      document.documentElement.dataset.theme='dark';
      window.DaynestCheckinMap.locate=async()=>({lat:30.58,lng:114.40,coordinate:'gcj02',area:'武汉国际广场',poi:'湖北省武汉市国际艺术文化交流中心二号展览馆',city:'武汉'});
    });
    await page.click('#walk-here');
    await page.locator('#walk-sheet[open]').waitFor();
    assert(await page.locator('#walk-sheet').evaluate(d=>d.scrollWidth<=d.clientWidth));
    await page.screenshot({path:path.join(out,'choose-dark.png'),animations:'disabled'});
    await page.click('#walk-sheet [data-stop]');
    await page.locator('#walk-sheet').waitFor({state:'hidden'});
    assert.equal(await rows.count(),5);
    await page.evaluate(()=>{window.DaynestCheckinMap.locate=()=>new Promise(resolve=>window.__finish=resolve)});
    await page.click('#walk-here');
    await page.click('#walk-stop');
    await page.evaluate(()=>window.__finish({lat:30.58,lng:114.4,coordinate:'gcj02',name:'已取消'}));
    assert.equal(await rows.count(),5);
    await page.evaluate(()=>{window.DaynestCheckinMap.locate=async()=>{throw Error('未允许定位')}});
    await page.click('#walk-here');
    await page.getByText('未允许定位',{exact:true}).waitFor();
    await page.click('#walk-type');
    await page.locator('#trail-checkin-dialog').waitFor();
    await page.click('#trail-checkin-close');
    await page.evaluate(()=>document.dispatchEvent(new Event('daynest:account-leaving')));
    assert.equal(await rows.count(),0);
    assert.equal(await page.locator('#walk-result').textContent(),'');
    pass('visit_home_save_filter_details');report.passed=true;return;
  }
  if (process.env.DAYNEST_READING_CHECK) {
    page.setDefaultTimeout(5500);
    assert.equal(await page.locator('#panel-subscriptions,#sub-dialog,[data-view="subscriptions"],[data-mobile-target="subscriptions"]').count(),0);
    await page.setViewportSize({width:320,height:680});
    await go('calendar');
    await page.click('#calendar-filter-open');
    await contained(page.locator('#calendar-tools-done'),'calendar footer');
    const shortcuts=await page.locator('.calendar-extra-actions button:visible').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().width));
    assert.equal(shortcuts.length,2);
    assert(Math.max(...shortcuts)-Math.min(...shortcuts)<1);
    await page.screenshot({path:path.join(out,'tools-new.png')});
    await page.click('#calendar-tools-done');
    await go('literature');
    await page.click('[data-literature-mode=classics]');
    await page.locator('#classics-featured [data-classic-open]').waitFor();
    await page.screenshot({path:path.join(out,'classics-new.png')});
    await page.click('#classics-featured [data-classic-open]');
    await page.click('#classic-font-size');
    await page.click('#classic-speak');
    assert.equal(await page.evaluate(()=>window.__spokenWords.at(-1).locale),'zh-CN');
    assert.equal(await page.locator('#classic-reader-dialog').getAttribute('data-font-size'),'1');
    await page.screenshot({path:path.join(out,'poem-new.png')});
    await page.click('#classic-toggle-translation');
    assert(await page.locator('.classic-translation').first().isHidden());
    assert.equal(await page.locator('#classic-notes,#classic-save-notes').count(),0);
    await page.click('#classic-recite');
    await page.locator('#classic-recite:disabled').getByText(/本次已读/).waitFor();
    await page.click('#classic-master');
    await page.locator('#classic-master[aria-pressed=true]').waitFor();
    await page.click('#classic-master');
    await page.locator('#classic-master[aria-pressed=false]').waitFor();
    await page.click('#classic-favorite');
    await page.locator('#classic-favorite[aria-pressed=true]').waitFor();
    await page.click('#classic-reader-close');
    await page.click('.classic-sources [data-source=favorites]');
    await page.locator('#classics-grid [data-classic-open]').first().waitFor();
    await page.screenshot({path:path.join(out,'classic-favorites.png')});
    await page.click('#classics-grid [data-classic-open]');
    await page.click('#classic-favorite');
    await page.locator('#classic-favorite[aria-pressed=false]').waitFor();
    await page.click('#classic-reader-close');
    assert.equal(await page.locator('#classics-grid [data-classic-open]').count(),0);
    await page.evaluate(()=>document.getElementById('theme-toggle').click());
    await page.click('.classic-sources [data-source="remote"]');
    await page.locator('#classics-online-grid [data-classic-open]').first().waitFor();
    await page.click('#classics-online-grid [data-classic-open]');
    await page.screenshot({path:path.join(out,'poem-dark.png')});
    assert(await page.locator('#classic-toggle-translation').isHidden());
    await page.click('#classic-favorite');
    await page.locator('#classic-favorite[aria-pressed=true]').waitFor();
    await page.click('#classic-reader-close');
    await page.click('.classic-sources [data-source=favorites]');
    await page.locator('#classics-online-grid [data-classic-open="online-first"]').waitFor();
    await page.evaluate(()=>document.getElementById('theme-toggle').click());
    const book=await vocabFixture('/api/v1/word-books',{name:'例句测试',language:'en',daily_new_limit:20});
    await vocabFixture('/api/v1/word-books/'+book.id+'/words',{term:'harbor',definition:'港口'});
    for(const [term,definition] of [['house','房子'],['book','书'],['time','时间']])await vocabFixture('/api/v1/word-books/'+book.id+'/words',{term,definition});
    await go('vocabulary');
    await page.click('#mobile-page-action');
    await page.locator('#mobile-vocab-books').getByRole('button',{name:/例句测试/}).click();
    assert.equal(await page.locator('#vocab-spelling-mode,[data-vocab-mode=spelling]').count(),0);
    await page.locator('.vocab-choice').first().waitFor();
    await page.screenshot({path:path.join(out,'word-quiz.png')});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await contained(page.locator('#vocab-reveal'),'reveal');
    const dock=await page.locator('#mobile-tabs').boundingBox();
    const lastOption=await page.locator('.vocab-choice').last().boundingBox();
    assert(lastOption.y+lastOption.height<=dock.y);
    await page.click('#vocab-hint');
    assert(await page.locator('#vocab-hint-text').isVisible());
    await page.locator('.vocab-choice').filter({hasText:'港口'}).click();
    assert.match(await page.innerText('#vocab-example'),/harbor/);
    assert.match(await page.innerText('#vocab-example-translation'),/港口/);
    await page.screenshot({path:path.join(out,'vocab-new.png')});
    await page.evaluate(()=>{
      window.DaynestSpeech.speak=async options=>{
        if (!options.allowEnglishFallback) throw Error('no regional voice');
        window.__spokenWords.push(options); return {approximate:true};
      };
    });
    await page.click('#vocab-speak-uk');
    await page.waitForFunction(()=>window.__spokenWords.some(w=>w.allowEnglishFallback));
    await page.click('#vocab-open-library');
    await page.fill('#vocab-search','港口');
    await page.locator('#mobile-vocab-library .vocab-word-row').filter({hasText:'harbor'}).locator('summary').click();
    assert.match(await page.locator('#mobile-vocab-library .vocab-example').first().innerText(),/harbor/);
    await page.keyboard.press('Escape');
    await page.click('[data-vocab-rating="3"]');
    await page.waitForFunction(()=>document.querySelector('#vocab-progress').value===1);
    await page.locator('.vocab-choice').filter({hasNotText:'房子'}).first().click();
    await page.locator('#vocab-study[data-feedback=wrong]').waitFor();
    await page.click('[data-vocab-mode=flashcard]');
    await page.click('#vocab-reveal');
    assert(await page.locator('#vocab-answer').isVisible());
    assert.deepEqual(report.errors,[]);
    pass('calendar_classics_examples_speech_fallback'); report.passed=true; return;
  }
  if (process.env.DAYNEST_THEME_CHECK) {
    const screens = ['dashboard','calendar','moods','all','timeline','ledger','vocabulary','daily-checkins','destinations','english','literature'];
    for (const width of [320,390]) {
      await page.setViewportSize({width,height:width === 320 ? 720 : 844});
      for (const theme of ['light','dark']) {
        if (await page.evaluate(()=>document.documentElement.dataset.theme==='dark') !== (theme==='dark'))
          await page.evaluate(()=>document.getElementById('theme-toggle').click());
        for (const view of screens) {
          await go(view);
          await page.waitForTimeout(265);
          await contained(page.locator('#mobile-tabs'),view);
          assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--dn-paper').trim()),theme==='dark'?'#1c1c22':'#fff');
          assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),view+' overflow '+width);
          await page.screenshot({path:path.join(out,`theme-${width}-${theme}-${view}.png`)});
        }
      }
    }
    await go('dashboard');
    await page.click('#mobile-profile-open');
    await page.waitForTimeout(300);
    await page.screenshot({path:path.join(out,'theme-profile.png')});
    const head = await page.locator('#mobile-profile > header').boundingBox();
    await page.mouse.move(180,head.y+8);
    await page.mouse.down();
    await page.mouse.move(180,head.y+98,{steps:6});
    await page.mouse.up();
    await page.locator('#mobile-profile').waitFor({state:'hidden',timeout:2000});
    assert.deepEqual(report.errors, []);
    pass('mobile_visual_themes'); report.passed=true; return;
  }
  if (process.env.DAYNEST_MOTION_CHECK) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const transitions = () => page.evaluate(() => document.getAnimations()
      .filter(a => a.id === 'daynest-page').map(a => a.effect.target.id));
    const tab = page.locator('#mobile-tabs [data-mobile-view="all"]');
    const box = await tab.boundingBox();
    await page.mouse.move(box.x + box.width/2,box.y + box.height/2);
    await page.mouse.down();
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#mobile-tabs button:active')).scale) < 1);
    await page.mouse.up();
    await page.waitForFunction(() => document.body.dataset.mobileView === 'all');
    await go('timeline');
    assert.deepEqual(await transitions(), ['panel-timeline']);
    await go('calendar');
    assert.deepEqual(await transitions(), []);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.match(await page.locator('#calendar-phone-search').evaluate(button => getComputedStyle(button).transitionProperty), /scale/);
    await go('moods');
    assert.deepEqual(await transitions(), []);
    assert.match(await tab.evaluate(button => getComputedStyle(button).transitionProperty), /scale/);
    await go('dashboard');
    await page.waitForTimeout(350);
    const beforeBurst = dashboardRequests;
    await page.evaluate(() => {
      for (const view of ['calendar','moods','dashboard','calendar']) {
        document.querySelector('#mobile-tabs [data-mobile-view="' + view + '"]').click();
      }
    });
    await page.waitForFunction(() => document.body.dataset.mobileView === 'calendar');
    await page.waitForTimeout(400);
    assert.equal(dashboardRequests - beforeBurst, 1, 'rapid navigation syncs only the final view');
    assert.equal(await page.locator('.panel.active').count(),1);
    assert.deepEqual(report.errors, []);
    pass('mobile_press_navigation_motion_with_both_system_preferences');
    report.passed = true;
    return;
  }
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const view of [...views, 'all']) {
      await go(view); await page.waitForTimeout(150);
      const contentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert(contentWidth <= width + 1, `${view} page is ${contentWidth}px wide in a ${width}px viewport`);
      await contained(page.locator('#mobile-tabs'), 'bottom tabs');
      assert.equal(await page.locator('#content-search-trigger').isVisible(), false);
      assert.equal(await page.locator('#mobile-menu').isVisible(), false, 'portrait navigation stays in the bottom tabs');
      assert.equal(await page.locator('.workspace > .topbar').isVisible(), !['calendar', 'moods', 'all'].includes(view));
      if (view === 'calendar') {
        for (const selector of ['#calendar-date-open', '#calendar-phone-search', '#calendar-filter-open', '#calendar-create']) {
          const control = page.locator('#panel-calendar ' + selector);
          await contained(control, selector);
          assert((await control.boundingBox()).height >= 44, selector + ' should have a 44px touch target');
        }
      }
      const action = await page.locator('#mobile-page-action').boundingBox();
      const leadingControl = await page.locator('#page-title').boundingBox();
      if (view === 'dashboard') {
        const date = await page.locator('.topbar #today-date').boundingBox();
        const profile = await page.locator('#mobile-profile-open').boundingBox();
        assert(date && profile && date.x < profile.x && profile.height >= 44, 'home date and profile share one row');
        for (const selector of ['.weather-widget', '#holiday-trigger', '#gr-trigger']) {
          await contained(page.locator('#topbar-glance ' + selector), 'home glance ' + selector);
        }
      }
      if (view === "moods") assert(await page.locator("#mood-month-open").isVisible());
      if (['dashboard', 'calendar', 'moods', 'literature', 'destinations', 'timeline', 'all'].includes(view)) assert.equal(action, null);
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
  assert.equal(await page.locator('#mobile-tabs [data-mobile-view=dashboard]').innerText(),'首页');
  assert.equal(await page.locator('#panel-dashboard .today-grid > article').count(),1);
  pass('home_tab_and_agenda');
  await page.setViewportSize({width:320,height:700});
  await page.locator('#gr-trigger').click();
  await page.locator('#gr-dialog[open]').waitFor();
  await contained(page.locator('#gr-dialog'), 'light reminder sheet');
  await page.locator('#gr-window-enabled').check();
  await page.locator('#gr-window-start').fill('22:00');
  await page.locator('#gr-window-end').fill('07:00');
  await page.locator('#gr-minutes').fill('180');
  await page.locator('#gr-save').click();
  await page.locator('#gr-toggle').waitFor({state:'visible'});
  assert.equal(await page.locator('#gr-minutes').inputValue(),'180');
  await page.locator('#gr-work-preset').click();
  await page.locator('#gr-add-period').click();
  await page.locator('[data-gr-period="1"][data-gr-limit="start"]').fill('19:30');
  await page.locator('[data-gr-period="1"][data-gr-limit="end"]').fill('21:30');
  await page.locator('#gr-save').click();
  await page.locator('#gr-save').waitFor({state:'hidden'});
  await page.locator('[data-gr-remove-period="1"]').click();
  await page.locator('#gr-save').click();
  assert(await page.locator('#gr-dialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth+1));
  await page.locator('#gr-close').click();
  await page.locator('#gr-dialog[open]').waitFor({state:'detached'});
  await page.setViewportSize({width:360,height:800});
  pass('gentle_reminders_fit_narrow_phone_and_save_cross_midnight_window');
  assert.equal(await page.locator('.today-grid > article').first().getAttribute('class'), 'surface today-agenda');
  const agenda = await page.locator('.today-agenda').boundingBox();
  const homeActions = await page.locator('.today-shortcuts').boundingBox();
  assert.equal(await page.locator('.today-shortcuts button').count(),4);
  assert(homeActions.y >= 400,'frequent actions sit in the lower half of the home screen');
  const tabbar = await page.locator('#mobile-tabs').boundingBox();
  assert(agenda && tabbar && agenda.y + 60 < tabbar.y, 'today agenda starts above the navigation');
  assert(homeActions.y + homeActions.height < tabbar.y, 'home actions clear bottom navigation');
  await contained(page.locator('#mobile-profile-open'), 'home profile');
  const homeCheckins=page.locator('.today-shortcuts [data-goto="daily-checkins"]');
  await contained(homeCheckins, 'home daily check-ins');
  assert.equal(await homeCheckins.innerText(),'每日打卡');
  assert.equal(await page.locator('.today-shortcuts').getByText('新建日程').count(),0);
  assert((await page.locator('.today-shortcuts button').first().boundingBox()).height <= 54, 'home shortcuts use one compact row');
  assert(await page.evaluate(()=>{
    const tokens = getComputedStyle(document.documentElement);
    const tabs = document.querySelector('#mobile-tabs');
    const probe = document.createElement('div');
    document.body.append(probe);
    const matches = (node, name) => {
      probe.style.backgroundColor = tokens.getPropertyValue(name);
      return getComputedStyle(node).backgroundColor===getComputedStyle(probe).backgroundColor;
    };
    const themed = matches(tabs,CSS.supports('backdrop-filter','blur(1px)')?'--dn-glass':'--dn-paper')
      && matches(document.querySelector('.topbar'),'--dn-background');
    probe.remove();
    return themed;
  }), 'floating navigation and Today use the Android theme');
  await page.screenshot({ path: path.join(out, 'today-redesign.png'), animations: 'disabled' });
  assert.equal(await page.locator('#panel-dashboard [role=tablist],#panel-dashboard [data-home-target],#mobile-capture').count(), 0);
  assert.equal(await page.locator('.home-week').count(),0);

  await page.click('#commute-open');
  await page.locator('#commute-dialog[open]').waitFor();
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  await page.locator('#commute-dialog').waitFor({state:'hidden'});
  await homeCheckins.click();
  await page.locator('#dci-today').waitFor();
  await page.click('#dci-date-open');
  await page.locator('#dci-month').waitFor();
  await go('dashboard');
  await homeCheckins.click();
  await page.locator('#dci-today').waitFor();
  assert(await page.isHidden('#dci-editor') && await page.isHidden('#calendar-event-dialog'));
  await go('dashboard');
  pass('home_commute_and_direct_daily_checkins');
  await page.click('#mobile-profile-open');
  assert.equal(await page.locator('[data-profile-name]').textContent(), 'Mobile UX');
  await page.locator('[data-profile-connection][data-state=online]').waitFor();
  await page.screenshot({ path: path.join(out, 'profile-redesign.png'), animations: 'disabled' });
  const beforeData = { diagnosticsRequests, dataOverviewRequests };
  await page.click('[data-profile-action=data]');
  await page.locator('#dc-panel:not([hidden])').waitFor();
  assert(await page.locator('#dc-export').isVisible());
  assert(!(await page.locator('#dc-check').isVisible()));
  assert.deepEqual({ diagnosticsRequests, dataOverviewRequests }, beforeData);
  await page.screenshot({ path: path.join(out, 'profile-data.png'), animations: 'disabled' });
  await page.click('#dc-advanced > summary');
  await page.waitForFunction(()=>document.querySelector('#dc-updated').textContent.includes('本次读取'));
  assert(await page.locator('#dc-check').isVisible());
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  await page.locator('#dg-dialog[open]').waitFor({state:'detached'});
  assert(await page.locator('#mobile-profile').isVisible());
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  await page.locator('#mobile-profile').waitFor({state:'hidden'});
  pass('profile_opens_export_without_diagnostics_and_expands_data_details_on_demand');
  await page.click('#mobile-profile-open');
  await page.getByRole('button', {name:'修改用户名'}).click();
  await page.locator('#mobile-profile-name').fill('  云上日记  ');
  rejectNameUpdate = true;
  await page.locator('#mobile-profile-name-form [type=submit]').click();
  await page.getByText('保存失败，请稍后重试。', {exact:true}).waitFor();
  assert.equal(await page.inputValue('#mobile-profile-name'), '  云上日记  ');
  rejectNameUpdate = false;
  await page.locator('#mobile-profile-name-form [type=submit]').click();
  await page.locator('#mobile-profile').getByText('云上日记', {exact:true}).waitFor();
  assert.equal(await page.locator('.mobile-profile-trigger-initial').textContent(), '云');
  await page.click('[data-profile-close]');
  await page.reload();
  await page.locator('#mobile-profile-open').click();
  assert.equal(await page.locator('[data-profile-name]').textContent(), '云上日记');
  await page.click('[data-profile-close]');
  pass('profile_name_is_saved_by_server_and_restored_after_reload');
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
  const moodSummary = await page.locator('.mobile-mood-summary').boundingBox();
  const moodPage = await page.locator('#panel-moods').boundingBox();
  assert(moodSummary && moodSummary.y >= moodGrid.y + moodGrid.height - 1, 'the calendar is followed by the month summary');
  assert(moodPage && moodPage.x < 1 && moodPage.width >= 359 && moodPage.y + moodPage.height >= moodTabs.y - 1, 'the artwork spans the full phone page above the navigation');
  assert(await page.locator('#panel-moods').evaluate(async element=>{
    const background = getComputedStyle(element).backgroundImage;
    if (!background.includes('sticker-woodland.webp')) return false;
    const image = new Image();
    image.src = '/static/mood-art/sticker-woodland.webp';
    await image.decode();
    return image.naturalWidth > 0 && getComputedStyle(element.querySelector('.mood-calendar-card')).backgroundColor==='rgba(0, 0, 0, 0)';
  }));
  assert(moodTabs.y - moodDock.y - moodDock.height <= 24, 'mood controls sit immediately above the bottom tabs');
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
  assert.equal(await page.locator('#mood-month-open').getAttribute('aria-expanded'),'true');
  await monthSheet.evaluate(dialog => Promise.all(dialog.getAnimations().map(animation => animation.finished)));
  const monthBox = await monthSheet.boundingBox();
  assert(monthBox && Math.abs(monthBox.y + monthBox.height - 800) < 2, 'month picker opens at the bottom ' + JSON.stringify(monthBox));
  await page.setViewportSize({width:320,height:700});
  await page.fill('#mood-month-input','2025-03');
  await page.click('#mood-month-form button[type=submit]');
  await page.waitForFunction(()=>document.getElementById('mood-month-open').getAttribute('aria-expanded')==='false');
  const compactMonth = await page.locator('#mood-calendar').evaluate(grid=>{
    const days = [...grid.querySelectorAll('button[data-mood-date]')];
    const rows = [...new Set(days.map(day=>Math.round(day.getBoundingClientRect().top)))];
    return {rows:rows.length, spacing:Math.max(...rows.slice(1).map((top,index)=>top-rows[index])), right:grid.getBoundingClientRect().right};
  });
  assert(compactMonth.rows===6 && compactMonth.spacing<=70 && compactMonth.right<=320, JSON.stringify(compactMonth));
  await page.setViewportSize({width:360,height:800});
  await page.click('#mood-month-open');
  await page.fill('#mood-month-input', previousMonth);
  await page.click('#mood-month-form button[type=submit]');
  await page.waitForFunction(n=>document.querySelectorAll('#mood-calendar .has-entry').length===n,showcase.length);
  await page.locator('#mood-calendar').evaluate(grid => Promise.all(grid.getAnimations().map(animation => animation.finished)));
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
      const grid = calendar.getBoundingClientRect();
      const aligned = ['.mood-calendar-head','.mood-weekdays','.mobile-mood-summary','.mobile-mood-footer'].every(selector=>{
        const row = calendar.closest('.mood-calendar-card').querySelector(selector).getBoundingClientRect();
        return Math.abs(row.left-grid.left)<1 && Math.abs(row.right-grid.right)<1;
      });
      return {width:image.width,height:image.height,circleWidth:circle.width,circleHeight:circle.height,
        topOffset:image.top-circle.top,gutterLeft:grid.left,gutterRight:innerWidth-grid.right,aligned};
    });
    assert(sizes.width>=36 && Math.abs(sizes.topOffset)<1, JSON.stringify({viewport:width,...sizes}));
    assert.equal(sizes.width,sizes.circleWidth);
    assert.equal(sizes.height,sizes.circleHeight);
    assert(sizes.aligned && sizes.gutterLeft>=7 && sizes.gutterLeft<=11 && sizes.gutterRight>=7 && sizes.gutterRight<=11,
      JSON.stringify({viewport:width,...sizes}));
  }
  await page.setViewportSize({width:360,height:800});
  assert.equal(await page.locator('#mood-calendar img[src$="-wisp-v4.png"]').count(),showcase.length);
  pass('all_mood_stickers_and_date_circles_have_equal_size_and_alignment');
  assert((await page.locator('.mobile-mood-summary').textContent()).includes(`已记录 ${showcase.length} 天`));
  await page.screenshot({ path:path.join(out,'mood-calendar.png'),animations:'disabled' });
  await page.evaluate(()=>document.getElementById('theme-toggle').click());
  await page.screenshot({ path:path.join(out,'mood-calendar-dark.png'),animations:'disabled' });
  await page.evaluate(()=>document.getElementById('theme-toggle').click());
  const cdp = await page.context().newCDPSession(page);
  const swipeGrid = async (start, end, checkDrag = false) => {
    const grid = await page.locator('#mood-calendar').boundingBox();
    const x = Math.round(grid.x + grid.width * start);
    const y = Math.round(grid.y + 100);
    const destination = Math.round(grid.x + grid.width * end);
    await cdp.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x, y}]});
    await cdp.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:Math.round((x + destination) / 2), y}]});
    if (checkDrag) await page.waitForFunction(() => !!document.getElementById('mood-calendar').style.transform);
    await cdp.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:destination, y}]});
    await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  };
  await swipeGrid(.77, .23, true);
  await page.waitForFunction(date=>document.querySelector('#mood-calendar [aria-current=date]')?.dataset.moodDate===date,currentMoodDate);
  assert.equal(await page.locator('#mobile-mood-entry').isVisible(), false, 'swiping never opens a date');
  assert(await page.locator('.mood-calendar-card').isVisible());
  pass('mood_compact_six_week_calendar_scenery_and_month_picker');
  await page.locator('#mood-calendar').evaluate(grid => Promise.all(grid.getAnimations().map(animation => animation.finished)));
  heldMoodMonth = previousMonth;
  let releaseEntries, releaseInsights;
  heldMoodEntries = new Promise(resolve => { releaseEntries = resolve; });
  heldMoodInsights = new Promise(resolve => { releaseInsights = resolve; });
  await swipeGrid(.23, .77);
  await page.waitForFunction(({month, count}) => {
    const grid = document.getElementById('mood-calendar');
    return grid.dataset.month === month && grid.dataset.load === 'loading' && grid.querySelectorAll('.has-entry').length === count;
  }, {month:previousMonth, count:showcase.length});
  await page.locator('#mood-calendar').evaluate(grid => { window.cachedMoodDay = grid.querySelector('.has-entry'); });
  releaseEntries();
  await page.waitForFunction(() => document.getElementById('mood-calendar').dataset.load === 'ready');
  assert(await page.locator('#mood-calendar').evaluate(grid => window.cachedMoodDay === grid.querySelector('.has-entry')));
  releaseInsights();
  heldMoodMonth = null;
  await page.click('#mood-next-month');
  await page.waitForFunction(date=>document.querySelector('#mood-calendar [aria-current=date]')?.dataset.moodDate===date,currentMoodDate);
  await page.waitForFunction(() => document.getElementById('mood-calendar').dataset.load === 'ready');
  pass('mood_swipes_both_ways_renders_cached_entries_and_loads_before_insights');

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

  await page.click('#mobile-tabs [data-mobile-view=all]');
  await page.locator('#panel-all.active').waitFor();
  await page.locator('#mobile-tabs [data-mobile-view=all][aria-current=page]').waitFor();
  assert.equal(await page.locator('#panel-all header, #panel-all input, #panel-all [data-mobile-category], dialog[open]').count(), 0);
  await contained(page.locator('[data-mobile-target=daily-checkins]'), 'first function');
  await contained(page.locator('#mobile-tabs'), 'bottom tabs on function page');
  await page.locator('#mobile-tabs [data-mobile-view=calendar]').click();
  await page.locator('#panel-calendar.active').waitFor();
  await page.locator('#mobile-tabs [data-mobile-view=moods]').click();
  await page.locator('#panel-moods.active').waitFor();
  await page.locator('#mobile-tabs [data-mobile-view=all]').click();
  await page.locator('#panel-all.active').waitFor();
  const lastFunction = page.locator('#mobile-functions-list button').last();
  await lastFunction.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const [lastBox, navBox] = await Promise.all([lastFunction.boundingBox(), page.locator('#mobile-tabs').boundingBox()]);
  assert(lastBox.y + lastBox.height <= navBox.y, 'the last feature scrolls clear of the bottom navigation');
  await page.evaluate(() => window.scrollTo(0, 0));
  pass('functions_page_keeps_bottom_navigation_and_opens_other_tabs');
  assert.deepEqual(await page.locator('[data-mobile-target]').evaluateAll(items=>items.map(item=>item.dataset.mobileTarget).sort()),
    views.filter(view=>!['dashboard','calendar','moods'].includes(view)).sort());
  assert.deepEqual(await page.locator('#mobile-functions-list h2').allTextContents(), ['日常', '记录', '学习']);
  assert(await page.locator('.mobile-functions-recent').isVisible());
  assert(await page.locator('[data-mobile-recent]').count() <= 4);
  await page.screenshot({ path: path.join(out, 'mobile-channels.png'), animations: 'disabled' });
  await page.click('[data-mobile-target=ledger]');
  await page.locator('#panel-ledger.active').waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.locator('#mobile-channel-back').click();
  await page.locator('#panel-all.active').waitFor();
  await page.locator('#mobile-tabs [aria-current=page][data-mobile-view=all]').waitFor();
  assert.equal(await page.locator('[data-mobile-recent]').first().getAttribute('data-mobile-recent'), 'ledger');
  await page.click('[data-mobile-recent=ledger]');
  await page.locator('#panel-ledger.active').waitFor();
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#panel-all.active').waitFor();
  await page.click('#mobile-tabs [data-mobile-view=dashboard]');
  assert(!(await page.locator('#mobile-channel-back').isVisible()));
  pass('grouped_functions_open_directly_and_recent_entries_keep_contextual_back');
  await page.click('#mobile-tabs [data-mobile-view=all]');
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#panel-dashboard.active').waitFor();
  pass('functions_android_back_returns_to_previous_tab');
  await page.click('#mobile-tabs [data-mobile-view=all]');
  assert.equal(await page.locator('[data-mobile-target=memos],[data-mobile-target=inventory]').count(), 0);
  await page.click('#mobile-tabs [data-mobile-view=dashboard]');
  for (const view of ['memos','inventory','lab','knowledge']) {
    await page.evaluate(view => { location.hash = '#'+view; }, view);
    await page.waitForFunction(() => location.hash === '#dashboard' && document.body.dataset.mobileView === 'dashboard');
  }
  assert.equal(await page.locator('.today-shortcuts [data-goto=memos]').count(), 0);
  pass('retired_memos_and_inventory_are_absent_and_old_links_return_home');
  const retired = ['todo', 'toolkit', 'focus'];
  assert.deepEqual(await page.locator('#mobile-tabs button').evaluateAll(nodes => nodes.map(node => node.dataset.mobileView)), ['dashboard', 'calendar', 'moods', 'all']);
  for (const view of retired) {
    assert.equal(await page.locator(`#panel-${view}, [data-view=${view}], [data-goto=${view}]`).count(), 0);
    await page.evaluate(view => { location.hash = '#' + view; }, view);
    await page.waitForFunction(() => location.hash === '#dashboard');
  }
  assert.equal(await page.locator('#today-todos,#metric-focus,#toolkit-running,#sound-mini').count(), 0);
  assert.deepEqual(await page.locator('.today-shortcuts [data-goto]').evaluateAll(nodes => nodes.map(node => node.dataset.goto)), ['daily-checkins', 'moods']);
  await openRecordSearch();
  assert.equal(await page.locator('[data-search-source=todos]').count(), 0);
  await page.click('#content-search-close');
  await page.click('#mobile-tabs [data-mobile-view=all]');
  assert.equal(await page.locator('[data-mobile-target=todo],[data-mobile-target=toolkit],[data-mobile-target=focus]').count(), 0);
  await page.click('#mobile-tabs [data-mobile-view=dashboard]');
  pass('retired_mobile_features_are_absent_from_navigation_capture_search_and_old_links');

  assert.equal(await page.locator('#panel-subscriptions,[data-view="subscriptions"],[data-mobile-target="subscriptions"]').count(),0);
  await go('ledger');
  await page.locator('#balance-rows input').first().waitFor();
  const amounts=page.locator('#balance-rows label input');
  const localBalance=process.env.DAYNEST_LOCAL_BALANCE==='1';
  const savedBalance=()=>page.waitForFunction(local=>document.querySelector('#balance-state').textContent===(local?'仅存本机':'已保存'),localBalance,{timeout:5000});
  await page.screenshot({path:path.join(out,'balance-empty.png')});
  await page.click('#balance-prev');
  await amounts.first().fill('1200.30');
  await amounts.nth(1).fill('0');
  await page.click('#balance-save');
  await savedBalance();
  await page.click('#balance-today');
  assert.equal(await amounts.first().inputValue(),'1200.30');
  await amounts.nth(1).fill('99.70');
  assert.match(await page.innerText('#balance-total'),/1,300.00/);
  await page.click('#balance-save');
  await savedBalance();
  await page.screenshot({path:path.join(out,'balance-saved.png')});
  await page.click('#mobile-page-action');
  await contained(page.locator('#balance-history'),'balance history');
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#balance-history').waitFor({state:'hidden'});
  await amounts.first().fill('1200.31');
  await page.click('#balance-save'); await savedBalance();
  assert.equal(await page.locator('#balance-days button').count(),2);
  assert.match(await page.innerText('#balance-total'),/1,300.01/);
  if(localBalance)assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('daynest.balances.v1.')).length),1);
  pass('daily_balance_carry_total_history_back');
  await go('dashboard');
  assert(await page.locator('#panel-dashboard #daily-trigger').isVisible());
  assert.equal(await page.locator('.topbar #daily-trigger').count(),0);
  await page.click('#daily-trigger'); await page.locator('#daily-dialog[open]').waitFor();
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  assert(!await page.locator('#daily-dialog').isVisible());
  await go('calendar');
  assert.equal(await page.locator('#panel-calendar #daily-trigger').count(),0);
  pass('daily_card_is_accessible_from_home');
  await page.evaluate(() => window.scrollTo(0, 0));
  await setCalendarView('month');
  const monthGrid = await page.locator('.calendar-month-grid').boundingBox();
  const tabs = await page.locator('#mobile-tabs').boundingBox();
  assert(monthGrid.height <= 360 && monthGrid.y + monthGrid.height <= tabs.y, 'complete month should fit above the mobile tabs');
  assert.equal(await page.locator('.calendar-main-card > .calendar-toolbar').count(), 1);
  assert(Math.abs(tabs.width-tabbar.width)<1 && Math.abs(tabs.x-tabbar.x)<1,'calendar uses the standard bottom bar');
  assert((await page.locator('#calendar-create').boundingBox()).y < monthGrid.y,'create belongs in the header');
  assert(await page.locator('#calendar-view-options [data-calendar-view=agenda]').isVisible());
  await page.click('#calendar-fold');
  await page.waitForFunction(()=>document.querySelector('#panel-calendar').classList.contains('week-strip'));
  assert.equal(await page.locator('.calendar-day-cell:visible').count(),7);
  await page.locator('#calendar-weather').waitFor({timeout:3000});
  assert.match(await page.innerText('#calendar-weather'), /19°/);
  await page.screenshot({path:path.join(out,'calendar-folded.png')});
  await page.click('#calendar-weather');
  assert.match(await page.innerText('#weather-title'), /光明区/);
  await page.click('.weather-dialog [data-close]');
  await page.click('#calendar-fold');
  await page.waitForFunction(()=>!document.querySelector('#panel-calendar').classList.contains('week-strip'));
  assert(await page.locator('.calendar-day-cell:visible').count() >= 28);
  const box = await page.locator('#calendar-canvas').boundingBox();
  const x = box.x + box.width/2, y = box.y + box.height - 22;
  await page.mouse.move(x,y); await page.mouse.down();
  await page.mouse.move(x,y-90,{steps:6});
  await page.waitForFunction(h => document.querySelector('#calendar-canvas').clientHeight < h-40,box.height);
  assert((await page.locator('#calendar-canvas').boundingBox()).height > 85);
  await page.mouse.move(x,box.y+20,{steps:6}); await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#panel-calendar').classList.contains('week-strip'));
  assert.equal(await page.locator('.calendar-day-cell:visible').count(),7);
  assert(await page.locator('.calendar-day-cell.selected').isVisible());
  await page.mouse.move(x,box.y+22); await page.mouse.down();
  await page.mouse.move(x,y,{steps:12}); await page.mouse.up();
  await page.waitForFunction(()=>!document.querySelector('#panel-calendar').classList.contains('week-strip'));
  const touch = await page.context().newCDPSession(page);
  const sendTouch = (type, y) => touch.send('Input.dispatchTouchEvent',{type,touchPoints:y ? [{x,y}] : []});
  await sendTouch('touchStart',y);
  for (let i=1;i<=10;i++) await sendTouch('touchMove',y-20*i);
  await sendTouch('touchEnd');
  await page.waitForFunction(()=>document.querySelector('#panel-calendar').classList.contains('week-strip'),null,{timeout:2500});
  await sendTouch('touchStart',box.y+25);
  for (let i=1;i<=10;i++) await sendTouch('touchMove',box.y+25+20*i);
  await sendTouch('touchEnd');
  await page.waitForFunction(()=>!document.querySelector('#panel-calendar').classList.contains('week-strip'),null,{timeout:2500});
  await touch.detach();
  pass('calendar_drag_tracks_mouse_and_touch_and_snaps_in_both_directions');
  await page.click('#calendar-phone-search');
  assert(await page.locator('#calendar-find-input').evaluate(input=>input === document.activeElement));
  assert(await page.isHidden('#calendar-tools-dialog'));
  await page.click('#calendar-find-close');
  const weekday = await page.locator('#calendar-weekdays span').first().boundingBox();
  const cell = await page.locator('.calendar-month-grid button').first().boundingBox();
  assert(Math.abs(weekday.x - cell.x) < 1 && Math.abs(weekday.width - cell.width) < 1, 'weekday headings align with the date columns');
  await page.screenshot({path:path.join(out,'calendar-integrated-month.png')}); pass('calendar_complete_month_fits_first_screen');
  await page.evaluate(() => document.getElementById('theme-toggle').click());
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.waitForTimeout(300);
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
  assert(await page.isHidden('#calendar-today'));
  const today = await page.evaluate(() => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date()));
  await page.click('#calendar-date-open');
  await page.fill('#calendar-jump', today);
  await page.locator('#calendar-date-form button[type=submit]').click();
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
  assert(await page.isHidden('#calendar-search'));
  await page.click('#calendar-tools-done');
  await page.click('#calendar-phone-search');
  await page.fill('#calendar-find-input','没有这个安排');
  assert.equal(await page.innerText('#calendar-find-count'),'没有匹配的日程');
  await page.fill('#calendar-find-input','fixture');
  assert.equal(await page.locator('#calendar-find-results button').count(),1);
  await page.screenshot({path:path.join(out,'calendar-find.png')});
  await page.click('#calendar-find-results button');
  await page.locator('#calendar-event-dialog[open]').waitFor();
  assert.equal(await page.inputValue('#calendar-event-title'),'Calendar timeline fixture');
  await page.click('#calendar-dialog-close');
  assert.equal(await page.inputValue('#calendar-source'),'event');
  await go('dashboard');
  await openRecordSearch();
  await page.fill('#content-search-input', 'Calendar timeline fixture');
  await page.locator('#content-search-results').getByRole('button', { name: /Calendar timeline fixture/ }).tap();
  await page.getByRole('button',{name:/Calendar timeline fixture/}).first().waitFor();
  assert.equal(await page.locator('#calendar-filter-open').getAttribute('data-filtered'), 'false');
  pass('calendar_search_opens_event_separately_from_filters_and_record_search_reveals_result');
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
  assert.equal(await page.locator('#vocab-spelling-mode').count(),0);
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
  assert(await page.locator('#vocab-term').isVisible());
  pass('vocabulary_book_sheet_flashcard_choice_and_lookup_preserve_progress');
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
  assert.equal(await page.locator('#classic-notes,#classic-save-notes').count(),0);
  await page.click('#classic-favorite');
  await page.locator('#classic-favorite[aria-pressed=true]').waitFor();
  await page.click('#classic-reader-close');
  await page.click('.classic-sources [data-source=favorites]');
  await page.locator('#classics-grid [data-classic-open]').first().waitFor();
  await page.click('.classic-sources [data-source="remote"]');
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
  assert.equal(await page.locator('[data-mobile-target=fitness]').count(),0);
  await page.click('#mobile-tabs [data-mobile-view=dashboard]');
  await go('calendar');
  await page.evaluate(date=>window.dispatchEvent(new CustomEvent('daynest:calendar-date',{detail:{date,reveal:true}})),fitnessDay);
  await page.locator('#calendar-day-agenda').getByText('手动打卡 · 未填写运动时长').waitFor();
  assert.equal(await page.locator('[data-calendar-fitness]').count(),0);
  pass('retired_fitness_routes_to_today_and_keeps_calendar_history');
  await go('daily-checkins');
  await page.locator('#dci-today-count').getByText('0 / 0').waitFor();
  await page.click('#mobile-page-action');
  await page.locator('#dci-editor').evaluate(d=>Promise.allSettled(d.getAnimations().map(a=>a.finished)));
  await contained(page.locator('#dci-editor'),'daily check-in editor');
  await page.fill('#dci-name','读书 10 分钟');
  await page.fill('#dci-description','读任意一本书');
  await page.click('#dci-save');
  const habit=page.locator('.dc-task').filter({hasText:'读书 10 分钟'});
  await habit.getByRole('button',{name:'成功：读书 10 分钟'}).click();
  await page.locator('#dci-today-count').getByText('1 / 1').waitFor();
  await habit.getByRole('button',{name:'读书 10 分钟',exact:true}).click();
  await page.locator('#dci-month-summary strong').getByText('100%',{exact:true}).waitFor();
  await page.locator('#dci-calendar button.is-today').click();
  await page.click('#dci-day-fail');
  await page.locator('#dci-calendar .is-today.is-failed').waitFor();
  await page.locator('#dci-month-summary strong').getByText('0%',{exact:true}).waitFor();
  await page.click('#dci-calendar .is-today');
  await page.click('#dci-day-clear');
  await page.locator('#dci-month-summary strong').getByText('—',{exact:true}).waitFor();
  await page.click('button[data-dc-view=today]');
  await habit.getByRole('button',{name:'失败：读书 10 分钟'}).click();
  await habit.getByRole('button',{name:'撤销失败：读书 10 分钟'}).waitFor();
  await habit.getByRole('button',{name:'成功：读书 10 分钟'}).click();
  await habit.getByRole('button',{name:'撤销成功：读书 10 分钟'}).waitFor();
  await page.click('#mobile-habit-manage');
  await page.getByRole('button',{name:'编辑：读书 10 分钟'}).click();
  await page.fill('#dci-name','晚间阅读');
  await page.click('#dci-save');
  const updatedHabit=page.locator('.dc-task').filter({hasText:'晚间阅读'});
  await page.click('#mobile-habit-manage');
  await page.getByRole('button',{name:'编辑：晚间阅读'}).click();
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
  await page.getByRole('button',{name:'成功：写日记'}).click();
  await page.locator('#dci-celebration').getByText('写日记 · 连续 3 天').waitFor();
  assert(await page.locator('#dci-filter-bar').isHidden());
  await page.waitForTimeout(250);
  await page.screenshot({path:path.join(out,'daily-checkins-today.png')});
  await page.getByRole('button',{name:'写日记',exact:true}).click();
  await page.locator('#dci-stats').getByText('最长连续').waitFor();
  assert.equal(await page.locator('#dci-milestones,#dci-next-stage').count(),0);
  await page.screenshot({path:path.join(out,'daily-checkins-month.png')});
  await page.click('button[data-dc-view=today]');
  await page.getByRole('button',{name:'撤销成功：写日记'}).click();
  await page.getByRole('button',{name:'成功：写日记'}).click();
  await page.getByRole('button',{name:'撤销成功：写日记'}).waitFor();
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
  assert.equal(await page.locator('#panel-all [data-mobile-target=explore]').count(),0);
  await page.evaluate(() => window.__nativeEvents.backButton({canGoBack:true}));
  await page.locator('#panel-timeline.active').waitFor();
  pass('retired_keepsakes_link_redirects_to_life_timeline');
  assert(await page.locator('#trail-visited').isVisible());
  await contained(page.locator('#walk-here'),'main footprint action');
  // Exercise the shared web record editors separately from the native journal.
  await page.locator('.atlas-book').evaluate(node=>node.classList.remove('atlas-book'));
  await page.locator('#trail-open-checkins').click();
  assert(await page.locator('#trail-checkins-pane').isVisible());
  assert(!(await page.locator('#trail-place-search').isVisible()));
  assert.equal(await page.locator('dialog[open]').count(),0);
  await contained(page.locator('#trail-quick-checkin'),'main footprint action');
  await page.locator('#trail-checkins-pane .trail-empty').waitFor();
  await page.waitForFunction(()=>document.querySelector('#mobile-tabs svg use')?.getBBox().width>0);
  assert.equal(await page.locator('#trail-count-places').textContent(),'0');
  await page.screenshot({path:path.join(out,'timeline-atlas-empty.png')});
  await page.click('#trail-add-checkin');
  await contained(page.locator('#trail-checkin-dialog'),'check-in form');
  await page.fill('#trail-checkin-name','东湖绿道');
  await page.fill('#trail-checkin-city','武汉');
  await page.fill('#trail-checkin-date','2026-01-02');
  await page.fill('#trail-checkin-notes','沿湖骑车');
  await page.click('#trail-checkin-pin > summary');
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
  assert.equal(await place.locator('li').count(),2);
  await page.click('#trail-checkins-pane .trail-place-filter > summary');
  await page.fill('#trail-place-search','没有匹配');
  assert.equal(await page.locator('.trail-place-card').count(),0);
  await page.click('#trail-checkins-pane .trail-place-filter > summary');
  await page.click('#trail-checkins-pane .trail-reset');
  assert.equal(await page.locator('.trail-place-card').count(),1);
  await page.click('#trail-checkins-pane .trail-place-filter > summary');
  await page.fill('#trail-place-search','武汉');
  if (!await place.evaluate(node=>node.open)) await place.locator('summary').click();
  const visit=place.locator('li').filter({hasText:'2026-02-03'});
  await visit.locator('[data-visit-more]').click();
  await page.locator('#trail-visit-actions [data-record-edit]').click();
  await page.fill('#trail-checkin-notes','沿湖散步');
  await page.click('#trail-checkin-pin > summary');
  await page.fill('#trail-checkin-coordinates','https://uri.amap.com/marker?position=114.4%2C30.6&coordinate=wgs84');
  await page.click('#trail-checkin-save');
  await visit.getByText('沿湖散步').waitFor();
  assert.match(await place.getByRole('link').getAttribute('href'),/coordinate=wgs84/);
  await page.evaluate(()=>{const confirm=window.confirm;window.confirm=()=>{window.confirm=confirm;return true;}});
  await visit.locator('[data-visit-more]').click();
  await page.locator('#trail-visit-actions [data-record-delete]').click();
  await visit.waitFor({state:'detached'});
  assert.equal(await place.locator('li').count(),1);
  await page.click('#trail-quick-checkin');
  const quickVisit=page.locator('#quick-visit-dialog');
  await quickVisit.locator('[data-quick-name]').waitFor();
  assert.equal(await quickVisit.locator('input[name=place]').inputValue(),'定位测试地点');
  await quickVisit.locator('button[type=submit]').click();
  const located=page.locator('.trail-place-card').filter({hasText:'定位测试地点'});
  await located.waitFor();
  assert.match(await located.locator('[data-place-map]').getAttribute('href'),/position=114.4%2C30.58/);
  await located.locator('[data-visit-more]').click();
  await page.locator('#trail-visit-actions [data-record-edit]').click();
  await page.fill('#trail-checkin-notes','打卡后补记');
  await page.click('#trail-checkin-save');
  await located.getByText('打卡后补记').waitFor();
  assert.equal(await page.locator('#trail-count-places').textContent(),'2');
  assert.equal(await page.locator('#trail-count-visits').textContent(),'2');
  pass('timeline_current_location_checkin_and_later_notes');
  await page.screenshot({path:path.join(out,'timeline-checkin-places.png')});
  await page.click('#trail-open-history');
  await page.fill('#trail-month','2026-01');
  await page.click('#trail-prev-month');
  assert.equal(await page.inputValue('#trail-month'),'2025-12');
  await page.click('#trail-next-month');
  assert.equal(await page.inputValue('#trail-month'),'2026-01');
  await page.selectOption('#trail-kind','checkin');
  await page.locator('#trail-list [data-trail-visit]').filter({hasText:'东湖绿道'}).click();
  await place.getByText('沿湖骑车').waitFor();
  pass('timeline_checkin_groups_revisits_across_months_and_amap_marker');
  await page.locator('#mall-open').click();
  await page.locator('#trail-mall-slot').waitFor();
  assert(!(await page.locator('#trail-checkins-pane').isVisible()));
  assert.equal(await page.locator('dialog[open]').count(),0);
  await page.locator('#trail-mall-slot .mall-empty').waitFor();
  assert.equal(await page.locator('#trail-atlas-title').textContent(),'商场足迹');
  assert.equal(await page.locator('#trail-count-places').textContent(),'0');
  const savedLocate = await page.evaluateHandle(() => window.DaynestCheckinMap.locate);
  await page.evaluate(() => { window.DaynestCheckinMap.locate = async () => ({lat:30.58,lng:114.40,coordinate:'wgs84'}); });
  let addressQueries = 0;
  const reverseURL = 'https://photon.komoot.io/reverse?**';
  await page.route(reverseURL, route => {
    addressQueries++;
    return route.fulfill({json:{features:[{properties:{name:'测试广场',street:'东湖路',city:'武汉市'}}]},headers:{'access-control-allow-origin':'*'}});
  });
  await page.locator('#trail-quick-checkin').click();
  await quickVisit.getByRole('button',{name:'联网查询地址'}).waitFor();
  assert.equal(addressQueries,0,'The third-party lookup requires an explicit tap');
  await quickVisit.getByRole('button',{name:'联网查询地址'}).click();
  await quickVisit.getByText('武汉市 东湖路',{exact:true}).waitFor();
  assert.equal(await quickVisit.locator('input[name=place]').inputValue(),'测试广场');
  await quickVisit.locator('[data-quick-close]').click();
  await quickVisit.waitFor({state:'hidden'});
  await savedLocate.evaluate(locate => { window.DaynestCheckinMap.locate = locate; });
  await savedLocate.dispose();
  await page.unroute(reverseURL);
  pass('footprint_address_lookup_requires_a_tap_and_prefills_name');
  await page.locator('#trail-quick-checkin').click();
  await quickVisit.locator('input[name=place]').fill('');
  await quickVisit.locator('button[type=submit]').click();
  const mall=page.locator('.mall-list-item').filter({hasText:'待命名商场'});
  await mall.waitFor();
  assert.equal(await mall.locator('summary strong').textContent(),'待命名商场');
  assert.match(await mall.locator('a').getAttribute('href'),/position=114.4%2C30.58/);
  await mall.locator('[data-mall-visit-more]').click();
  await page.locator('#trail-visit-actions [data-record-edit]').click();
  await page.locator('#mall-dialog input[name=mallName]').fill('测试购物中心');
  await page.locator('#mall-dialog textarea[name=notes]').fill('商场打卡后补记');
  await page.locator('[data-mall-save]').click();
  const editedMall=page.locator('.mall-list-item').filter({hasText:'测试购物中心'});
  await editedMall.waitFor();
  if (!await editedMall.evaluate(node=>node.open)) await editedMall.locator('summary').click();
  await editedMall.getByText('商场打卡后补记').waitFor();
  await page.locator('#mall-dialog').waitFor({state:'hidden'});
  assert.equal(await page.locator('#trail-count-visits').textContent(),'1');
  await page.screenshot({path:path.join(out,'timeline-mall-inline.png')});
  await page.locator('#mall-open').press('ArrowLeft');
  assert(await page.locator('#trail-checkins-pane').isVisible());
  pass('mall_current_location_checkin_and_later_notes');
  const memo = await fetch(origin+'/api/v1/memos', {method:'POST',headers:{Authorization:'Bearer '+account.token,'Content-Type':'application/json'},body:JSON.stringify({title:'足迹时间线测试',content:'日常记录'})});
  assert(memo.ok,'timeline memo fixture created');
  await page.locator('#trail-open-history').click();
  await page.locator('#trail-month').fill(moodDate.slice(0,7));
  await page.locator('#trail-kind').selectOption('');
  const combined = page.locator('#trail-list');
  await combined.getByText('足迹时间线测试',{exact:true}).waitFor();
  await combined.getByRole('button',{name:/定位测试地点/}).waitFor();
  await combined.getByRole('button',{name:/测试购物中心/}).waitFor();
  await page.screenshot({path:path.join(out,'timeline-unified.png')});
  await combined.getByRole('button',{name:/测试购物中心/}).click();
  assert(await editedMall.getByText('商场打卡后补记').isVisible());
  pass('footprint_combines_server_activity_and_device_malls_by_day');
  await page.evaluate(() => { location.hash = 'care'; });
  await page.waitForFunction(() => location.hash === '#dashboard' && document.body.dataset.mobileView === 'dashboard');
  assert.equal(await page.locator('#panel-care,[data-view=care],#calendar-source option[value=care]').count(),0);
  await page.click('[data-mobile-view=all]');
  assert.equal(await page.locator('#panel-all [data-mobile-target=care]').count(),0);
  await page.click('#mobile-tabs [data-mobile-view=dashboard]');
  pass('retired_care_entry_and_calendar_source_removed');

  await go('dashboard'); await page.click('#mobile-profile-open');
  await page.click('[data-profile-action=connection]');
  await page.locator('#mobile-connection[open]').waitFor();
  assert(!(await page.locator('#mobile-compat-app').isVisible()));
  await page.click('#mobile-connection-details > summary');
  assert(await page.locator('#mobile-compat-app').isVisible());
  await page.click('#mobile-open-diagnostics');
  await page.locator('#dg-dialog[open]').waitFor();
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#dg-dialog[open]').waitFor({ state: 'detached' });
  assert(await page.locator('#mobile-connection').isVisible());
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#mobile-connection').waitFor({state:'hidden'});
  assert(await page.locator('#mobile-profile').isVisible());
  pass('connection_diagnostics_are_available_on_demand_and_back_restores_profile');
  await page.click('[data-profile-action=theme]');
  assert.equal(await page.locator('[data-profile-action=theme]').getAttribute('aria-checked'),'true');
  await page.screenshot({ path: path.join(out, 'profile-dark.png'), animations: 'disabled' });
  await page.click('[data-profile-close]');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await go('timeline');
  await page.locator('#trail-open-history').click();
  await contained(page.locator('.trail-atlas'), 'dark footprint banner');
  await page.locator('.trail-day').first().waitFor();
  await page.screenshot({path:path.join(out,'timeline-atlas-dark.png')});
  await go('dashboard');
  await page.click('[data-mobile-view=all]');
  await contained(page.locator('[data-mobile-target=daily-checkins]'), 'first function in dark mode');
  await page.screenshot({ path: path.join(out, 'functions-dark.png') }); pass('dark_mode_function_list');
  assert.equal(await page.locator('#panel-all [data-mobile-action]').count(), 0);
  await page.click('#mobile-tabs [data-mobile-view=dashboard]');
  await page.setViewportSize({ width: 800, height: 390 }); await go('dashboard');
  assert(await page.locator('#mobile-menu').isVisible()); await page.click('#mobile-menu');
  await contained(page.locator('[data-mobile-target=daily-checkins]'), 'first landscape function');
  await contained(page.locator('#mobile-tabs'), 'landscape bottom navigation');
  await page.evaluate(() => window.__nativeEvents.backButton({ canGoBack: true }));
  await page.locator('#panel-dashboard.active').waitFor();
  pass('landscape_keeps_function_navigation_reachable');
  await page.setViewportSize({ width: 360, height: 800 }); await page.click('#mobile-profile-open'); await page.click('[data-profile-action=logout]');
  await page.waitForFunction(() => document.getElementById('mobile-tabs').hidden && !document.getElementById('panel-all').getClientRects().length);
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
