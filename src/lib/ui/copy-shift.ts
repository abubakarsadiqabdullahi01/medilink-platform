import { toLocalInput } from '@/components/app/format';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The parts of a published shift that carry over to the next one. */
export interface ShiftToCopy {
  professionalCategoryId: string;
  specialtyId: string | null;
  cadreLevelId: string | null;
  supervisionAvailable: boolean;
  startsAt: string;
  endsAt: string;
  headcount: number;
  hourlyRateKobo: number;
  urgency: string;
  notes: string | null;
  cancellationTerms?: string | null;
}

/** Integer kobo as what a facility would type: "8500", or "8500.50" when there are kobo. */
function nairaTyped(kobo: number): string {
  return kobo % 100 === 0 ? String(kobo / 100) : (kobo / 100).toFixed(2);
}

/**
 * A published shift as the starting point for the next one (UXF-10): everything the same, a week
 * later, which is what a weekly rota needs; the facility changes the date for anything else. Every
 * value goes through the form's own checks and review again before anything is published.
 */
export function copyShiftForm(shift: ShiftToCopy) {
  const later = (iso: string) => toLocalInput(new Date(new Date(iso).getTime() + WEEK_MS));
  const urgency = ['ROUTINE', 'URGENT', 'EMERGENCY'].includes(shift.urgency)
    ? (shift.urgency as 'ROUTINE' | 'URGENT' | 'EMERGENCY')
    : 'ROUTINE';
  return {
    categoryId: shift.professionalCategoryId,
    specialtyId: shift.specialtyId ?? '',
    levelId: shift.cadreLevelId ?? '',
    supervised: shift.supervisionAvailable,
    urgency,
    startsAt: later(shift.startsAt),
    endsAt: later(shift.endsAt),
    headcount: String(shift.headcount),
    rate: nairaTyped(shift.hourlyRateKobo),
    ...(shift.cancellationTerms ? { terms: shift.cancellationTerms } : {}),
    notes: shift.notes ?? '',
  };
}
