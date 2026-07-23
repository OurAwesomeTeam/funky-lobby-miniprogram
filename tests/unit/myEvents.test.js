// Pure-logic unit tests for utils/myEvents.js. Runs under plain node — the helper
// only touches the cloud layer inside loadMine(), which we don't call here.
const assert = require('assert');
const myEvents = require('../../utils/myEvents.js');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('  ✓ ' + name);
}

// ── merge ──
test('merge dedupes and unions registered + favorited flags', () => {
  const regs = [{ id: 'a', date: '2026-08-01', registered: true }];
  const favs = [{ id: 'a', date: '2026-08-01', isFav: true }, { id: 'b', date: '2026-09-01', isFav: true }];
  const out = myEvents.merge(regs, favs);
  assert.strictEqual(out.length, 2, 'should dedupe shared event');
  const a = out.find((e) => e.id === 'a');
  const b = out.find((e) => e.id === 'b');
  assert.deepStrictEqual([a.registered, a.isFav], [true, true], 'shared event keeps both flags');
  assert.deepStrictEqual([b.registered, b.isFav], [false, true], 'favorite-only event is not registered');
});

test('merge ignores rows without an id', () => {
  const out = myEvents.merge([{ registered: true }, null], [{ id: 'x', isFav: true }]);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].id, 'x');
});

// ── isPast ──
const TODAY = '2026-06-03';
test('isPast: completed status is always past', () => {
  assert.strictEqual(myEvents.isPast({ status: 'completed', date: '2099-01-01' }, TODAY), true);
});
test('isPast: a past date is past, today and future are upcoming', () => {
  assert.strictEqual(myEvents.isPast({ date: '2026-06-02' }, TODAY), true);
  assert.strictEqual(myEvents.isPast({ date: '2026-06-03' }, TODAY), false, 'today is upcoming');
  assert.strictEqual(myEvents.isPast({ date: '2026-06-04' }, TODAY), false);
});

// ── split ──
test('split partitions and sorts (upcoming asc, past desc)', () => {
  const events = [
    { id: 'soon', date: '2026-07-01' },
    { id: 'sooner', date: '2026-06-10' },
    { id: 'old', date: '2026-05-01' },
    { id: 'older', date: '2026-01-01' },
    { id: 'done', date: '2026-08-01', status: 'completed' },
  ];
  const { upcoming, past } = myEvents.split(events, TODAY);
  assert.deepStrictEqual(upcoming.map((e) => e.id), ['sooner', 'soon'], 'upcoming soonest-first');
  assert.deepStrictEqual(past.map((e) => e.id), ['done', 'old', 'older'], 'past most-recent-first');
});

// ── eventStatus(ADR 0003:draft 除外全由日期派生) ──
test('eventStatus: draft wins regardless of date', () => {
  assert.strictEqual(myEvents.eventStatus({ status: 'draft', date: '2026-01-01' }, TODAY), 'draft');
});
test('eventStatus: past date derives completed, today/future derive published', () => {
  assert.strictEqual(myEvents.eventStatus({ status: 'published', date: '2026-06-02' }, TODAY), 'completed');
  assert.strictEqual(myEvents.eventStatus({ status: 'published', date: '2026-06-03' }, TODAY), 'published', 'today is published');
  assert.strictEqual(myEvents.eventStatus({ status: 'published', date: '2026-06-04' }, TODAY), 'published');
});
test('eventStatus: legacy stored completed counts as completed', () => {
  assert.strictEqual(myEvents.eventStatus({ status: 'completed', date: '2099-01-01' }, TODAY), 'completed');
});

console.log('\nmyEvents: ' + passed + ' passed');
