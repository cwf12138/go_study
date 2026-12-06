const assert = require('node:assert/strict');
process.env.TZ = 'Asia/Shanghai';

(async () => {
  const { classifyAgenda } = await import('../mobile/src/mobile-today.js');
  const day = '2026-11-22', now = new Date(day + 'T10:00:00+08:00');
  const slot = (title, start, end, all_day = false) => ({ title, occurrence_start: start, occurrence_end: end, all_day });
  const model = classifyAgenda({ events: [
    slot('overnight', '2026-11-21T23:00:00+08:00', day + 'T01:00:00+08:00'),
    slot('all-day', day + 'T00:00:00+08:00', '2026-11-23T00:00:00+08:00', true),
    slot('ongoing', day + 'T09:00:00+08:00', day + 'T11:00:00+08:00'),
    slot('tomorrow', '2026-11-23T00:00:00+08:00', '2026-11-23T01:00:00+08:00'),
  ], plan_blocks: [{ title: 'study', start_at: day + 'T11:00:00+08:00', end_at: day + 'T11:45:00+08:00' }] }, now);
  assert.deepEqual(model.agenda.map(row => row.item.title), ['all-day', 'overnight', 'ongoing', 'study']);
  assert.deepEqual(model.upcoming.map(row => row.item.title), ['all-day', 'ongoing', 'study']);
  assert.equal(model.lead.item.title, 'ongoing');
  assert.equal(model.upcoming.at(-1).type, 'plan');
  const before = classifyAgenda({ events: model.agenda.map(row => row.item) }, new Date(day + 'T08:00:00+08:00'));
  assert.equal(before.lead.item.title, 'ongoing', 'finished and all-day events cannot be the next timed event');
  assert.deepEqual(classifyAgenda(null, now).agenda, []);
  console.log('Android Today agenda passed: day boundary, overnight, all-day, and ongoing/next.');
})().catch(error => { console.error(error); process.exitCode = 1; });
