import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { watMoment, watWindow } from '@/lib/wat';
import { usersHoldingPlatformPermission } from '@/modules/auth/application/grants';
import { alreadyNotified, ngn } from './handlers';
import { notify, requireDelivered, type NotifyOutcome } from './notify';

/**
 * The messages the Phase 0 list asks for (NOT-01): an offer arriving, an offer
 * accepted, a decision on a document, a licence-type document expiring, a
 * facility verified, a timesheet waiting and approved, a dispute opened.
 * Booking confirmed and cancelled are in handlers.ts.
 *
 * What a text may say is deliberately narrow. It names the facility and the
 * time, never a person the reader has no booking with (a facility is not told
 * who accepted until it confirms them), never an officer's reasons or a
 * dispute's category — those are for the screen behind the sign-in. And it says
 * "NGN", not the naira sign: a character outside the basic GSM set makes the
 * whole message a costlier encoding with a shorter limit.
 *
 * Each handler is safe to run twice (a delivered message is skipped) and throws
 * if one did not go (see notify.ts), so the outbox retries it.
 */

interface Tell {
  userId: string;
  kind: string;
  body: string;
  relatedType: string;
  relatedId: string;
  /**
   * Only a message sent since then counts as already told. An offer that is
   * reopened, or a document queried a second time, is the same row and is a new
   * thing to be told about; a repeat delivery of the same event is not.
   */
  since?: Date;
}

const instant = (value: unknown) => (value ? new Date(String(value)) : undefined);

/** Sends each message not already delivered, tries all of them, then fails the event if any failed. */
async function tellAll(messages: Tell[]): Promise<void> {
  const outcomes: NotifyOutcome[] = [];
  for (const message of messages) {
    if (await alreadyNotified(message.userId, message.kind, message.relatedId, message.since)) continue;
    outcomes.push(await notify(message));
  }
  requireDelivered(outcomes);
}

const text = (value: unknown) => String(value ?? '');

async function shiftFacts(serviceRequestId: string) {
  const request = await prisma.serviceRequest.findUnique({
    where: { id: serviceRequestId },
    select: {
      startsAt: true,
      endsAt: true,
      hourlyRateKobo: true,
      facility: { select: { id: true, name: true, representativeUserId: true } },
    },
  });
  if (!request) return null;
  return {
    when: watWindow(request.startsAt, request.endsAt),
    rate: ngn(request.hourlyRateKobo),
    facility: request.facility,
  };
}

async function credentialTypeName(credentialTypeId: string): Promise<string> {
  const type = await prisma.credentialType.findUnique({
    where: { id: credentialTypeId },
    select: { name: true },
  });
  return type?.name ?? 'document';
}

/** `shift.invited`: the practitioner is offered a shift. */
export async function notifyShiftInvited(payload: Record<string, unknown>): Promise<void> {
  const invitationId = text(payload.invitationId);
  const serviceRequestId = text(payload.serviceRequestId);
  const userId = text(payload.userId);
  if (!invitationId || !serviceRequestId || !userId) {
    logger.warn('shift.invited event missing ids; skipping notification');
    return;
  }

  // An offer withdrawn, answered or expired before this ran is not worth a
  // text: a retry minutes later must not announce something already gone.
  const invitation = await prisma.invitation.findUnique({
    where: { id: invitationId },
    select: { status: true },
  });
  if (!invitation || invitation.status !== 'INVITED') return;

  const facts = await shiftFacts(serviceRequestId);
  if (!facts) return;

  await tellAll([
    {
      userId,
      kind: 'shift.invited',
      body: `New shift offer from ${facts.facility.name}: ${facts.when}, ${facts.rate} per hour. Open Medilink to accept or decline.`,
      relatedType: 'matching.invitations',
      relatedId: invitationId,
      since: instant(payload.offeredAt),
    },
  ]);
}

