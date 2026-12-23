/**
 * What an accepted offer has come to, in the practitioner's words.
 *
 * An offer stays "accepted" after the facility confirms it, so the booking decides: booked (and
 * perhaps worked), released, or never confirmed. A shift that started without a booking is not
 * still "waiting": nothing is going to confirm it now.
 */
export function acceptedOfferNote(
  offer: { bookingStatus: string | null; startsAt: string },
  now: Date,
): string {
  if (offer.bookingStatus === 'CANCELLED') return 'The facility released you from this shift.';
  if (offer.bookingStatus) return 'The facility confirmed you.';
  if (new Date(offer.startsAt) <= now)
    return 'The shift started without the facility confirming you.';
  return 'Waiting for the facility to confirm you.';
}
