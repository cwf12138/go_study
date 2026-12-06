(() => {
  'use strict';
  const form = document.getElementById('destinations-form');
  if (!form) return;
  const fields = document.getElementById('destinations-fields');
  const submit = document.getElementById('destinations-submit');
  const cancel = document.getElementById('destinations-cancel');
  const status = document.getElementById('destinations-status');
  const results = document.getElementById('destinations-results');
  let pending;

  function today() {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  }

  function busy(value) {
    fields.disabled = submit.disabled = value;
    cancel.hidden = !value;
    results.setAttribute('aria-busy', String(value));
  }

  function message(text, failed = false) {
    status.textContent = text;
    status.classList.toggle('destinations-error', failed);
  }

  function stop() {
    const request = pending;
    pending = undefined;
    request?.abort();
    busy(false);
  }

  function reset() {
    stop();
    form.reset();
    form.elements.date.value = today();
    results.replaceChildren();
    message('查询后，这里会显示推荐和网页来源。');
  }

  function text(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function render(data) {
    const searchedAt = new Date(data?.searched_at);
    if (!Number.isFinite(+searchedAt) || !Array.isArray(data?.places) || !data.places.length) throw Error('服务未返回带来源的推荐。');
    const cards = data.places.map(place => {
      if (!place || ![place.name, place.area, place.reason].every(value => typeof value === 'string' && value) ||
          !Array.isArray(place.sources) || !place.sources.length) throw Error('服务未返回完整的推荐或来源。');
      const card = document.createElement('article');
      card.className = 'destinations-card';
      card.append(text('p', place.area, 'destinations-area'), text('h4', place.name), text('p', place.reason));
      if (place.note) card.append(text('p', '出发前核对 · ' + place.note, 'destinations-note'));
      const sources = document.createElement('details');
      sources.append(text('summary', '查看网页来源'));
      const list = document.createElement('ul');
      for (const source of place.sources) {
        const link = new URL(source.url);
        if (link.protocol !== 'https:' || link.username || link.password || !source.title) throw Error('网页来源格式异常。');
        const row = document.createElement('li');
        const anchor = text('a', source.title);
        anchor.href = link.href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        row.append(anchor, text('small', [source.publisher || link.hostname, source.published].filter(Boolean).join(' · ')));
        list.append(row);
      }
      sources.append(list);
      card.append(sources);
      return card;
    });
    results.replaceChildren(...cards);
    message(`找到 ${cards.length} 个地点 · ${searchedAt.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })} 联网检索`);
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    const input = Object.fromEntries(new FormData(form));
    input.area = input.area.trim();
    if (!input.area) {
      message('请输入一个城市或地区。', true);
      form.elements.area.focus();
      return;
    }
    const request = new AbortController();
    pending = request;
    busy(true);
    results.replaceChildren();
    message('正在联网查找网页，并按你的安排整理推荐…');
    try {
      const data = await window.DaynestHTTP.json('/api/v1/destinations/recommend', {
        method: 'POST', body: input, signal: request.signal, timeoutMs: 62000, maxBytes: 96 * 1024,
      });
      if (pending === request) render(data);
    } catch (error) {
      if (pending !== request) return;
      const detail = error.status === 404 || error.status === 405
        ? '当前 Daynest 服务版本没有目的地推荐接口。请先更新服务端。'
        : error.kind === 'timeout' ? '联网查询超时，请稍后再试。' : error.message;
      message(detail || '暂时无法查询目的地，请稍后重试。', true);
    } finally {
      if (pending === request) stop();
    }
  });

  cancel.addEventListener('click', () => {
    stop();
    message('已取消查询。');
    submit.focus();
  });
  document.addEventListener('daynest:account-leaving', reset);
  reset();
})();
