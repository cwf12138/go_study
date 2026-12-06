const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
const dateTime = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

function bounds(now) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start: +start, end: +end };
}

export function classifyAgenda(calendar, now) {
  const { start, end } = bounds(now);
  const agenda = [
    ...(calendar?.events || []).map(item => ({ item, type: 'event', start: Date.parse(item.occurrence_start), end: Date.parse(item.occurrence_end), allDay: item.all_day })),
    ...(calendar?.plan_blocks || []).map(item => ({ item, type: 'plan', start: Date.parse(item.start_at), end: Date.parse(item.end_at), allDay: false })),
  ].filter(row => row.start < end && row.end > start && row.end > row.start)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);

  const upcoming = agenda.filter(row => row.allDay || row.end > now);
  const lead = upcoming.find(row => !row.allDay && row.start <= now) || upcoming.find(row => !row.allDay);
  return { agenda, upcoming, lead };
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

export function installMobileToday() {
  let agenda, current, expanded = false;
  function mount() {
    agenda = document.getElementById('today-agenda');
    agenda.removeAttribute('role');
    agenda.closest('.today-agenda').querySelector('[data-goto="calendar"]').addEventListener('click', () => {
      if (current) window.dispatchEvent(new CustomEvent('daynest:calendar-date', { detail: { date: current.day } }));
    });
    document.addEventListener('daynest:account-leaving', () => {
      current = null;
      expanded = false;
      agenda.replaceChildren();
    });
  }

  function readState(target, state, name) {
    if (state === 'ready') return true;
    const box = element('div', 'mobile-today-empty', state === 'error' ? `${name}暂未加载成功。` : `正在读取${name}…`);
    if (state === 'error') box.append(button('quiet', '重试', async event => {
      const control = event.currentTarget;
      control.disabled = true;
      try { await current.retry(); }
      catch (error) { window.DaynestUI?.notify(error.message, 'error'); }
      finally { control.disabled = false; }
    }));
    target.replaceChildren(box);
    return false;
  }

  function agendaButton(row, day, now, highlight = false) {
    const { start, end } = bounds(now);
    const when = row.allDay ? '全天' : `${(row.start < start ? dateTime : time).format(row.start)} – ${(row.end >= end ? dateTime : time).format(row.end)}`;
    const phase = row.allDay ? '全天' : row.end <= now ? '已结束' : row.start <= now ? '进行中' : highlight ? '下一项' : '';
    const control = button(`mobile-agenda-item${highlight ? ' mobile-agenda-lead' : ''}`, null, () => {
      if (row.type === 'event' && window.DaynestCalendarEvents?.open) {
        window.DaynestCalendarEvents.open(row.item.id, day, null, row.item.original_start || row.item.occurrence_start);
      } else {
        window.dispatchEvent(new CustomEvent('daynest:calendar-date', { detail: { date: day } }));
        document.querySelector('.nav-link[data-view="calendar"]')?.click();
      }
    });
    const label = element('span', 'mobile-agenda-label');
    label.append(element('small', '', when), element('strong', '', row.item.title));
    control.append(label);
    const details = [phase && phase !== '全天' ? phase : '', row.type === 'plan' ? '学习计划' : '日程'].filter(Boolean).join(' · ');
    control.append(element('span', 'mobile-agenda-kind', details));
    return control;
  }

  function paintAgenda(model) {
    if (!readState(agenda, current.calendarState, '日程')) return;
    const { day, now } = current;
    const lead = model.lead;
    const rows = expanded ? model.agenda : model.upcoming.filter(row => row !== lead).slice(0, lead ? 2 : 3);
    const contents = document.createDocumentFragment();
    if (!expanded && lead) contents.append(agendaButton(lead, day, now, true));
    for (const row of rows) contents.append(agendaButton(row, day, now, row === lead));
    if (!lead && !rows.length) contents.append(element('p', 'mobile-today-empty', model.agenda.length ? '今天的日程均已结束。' : '今天还没有安排。'));
    if (expanded || model.agenda.length > rows.length + Number(!!lead)) {
      const more = button('text-button mobile-today-more', expanded ? '收起日程' : `查看今天全部 ${model.agenda.length} 项`, () => {
        expanded = !expanded;
        paint();
        agenda.querySelector('.mobile-today-more')?.focus({ preventScroll: true });
      });
      more.setAttribute('aria-expanded', String(expanded));
      contents.append(more);
    }
    agenda.replaceChildren(contents);
  }

  function paint() {
    if (current) paintAgenda(classifyAgenda(current.calendar, current.now));
  }

  window.DaynestMobileToday = {
    render(data) {
      if (!agenda) mount();
      if (current && data.day !== current.day) expanded = false;
      current = data;
      paint();
    },
  };
}