/** `shift.accepted`: the facility learns somebody said yes, and that it is theirs to confirm. */
export async function notifyShiftAccepted(payload: Record<string, unknown>): Promise<void> {
  const invitationId = text(payload.invitationId);
  const serviceRequestId = text(payload.serviceRequestId);
  if (!invitationId || !serviceRequestId) {
    logger.warn('shift.accepted event missing ids; skipping notification');
    return;
  }

  const facts = await shiftFacts(serviceRequestId);
  if (!facts) return;

  await tellAll([
    {
      userId: facts.facility.representativeUserId,
      kind: 'shift.accepted',
      body: `A practitioner has accepted your shift on ${facts.when}. Open Medilink to confirm them.`,
      relatedType: 'matching.invitations',
      relatedId: invitationId,
      since: instant(payload.acceptedAt),
    },
  ]);
}

/** `credential.verified`, `.rejected`, `.info_requested`: what an officer decided about a document. */
function credentialDecision(kind: string, line: (type: string) => string) {
  return async (payload: Record<string, unknown>): Promise<void> => {
    const submissionId = text(payload.submissionId);
    const userId = text(payload.userId);
    const credentialTypeId = text(payload.credentialTypeId);
    if (!submissionId || !userId || !credentialTypeId) {
      logger.warn(`${kind} event missing ids; skipping notification`);
      return;
    }
    const type = await credentialTypeName(credentialTypeId);
    await tellAll([
      {
        userId,
        kind,
        body: line(type),
        relatedType: 'credentials.credential_submissions',
        relatedId: submissionId,
        since: instant(payload.decidedAt),
      },
    ]);
  };
}

export const notifyCredentialVerified = credentialDecision(
  'credential.verified',
  (type) => `Your ${type} has been verified. Medilink.`,
);

export const notifyCredentialRejected = credentialDecision(
  'credential.rejected',
  (type) => `Your ${type} was not accepted. Open Medilink to see why and send it again.`,
);

export const notifyCredentialInfoRequested = credentialDecision(
  'credential.info_requested',
  (type) => `We need more information about your ${type}. Open Medilink to reply.`,
);

/** `credential.expired`: the document has lapsed and offers will stop until it is renewed. */
export const notifyCredentialExpired = credentialDecision(
  'credential.expired',
  (type) =>
    `Your ${type} has expired. Upload a renewed copy in Medilink to keep receiving shift offers.`,
);

/** `facility.verified`: the hospital can now publish shifts. */
export async function notifyFacilityVerified(payload: Record<string, unknown>): Promise<void> {
  const facilityId = text(payload.facilityId);
  if (!facilityId) {
    logger.warn('facility.verified event missing id; skipping notification');
    return;
  }
  const facility = await prisma.facility.findUnique({
    where: { id: facilityId },
    select: { name: true, representativeUserId: true },
  });
  if (!facility) return;

  await tellAll([
    {
      userId: facility.representativeUserId,
      kind: 'facility.verified',
      body: `${facility.name} is verified on Medilink. You can now publish shifts.`,
      relatedType: 'facilities.facilities',
      relatedId: facilityId,
    },
  ]);
}

/** `facility.rejected`: told that it was not verified; the officer's notes are for the screen (FAC-09). */
export async function notifyFacilityRejected(payload: Record<string, unknown>): Promise<void> {
  const facilityId = text(payload.facilityId);
  if (!facilityId) {
    logger.warn('facility.rejected event missing id; skipping notification');
    return;
  }
  const facility = await prisma.facility.findUnique({
    where: { id: facilityId },
    select: { name: true, representativeUserId: true },
  });
  if (!facility) return;

  await tellAll([
    {
      userId: facility.representativeUserId,
      kind: 'facility.rejected',
      body: `${facility.name} was not verified on Medilink. Sign in to read the reason and what to do next.`,
      relatedType: 'facilities.facilities',
      relatedId: facilityId,
    },
  ]);
}

/**
 * `practitioner.identity_recorded`: an officer recorded an identity check directly. Whether the
 * name matched, and nothing of the number. A later check of the same record is told again.
 */
export async function notifyIdentityRecorded(payload: Record<string, unknown>): Promise<void> {
  const userId = text(payload.userId);
  const identityVerificationId = text(payload.identityVerificationId);
  if (!userId || !identityVerificationId) {
    logger.warn('practitioner.identity_recorded event missing ids; skipping notification');
    return;
  }
  await tellAll([
    {
      userId,
      kind: 'practitioner.identity_recorded',
      body:
        payload.nameMatch === true
          ? 'Medilink has confirmed your identity. Sign in to see anything still needed before you can be offered shifts.'
          : 'Medilink could not match your identity to the name on your account. Sign in to see what to do next.',
      relatedType: 'practitioners.identity_verifications',
      relatedId: identityVerificationId,
      since: instant(payload.recordedAt),
    },
  ]);
}

