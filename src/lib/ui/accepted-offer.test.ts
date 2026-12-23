import { describe, expect, it } from 'vitest';
import { acceptedOfferNote } from './accepted-offer';

const now = new Date('2026-12-23T12:00:00Z');
const past = '2026-12-11T19:00:00Z';
const future = '2026-12-30T19:00:00Z';

describe('acceptedOfferNote', () => {
  it('says booked whenever there is a booking, worked or not', () => {
    expect(acceptedOfferNote({ bookingStatus: 'CONFIRMED', startsAt: future }, now)).toBe(
      'The facility confirmed you.',
    );
    expect(acceptedOfferNote({ bookingStatus: 'COMPLETED', startsAt: past }, now)).toBe(
      'The facility confirmed you.',
    );
  });

  it('says released when the booking was cancelled', () => {
    expect(acceptedOfferNote({ bookingStatus: 'CANCELLED', startsAt: future }, now)).toMatch(
      /released/,
    );
  });

  it('is waiting only while the shift is still ahead and nobody has booked them', () => {
    expect(acceptedOfferNote({ bookingStatus: null, startsAt: future }, now)).toMatch(/^Waiting/);
    expect(acceptedOfferNote({ bookingStatus: null, startsAt: past }, now)).toMatch(
      /without the facility confirming/,
    );
  });
});
