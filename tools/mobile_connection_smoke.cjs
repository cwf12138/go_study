const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const core = fs.readFileSync('mobile/src/core.js', 'utf8');
const client = fs.readFileSync('mobile/src/mobile-client.js', 'utf8').replace('export function boot', 'function boot') + `
  window.testBoot=boot;
  // Auth presentation is covered by the WebView test. Track the bridge's connection state here.
  installMobileAuth=actions=>{
    window.testAuthActions=actions;
    return { back: () => false, connection(phase, message, canReadOffline) {
      Object.assign(document.getElementById('auth-view').dataset, {phase, canReadOffline});
    } };
  };
`;
const key = 'daynest.mobile.connection.v1', origin = 'http://192.168.1.10:8080';
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
class Event {
  constructor(type, options = {}) { this.type = type; this.cancelable = options.cancelable; this.defaultPrevented = false; }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
}
class Headers {
  constructor(value = {}) { this.map = new Map(value instanceof Headers ? value.map : Object.entries(value)); }
  get(name) { return this.map.get(name) || null; }
  *[Symbol.iterator]() { yield* this.map; }
}
class Response {
  constructor(body, options = {}) { this.body = body; this.status = options.status || 200; this.ok = this.status >= 200 && this.status < 300; }
  async json() { return JSON.parse(this.body); }
}
function harness(saved, existingToken = '', defaultServer = '', primaryMarker) {
  const nodes = new Map(), events = {}, appEvents = {}, requests = [], files = [], scripts = [], store = new Map();
  if (saved !== undefined) store.set(key, saved);
  if (existingToken) store.set('studyflow.token', existingToken);
  if (primaryMarker) store.set('daynest.mobile.primary-server.v1', primaryMarker);
  let reloads = 0, minimized = 0, backs = 0, answer, failStorage = false, confirm = true, scriptFailure = false;
  class Node {
    constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.events = {}; this.dataset = {}; this.value = ''; this.checked = false; this.open = false; this.hidden = false; this.disabled = false; this.textContent = ''; this.classList = new Set(); this.classList.contains = this.classList.has.bind(this.classList); }
    set innerHTML(html) { for (const [, id] of html.matchAll(/id="([^"]+)"/g)) nodes.set(id, new Node()); }
    setAttribute() {}
    addEventListener(type, handler) { (this.events[type] ||= []).push(handler); }
    dispatchEvent(event) { for (const handler of this.events[event.type] || []) handler(event); return !event.defaultPrevented; }
    async fire(type) { for (const handler of this.events[type] || []) await handler(new Event(type, { cancelable: true })); }
    append(node) { if (node.id) nodes.set(node.id, node); if (node.tagName === 'SCRIPT') { scripts.push(node.src); queueMicrotask(() => scriptFailure ? node.onerror() : node.onload()); } }
    prepend(node) { nodes.set('server-bar', node); }
    showModal() { this.open = true; }
    close() { if (this.open) { this.open = false; this.dispatchEvent(new Event('close')); } }
  }
  const body = new Node('body'), workspace = new Node(), placeholders = ['/static/ui-core.js', '/static/app.js'].map(src => ({ dataset: { mobileSrc: src } }));
  nodes.set('auth-view', new Node());
  nodes.set('auth-reconnect', { click() { nodes.set('session-retried', true); } });
  nodes.set('app-sync-retry', { click() { nodes.set('refreshed', true); } });
  const document = {
    body, createElement: tag => new Node(tag), getElementById: id => nodes.get(id),
    addEventListener: (type, handler) => { (events[type] ||= []).push(handler); },
    querySelector: selector => selector === '.workspace' ? workspace : null,
    querySelectorAll: selector => selector === 'script[data-mobile-src]' ? placeholders : selector === 'dialog[open]' ? [...nodes.values()].filter(n => n.tagName === 'DIALOG' && n.open) : []
  };
  const location = { href: 'https://localhost/', origin: 'https://localhost', reload() { reloads++; } };
  const window = { location, fetch: async () => new Response('{}'), addEventListener() {}, dispatchEvent() {}, confirm: () => confirm };
  const Http = { async request(options) { requests.push(options); if (answer) return answer(options); return { status: 200, data: { data: { application: 'daynest', mobile_protocol: 1, requires_secure_secret: false, ai_requires_loopback: true } }, headers: {}, url: options.url }; } };
  const Files = { async setSession(value) { files.push(['session', value]); }, async configure(value) { files.push(['configure', value]); } };
  const App = { async addListener(type, handler) { appEvents[type] = handler; }, minimizeApp() { minimized++; } };
  const ctx = vm.createContext({ window, document, location, console, URL, Request: class {}, Headers, Response, Event, DOMException, AbortController, queueMicrotask,
    localStorage: { getItem: k => store.get(k) || null, setItem(k, value) { if (failStorage) throw Error('存储空间不足'); store.set(k, value); }, removeItem: k => store.delete(k) },
    history: { replaceState() {}, back() { backs++; } }, MutationObserver: class { observe() {} }
  });
  vm.runInContext(core, ctx); vm.runInContext(client, ctx); window.testBoot({ Http, Files, App, defaultServer, appVersion: '0.9.1' });
  return { nodes, store, requests, files, scripts, appEvents,
    init: async () => { for (const handler of events.DOMContentLoaded) await handler(); await settle(); },
    submit: () => nodes.get('mobile-form').fire('submit'),
    fetch: input => window.fetch(input),
    openOffline: () => window.testAuthActions.offline(),
    server: (value, ack = true) => { nodes.get('mobile-server').value = value; nodes.get('mobile-consent').checked = ack; },
    get reloads() { return reloads; }, get minimized() { return minimized; }, get backs() { return backs; },
    set answer(value) { answer = value; }, set failStorage(value) { failStorage = value; }, set confirm(value) { confirm = value; }, set scriptFailure(value) { scriptFailure = value; }
  };
}
(async () => {
  const cloudOrigin = require('../mobile/app-config.json').defaultServer;
  const cloud = harness(undefined, 'unassigned-token', cloudOrigin); await cloud.init();
  assert.equal(cloud.scripts.length, 2); assert(!cloud.nodes.get('mobile-connection').open);
  assert.equal(cloud.nodes.get('auth-view').dataset.phase, 'ready');
  assert.equal(cloud.store.get('studyflow.token'), undefined);
  assert.equal(JSON.parse(cloud.store.get(key)).server, cloudOrigin);
  assert(cloud.requests.every(request => request.url.startsWith(cloudOrigin + '/')));
  assert.equal(cloud.nodes.get('mobile-compat-app').textContent, '0.9.1');
  assert.equal(cloud.nodes.get('mobile-compat-build').textContent, '未提供');
  assert.equal(cloud.nodes.get('mobile-compat-protocol').textContent, 'App 1 · 服务 1');
  assert.equal(cloud.nodes.get('mobile-compat-origin').textContent, cloudOrigin);
  for (const [protocol, expected] of [[2, /安装支持该协议的新版 Daynest App/], [0, /更新 Go 服务/]]) {
    const mismatch = harness(JSON.stringify({ server: cloudOrigin, httpAcknowledged: false }), 'retained-session', cloudOrigin);
    mismatch.answer = () => ({ status: 200, data: { data: {
      application: 'daynest', mobile_protocol: protocol, requires_secure_secret: false,
      build: { version: 'daynest-fixture-v2' },
    } } });
    await mismatch.init();
    assert.match(mismatch.nodes.get('mobile-state').textContent, expected);
    assert.equal(mismatch.nodes.get('mobile-compat-build').textContent, 'daynest-fixture-v2');
    assert.equal(mismatch.nodes.get('mobile-compat-protocol').textContent, `App 1 · 服务 ${protocol}`);
    assert.equal(mismatch.store.get('studyflow.token'), 'retained-session');
    assert.equal(mismatch.scripts.length, 0, 'incompatible server must not launch the authenticated UI');
    assert.equal(mismatch.files.length, 0, 'compatibility failure must not change the native session');
  }
  const noEndpoint = harness(JSON.stringify({ server: cloudOrigin, httpAcknowledged: false }));
  noEndpoint.answer = () => ({ status: 404, data: '<html>other service</html>' });
  await noEndpoint.init();
  assert.match(noEndpoint.nodes.get('mobile-state').textContent, /没有提供 Daynest 移动接口/);
  assert.equal(noEndpoint.nodes.get('mobile-compat-build').textContent, '未读取');
  const migrated = harness(JSON.stringify({server:origin,httpAcknowledged:true}), 'old-local-server-token', cloudOrigin);
  migrated.store.set('keep-local-draft', 'original writing'); await migrated.init();
  assert.equal(migrated.store.get('studyflow.token'), undefined);
  assert.equal(migrated.store.get('keep-local-draft'), 'original writing');
  assert.equal(JSON.parse(migrated.store.get(key)).server, cloudOrigin);
  const cloudRestore = harness(JSON.stringify({server:cloudOrigin,httpAcknowledged:false}), 'cloud-session', cloudOrigin); await cloudRestore.init();
  assert.equal(cloudRestore.store.get('studyflow.token'), 'cloud-session');
  const chosenServer = harness(JSON.stringify({server:origin,httpAcknowledged:true}), 'chosen-session', cloudOrigin, cloudOrigin); await chosenServer.init();
  assert.equal(chosenServer.store.get('studyflow.token'), 'chosen-session');
  assert.equal(chosenServer.files.find(call=>call[0]==='configure')[1].server, origin);
  const disconnected = harness(JSON.stringify({server:origin,httpAcknowledged:true}), 'disconnected-session');
  disconnected.answer = () => { throw Error('fixture offline'); };
  await disconnected.init();
  assert.equal(disconnected.nodes.get('auth-view').dataset.phase, 'offline');
  assert.equal(disconnected.nodes.get('auth-view').dataset.canReadOffline, true);
  const probes = disconnected.requests.length;
  disconnected.openOffline();
  assert(disconnected.nodes.get('mobile-offline-reader').open);
  const frame = disconnected.nodes.get('mobile-offline-frame');
  const offlineAgenda = '/static/offline-reader.html?server=' + encodeURIComponent(origin) + '#agenda';
  assert.equal(frame.src, offlineAgenda);
  disconnected.openOffline();
  assert.equal(frame.src, offlineAgenda, 'an already-open offline reader must not reload');
  assert.equal(disconnected.requests.length, probes, 'opening the offline reader must not send a request');
  const h = harness('{bad JSON', 'orphaned-token'); await h.init();
  assert(h.nodes.get('mobile-connection').open); assert.equal(h.scripts.length, 0); assert.match(h.nodes.get('mobile-state').textContent, /已忽略/);
  h.appEvents.backButton({ canGoBack: false }); assert(!h.nodes.get('mobile-connection').open, 'setup returns to the connection recovery screen');
  assert.equal(h.nodes.get('auth-view').dataset.phase, 'offline');
  h.appEvents.backButton({ canGoBack: false }); assert.equal(h.minimized, 1);
  h.server('http://localhost:8080'); await h.submit(); assert.equal(h.requests.length, 0);
  h.server(origin, false); await h.submit(); assert.equal(h.requests.length, 0); assert.match(h.nodes.get('mobile-state').textContent, /明文传输/);
  h.server(origin); h.answer = () => ({ status: 200, data: { data: { application: 'daynest', mobile_protocol: 1, requires_secure_secret: true } } });
  await h.submit(); assert.equal(h.scripts.length, 0); assert.equal(h.files.length, 0); assert.match(h.nodes.get('mobile-state').textContent, /公开开发密钥/);
  h.answer = null; await h.submit(); assert.equal(h.store.get('studyflow.token'), undefined); assert.equal(h.scripts.length, 2); assert(!h.nodes.get('mobile-connection').open);
  assert.equal(h.files[0][0], 'session'); assert.equal(h.files[0][1].token, '', 'clear orphaned token before selecting a server'); assert.equal(h.files[1][0], 'configure');
  assert(h.requests.every(r => !('Authorization' in r.headers)), 'compatibility probes must not forward login credentials');
  h.appEvents.backButton({ canGoBack: true }); assert.equal(h.backs, 1);
  h.appEvents.backButton({ canGoBack: false }); assert.equal(h.minimized, 2);

  const restore = harness(JSON.stringify({ server: origin, httpAcknowledged: true }), 'same-server-token'); await restore.init();
  assert.equal(restore.scripts.length, 2); assert.equal(restore.store.get('studyflow.token'), 'same-server-token');
  const validProbe = { status: 200, data: { data: { application: 'daynest', mobile_protocol: 1, requires_secure_secret: false } } };
  let finishRead;
  restore.answer = options => options.url.endsWith('/mobile-info') ? validProbe : new Promise(resolve => { finishRead = resolve; });
  const pendingRead = restore.fetch('/api/v1/calendar');
  await restore.submit();
  finishRead({ status: 200, data: { data: [] } });
  assert.equal((await pendingRead).ok, true, 'same-server verification must not invalidate a pending API result');
  restore.answer = null;
  await restore.nodes.get('server-bar').fire('click'); restore.server('http://192.168.1.11:8080'); restore.confirm = false; await restore.submit();
  assert.equal(restore.files.filter(f => f[0] === 'configure').length, 1); assert.equal(restore.store.get('studyflow.token'), 'same-server-token'); assert.equal(restore.reloads, 0);
  restore.confirm = true; await restore.submit(); assert.equal(restore.store.get('studyflow.token'), undefined); assert.equal(restore.reloads, 1); assert.equal(JSON.parse(restore.store.get(key)).server, 'http://192.168.1.11:8080');

  const offline = harness(JSON.stringify({ server: origin, httpAcknowledged: true }), 'retain-token'); offline.answer = () => { throw Error('无法连接电脑'); }; await offline.init();
  assert.equal(offline.scripts.length, 0); assert.equal(offline.store.get('studyflow.token'), 'retain-token'); assert.match(offline.nodes.get('mobile-state').textContent, /无法连接电脑/);
  assert.equal(offline.nodes.get('auth-view').dataset.phase, 'offline'); assert(!offline.nodes.get('mobile-connection').open);
  const probeCount=offline.requests.length;
  assert.equal(offline.nodes.get('mobile-offline').disabled,false);await offline.nodes.get('mobile-offline').fire('click');
  assert(offline.nodes.get('mobile-offline-reader').open);assert.equal(offline.scripts.length,0);assert.equal(offline.requests.length,probeCount);
  assert.equal(offline.nodes.get('mobile-offline-frame').src,'/static/offline-reader.html?server='+encodeURIComponent(origin)+'#agenda');
  await offline.nodes.get('mobile-offline-close').fire('click');assert(!offline.nodes.get('mobile-offline-reader').open);assert.equal(offline.nodes.get('mobile-offline-frame').src,'about:blank');
  offline.answer = null; await offline.appEvents.appStateChange({ isActive: true }); assert.equal(offline.scripts.length, 2); assert.equal(offline.store.get('studyflow.token'), 'retain-token');
  offline.answer = () => { throw Error('offline'); }; await offline.appEvents.appStateChange({ isActive: true }); assert.match(offline.nodes.get('server-bar').textContent, /暂不可达/); assert.equal(offline.store.get('studyflow.token'), 'retain-token');
  let rejectOldProbe;
  offline.answer = () => new Promise((_, reject) => { rejectOldProbe = reject; });
  const oldProbe = offline.appEvents.appStateChange({ isActive: true });
  const whilePending = offline.requests.length;
  await offline.appEvents.appStateChange({ isActive: true });
  assert.equal(offline.requests.length, whilePending, 'foreground checks do not overlap');
  await offline.appEvents.appStateChange({ isActive: false });
  offline.answer = null;
  await offline.appEvents.appStateChange({ isActive: true });
  rejectOldProbe(Error('stale connection result'));
  await oldProbe; await settle();
  assert.equal(offline.nodes.get('server-bar').dataset.connectionState, 'online');
  assert.equal(offline.nodes.get('session-retried'), true, 'foreground reconnect retries the saved session before refreshing data');
  assert.equal(offline.nodes.get('refreshed'), undefined);
  offline.nodes.get('auth-view').classList.add('hidden');
  await offline.appEvents.appStateChange({ isActive: true });
  assert.equal(offline.nodes.get('refreshed'), true, 'foreground reconnect refreshes data after authentication');

  const storage = harness(JSON.stringify({ server: origin, httpAcknowledged: true }), 'first-server-token'); await storage.init();
  storage.nodes.get('auth-view').classList.add('hidden');
  await storage.nodes.get('server-bar').fire('click'); storage.server('http://192.168.1.12:8080'); storage.failStorage = true; await storage.submit();
  assert.equal(storage.store.get('studyflow.token'), undefined); assert(storage.nodes.get('mobile-close').hidden); assert.equal(storage.nodes.get('mobile-connect').textContent, '重新加载');
  const cancel = new Event('cancel', { cancelable: true }); assert.equal(storage.nodes.get('mobile-connection').dispatchEvent(cancel), false);
  storage.appEvents.backButton({ canGoBack: false }); assert.equal(storage.minimized, 1); await storage.submit(); assert.equal(storage.reloads, 1);

  const partial = harness(); await partial.init(); partial.scriptFailure = true; partial.server(origin); await partial.submit();
  assert.match(partial.nodes.get('mobile-state').textContent, /安装包资源不完整/); assert.equal(partial.nodes.get('auth-view').dataset.phase, 'offline'); await partial.submit(); assert.equal(partial.reloads, 1); assert.equal(partial.scripts.length, 1, 'partial script initialization must require a clean reload');
  console.log('Android connection flows passed: setup/back, consent, development-key refusal, orphaned-token clearing, same-server restore, confirmed switch, offline retry, storage failure, partial-script failure. Mocked native bridge/DOM; no device test.');
})().catch(error => { console.error(error); process.exitCode = 1; });