/**
 * `practitioner.registration_recorded`: what the regulator's record shows, as far as offers go.
 * Only ACTIVE lets them be offered shifts; the status word itself stays on the screen.
 */
export async function notifyRegistrationRecorded(payload: Record<string, unknown>): Promise<void> {
  const userId = text(payload.userId);
  const registrationId = text(payload.registrationId);
  if (!userId || !registrationId) {
    logger.warn('practitioner.registration_recorded event missing ids; skipping notification');
    return;
  }
  await tellAll([
    {
      userId,
      kind: 'practitioner.registration_recorded',
      body:
        payload.registrationStatus === 'ACTIVE'
          ? 'Medilink has recorded your professional registration as active.'
          : 'Medilink has recorded your professional registration. What it shows stops shift offers for now; sign in to see why.',
      relatedType: 'practitioners.professional_registrations',
      relatedId: registrationId,
      since: instant(payload.recordedAt),
    },
  ]);
}

/**
 * `suggestion.answered`: the author is told their suggestion was planned, done or declined (SUG-02).
 *
 * Only that it was, and which: the answer is on their screen behind the sign-in, and a text carries
 * neither what they wrote nor what they were told. A suggestion that is planned and later done is two
 * answers and two texts; one answer is told once however often the event is retried.
 */
const SUGGESTION_ANSWERS: Record<string, string> = {
  PLANNED: 'Your suggestion to Medilink is planned: we are going to do it.',
  DONE: 'Your suggestion to Medilink is done: we made the change.',
  DECLINED: 'Your suggestion to Medilink was looked at and will not be taken forward.',
};

export async function notifySuggestionAnswered(payload: Record<string, unknown>): Promise<void> {
  const suggestionId = text(payload.suggestionId);
  const userId = text(payload.userId);
  const status = text(payload.status);
  const answeredAt = new Date(text(payload.answeredAt));
  const wording = SUGGESTION_ANSWERS[status];
  if (!suggestionId || !userId || !wording || Number.isNaN(answeredAt.getTime())) {
    logger.warn('suggestion.answered event missing or unreadable fields; skipping notification');
    return;
  }

  await tellAll([
    {
      userId,
      kind: 'suggestion.answered',
      body: `${wording} Open Medilink to read the reply. Medilink.`,
      relatedType: 'suggestions.suggestions',
      relatedId: suggestionId,
      // Told about *this* answer: one sent for an earlier one does not count.
      since: answeredAt,
    },
  ]);
}

async function assignmentFacts(assignmentId: string) {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { startsAt: true, endsAt: true, facilityId: true },
  });
  if (!assignment) return null;
  // An assignment carries its facility's id and no relation: the two modules
  // do not reach into each other's tables through the ORM.
  const facility = await prisma.facility.findUnique({
    where: { id: assignment.facilityId },
    select: { name: true, representativeUserId: true },
  });
  if (!facility) return null;
  return { when: watWindow(assignment.startsAt, assignment.endsAt), facility };
}

/** `timesheet.submitted`: a sheet is waiting for the facility, whose approval releases the pay. */
export async function notifyTimesheetSubmitted(payload: Record<string, unknown>): Promise<void> {
  const assignmentId = text(payload.assignmentId);
  const key = text(payload.submissionKey) || text(payload.timesheetId);
  if (!assignmentId || !key) {
    logger.warn('timesheet.submitted event missing ids; skipping notification');
    return;
  }
  const facts = await assignmentFacts(assignmentId);
  if (!facts) return;

  await tellAll([
    {
      userId: facts.facility.representativeUserId,
      kind: 'timesheet.submitted',
      body: `A timesheet for the shift on ${facts.when} is waiting for your approval in Medilink.`,
      relatedType: 'timesheets.timesheets',
      relatedId: key,
    },
  ]);
}

