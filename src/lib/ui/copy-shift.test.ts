import { describe, expect, it } from 'vitest';
import { copyShiftForm } from './copy-shift';

const shift = {
  professionalCategoryId: 'cat',
  specialtyId: null,
  cadreLevelId: 'lvl',
  supervisionAvailable: true,
  // Sat 26 Dec 2026, 20:00 to Sun 27 Dec, 08:00, Lagos time (UTC+1)
  startsAt: '2026-12-26T19:00:00.000Z',
  endsAt: '2026-12-27T07:00:00.000Z',
  headcount: 2,
  hourlyRateKobo: 850_050,
  urgency: 'URGENT',
  notes: null,
  cancellationTerms: '48 hours notice.',
};

describe('copyShiftForm', () => {
  it('keeps everything and moves it a week on, in Lagos time, as the form types it', () => {
    expect(copyShiftForm(shift)).toEqual({
      categoryId: 'cat',
      specialtyId: '',
      levelId: 'lvl',
      supervised: true,
      urgency: 'URGENT',
      startsAt: '2027-01-02T20:00',
      endsAt: '2027-01-03T08:00',
      headcount: '2',
      rate: '8500.50',
      terms: '48 hours notice.',
      notes: '',
    });
  });

  it('writes whole naira without kobo, keeps the form’s own terms when there were none, and reads an unknown urgency as routine', () => {
    const copy = copyShiftForm({
      ...shift,
      hourlyRateKobo: 700_000,
      cancellationTerms: null,
      urgency: 'ODD',
    });
    expect(copy.rate).toBe('7000');
    expect(copy).not.toHaveProperty('terms');
    expect(copy.urgency).toBe('ROUTINE');
  });
});
