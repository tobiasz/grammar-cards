// dayLabels: the labels of derived fields, formatted once per local calendar day, the same as the formatter's own,
// across midnight, month and year ends and DST changes (the suite runs in Warsaw, New York and Kolkata).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFormatter } from '../../../src/core/adapters/format.ts';
import { type DateLabels, dayLabels, timeFields, valueRows, sharedDates } from '../../../src/core/domain/rows.ts';

const M = 6e4;

// Every 15 minutes over local days around the DST changes of Europe and the US, a month end and the year end.
function times(): Date[] {
  const spans: [Date, number][] = [
    [new Date(2026, 2, 6), 4],
    [new Date(2026, 2, 27), 4],
    [new Date(2026, 9, 23), 4],
    [new Date(2026, 9, 30), 4],
    [new Date(2026, 11, 30), 4],
  ];
  return spans.flatMap(([start, days]) =>
    Array.from({ length: (days * 24 * 60) / 15 }, (_, i) => new Date(start.getTime() + i * 15 * M)),
  );
}

describe('dayLabels', () => {
  for (const language of ['pl', 'en', 'de']) {
    it(`gives the formatter's labels at every time (${language})`, () => {
      const labels = createFormatter({ language });
      const memo = dayLabels(labels);
      for (const d of times()) {
        assert.equal(memo.day(d), labels.day(d), d.toString());
        assert.equal(memo.weekday(d), labels.weekday(d), d.toString());
        assert.equal(memo.month(d), labels.month(d), d.toString());
      }
    });
  }

  it('formats each local day once', () => {
    const calls: string[] = [];
    const counting: DateLabels = {
      day: (d) => (calls.push('day'), `${d.getDate()}.${d.getMonth() + 1}`),
      weekday: (d) => (calls.push('weekday'), String(d.getDay())),
      month: (d) => (calls.push('month'), `${d.getMonth() + 1}/${d.getFullYear()}`),
    };
    const memo = dayLabels(counting);
    // Three local days, a time every minute.
    const start = new Date(2026, 11, 16).getTime();
    for (let t = start; t < new Date(2026, 11, 19).getTime(); t += M) timeFields(new Date(t), memo);
    const count = (label: string): number => calls.filter((c) => c === label).length;
    assert.deepEqual([count('day'), count('weekday'), count('month')], [3, 3, 3]);
  });

  it('leaves rows as they were', () => {
    const labels = createFormatter({ language: 'pl' });
    const points = times().map((d, i): [number, number] => [d.getTime(), i]);
    const plain = valueRows(points, 'sensor.a', 'A', sharedDates(), labels);
    const memo = valueRows(points, 'sensor.a', 'A', sharedDates(), dayLabels(labels));
    assert.deepEqual(memo, plain);
    assert.deepEqual(
      memo.map((r) => Object.keys(r)),
      plain.map((r) => Object.keys(r)),
    );
  });
});