/** `timesheet.approved`: the practitioner is told their hours were accepted. */
export async function notifyTimesheetApproved(payload: Record<string, unknown>): Promise<void> {
  const assignmentId = text(payload.assignmentId);
  const userId = text(payload.userId);
  if (!assignmentId || !userId) {
    logger.warn('timesheet.approved event missing ids; skipping notification');
    return;
  }
  const facts = await assignmentFacts(assignmentId);
  if (!facts) return;

  await tellAll([
    {
      userId,
      kind: 'timesheet.approved',
      body: `${facts.facility.name} approved your hours for ${facts.when}. Medilink.`,
      relatedType: 'matching.assignments',
      relatedId: assignmentId,
    },
  ]);
}

/**
 * `timesheet.recalculated`: the practitioner is told their sheet was worked out again at the
 * facility's approval, because the holiday calendar or the rate had changed since they submitted.
 *
 * That it happened, and where: not the figures, which are on their screen behind the sign-in
 * with the revision that kept the old ones, and not an amount, which is the base or the billed
 * one depending on who is asking. One text per recalculation, however often the event is
 * delivered.
 */
export async function notifyTimesheetRecalculated(payload: Record<string, unknown>): Promise<void> {
  const assignmentId = text(payload.assignmentId);
  const userId = text(payload.userId);
  const key = text(payload.recalculationKey);
  if (!assignmentId || !userId || !key) {
    logger.warn('timesheet.recalculated event missing ids; skipping notification');
    return;
  }
  const facts = await assignmentFacts(assignmentId);
  if (!facts) return;

  await tellAll([
    {
      userId,
      kind: 'timesheet.recalculated',
      body: `Your hours for ${facts.when} at ${facts.facility.name} were worked out again before approval, because the holiday calendar or the rate changed. The new figures are in Medilink. Medilink.`,
      relatedType: 'timesheets.timesheets',
      relatedId: key,
    },
  ]);
}

/**
 * `dispute.opened`: the other side is told there is a case, and the people who
 * adjudicate are told there is one to pick up. Nothing about its category or what
 * was claimed: that is for the screen, behind the sign-in.
 *
 * The other side is the facility's representative when a practitioner raised it,
 * and the practitioner when the facility did (DSP-04).
 */
export async function notifyDisputeOpened(payload: Record<string, unknown>): Promise<void> {
  const disputeId = text(payload.disputeId);
  const assignmentId = text(payload.assignmentId);
  const practitionerId = text(payload.userId);
  const raisedParty = text(payload.raisedParty);
  if (
    !disputeId ||
    !assignmentId ||
    !practitionerId ||
    (raisedParty !== 'PRACTITIONER' && raisedParty !== 'FACILITY')
  ) {
    logger.warn('dispute.opened event missing ids; skipping notification');
    return;
  }
  const facts = await assignmentFacts(assignmentId);
  if (!facts) return;

  // Tell the other side. Telling the party who just opened the case gives
  // them a redundant text and leaves the respondent unaware of it.
  const otherSide =
    raisedParty === 'FACILITY' ? practitionerId : facts.facility.representativeUserId;

  // By when they are asked to reply, when the event says. An older event has no date and the text
  // goes without it, as it always did.
  const respondBy = new Date(text(payload.respondBy));
  const replyBy = Number.isNaN(respondBy.getTime()) ? '' : ` Reply by ${watMoment(respondBy)}.`;

  const messages: Tell[] = [
    {
      userId: otherSide,
      kind: 'dispute.opened',
      body: `A dispute was opened about the shift on ${facts.when}. Open Medilink to see it.${replyBy}`,
      relatedType: 'disputes.disputes',
      relatedId: disputeId,
    },
  ];

  // Somebody has to pick a new case up. Not a failure if nobody holds the
  // permission — the queue is still there — so it is a warning, unlike a death.
  const adjudicators = await usersHoldingPlatformPermission('dispute.manage');
  if (adjudicators.length === 0) logger.warn('a dispute was opened and no one holds dispute.manage', { disputeId });
  for (const adjudicator of adjudicators) {
    if (adjudicator.id === otherSide) continue;
    messages.push({
      userId: adjudicator.id,
      kind: 'dispute.opened',
      body: `A dispute was opened about the shift on ${facts.when} and is waiting for review in Medilink.`,
      relatedType: 'disputes.disputes',
      relatedId: disputeId,
    });
  }

  await tellAll(messages);
}
