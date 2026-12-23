import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { createDownloadUrl } from '@/lib/storage/tigris';
import { normalizeNigerianPhone } from '@/lib/phone';
import { toCsv } from '@/lib/csv';
import { watSortable } from '@/lib/wat';

/**
 * The practitioner directory, for compliance.
 *
 * This deliberately did not exist for a long time. Lookup was by phone number
 * only, following `/grants/find`, on the reasoning that an officer recording a
 * verification has the person in front of them and a browsable roster of
 * everybody on the platform is a different thing with different consequences.
 *
 * It is built now because that reasoning answered the wrong question. An
 * officer working a morning's onboarding does **not** have a number to hand —
 * they have a queue of people who registered overnight and no way to discover
 * who. Requiring a phone number to find somebody meant the only people who
 * could be verified were the ones who had already telephoned to complain.
 *
 * What survives of the original caution is the shape: it is `PLATFORM`-only,
 * it returns what an officer needs to do the job and nothing more, and it is
 * paginated rather than dumping the table.
 *
 * "A practitioner" is somebody holding the practitioner role at `SELF` scope,
 * not somebody with a profile. Registration grants that role through the
 * outbox before any profile exists, and the people most needing verification
 * are exactly the ones who have not filled a profile in yet — defining the
 * list by profile would hide them.
 */

export interface PractitionerListEntry {
  userId: string;
  fullName: string;
  phone: string;
  status: string;
  photoUrl: string | null;
  /** Null when they have not created a profile yet, which is itself worth seeing. */
  professionalCategoryId: string | null;
  yearsOfExperience: number | null;
  identityRecorded: boolean;
  registrationRecorded: boolean;
  /** When they said "I am done, review me"; null while they have not. */
  submittedForReviewAt: Date | null;
  createdAt: Date;
}

export interface PractitionerDirectoryPage {
  practitioners: PractitionerListEntry[];
  nextCursor: string | null;
}

export interface ListPractitionersQuery {
  /** Matches a name fragment or a phone number. */
  search?: string;
  /**
   * Which side of "I am done, review me" to show. `waiting` is the officer's
   * work, longest-waiting first; `draft` is everybody who has not asked yet —
   * including those with no profile at all, who are exactly the ones a
   * definition by profile would hide. Omitted, everybody, newest first.
   */
  application?: 'waiting' | 'draft';
  /** One practitioner, by id — what a link from another screen opens. */
  userId?: string;
  limit: number;
  cursor?: string;
  /** `name` orders the whole list by name; otherwise the queue's own order. The id breaks ties. */
  sort?: 'default' | 'name';
  dir?: 'asc' | 'desc';
}

function practitionerOrder(
  query: Pick<ListPractitionersQuery, 'application' | 'sort' | 'dir'>,
): Prisma.UserOrderByWithRelationInput[] {
  if (query.sort === 'name') {
    const dir = query.dir ?? 'asc';
    return [{ fullName: dir }, { id: dir }];
  }
  return query.application === 'waiting'
    ? [{ practitionerProfile: { submittedForReviewAt: 'asc' } }, { id: 'asc' }]
    : [{ createdAt: 'desc' }, { id: 'desc' }];
}

function practitionerFilter(
  query: Pick<ListPractitionersQuery, 'application' | 'userId' | 'search'>,
): Prisma.UserWhereInput {
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    roles: { some: { revokedAt: null, scopeType: 'SELF', role: { key: 'practitioner' } } },
  };

  if (query.userId) where.id = query.userId;

  if (query.application === 'waiting') {
    where.practitionerProfile = { is: { submittedForReviewAt: { not: null }, deletedAt: null } };
    // The officer's part is recording the identity and the registration; once both are on record
    // there is nothing left here for them to do (documents have their own queue). Submitting is
    // never cleared by approving, so without this an approved practitioner stayed "waiting", and
    // grew "overdue", for good.
    where.AND = [
      {
        OR: [
          { identityVerification: { is: null } },
          { professionalRegistrations: { none: { deletedAt: null } } },
        ],
      },
    ];
  } else if (query.application === 'draft') {
    // No profile, or a profile that has not been submitted.
    where.AND = [
      {
        OR: [
          { practitionerProfile: { is: null } },
          { practitionerProfile: { is: { submittedForReviewAt: null } } },
        ],
      },
    ];
  }

  if (query.search) {
    const search = query.search.trim();
    // A number typed as 0803… has to be matched against the +234… that is
    // stored, and a name has to match however it was capitalised.
    let asPhone: string | null = null;
    try {
      asPhone = normalizeNigerianPhone(search);
    } catch {
      asPhone = null;
    }

    where.OR = [
      { fullName: { contains: search, mode: 'insensitive' } },
      { phone: { contains: asPhone ?? search } },
    ];
  }

  return where;
}

export async function listPractitioners(
  query: ListPractitionersQuery,
): Promise<PractitionerDirectoryPage> {
  const rows = await prisma.user.findMany({
    where: practitionerFilter(query),
    orderBy: practitionerOrder(query),
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    select: {
      id: true,
      fullName: true,
      phone: true,
      status: true,
      createdAt: true,
      practitionerProfile: {
        select: {
          photoObjectKey: true,
          professionalCategoryId: true,
          yearsOfExperience: true,
          submittedForReviewAt: true,
        },
      },
      identityVerification: { select: { userId: true } },
      professionalRegistrations: {
        where: { deletedAt: null },
        select: { id: true },
        take: 1,
      },
    },
  });

  const page = rows.slice(0, query.limit);

  const practitioners: PractitionerListEntry[] = await Promise.all(
    page.map(async (row) => ({
      userId: row.id,
      fullName: row.fullName,
      phone: row.phone,
      status: row.status,
      photoUrl: row.practitionerProfile?.photoObjectKey
        ? await createDownloadUrl(row.practitionerProfile.photoObjectKey)
        : null,
      professionalCategoryId: row.practitionerProfile?.professionalCategoryId ?? null,
      yearsOfExperience: row.practitionerProfile?.yearsOfExperience ?? null,
      identityRecorded: Boolean(row.identityVerification),
      registrationRecorded: row.professionalRegistrations.length > 0,
      submittedForReviewAt: row.practitionerProfile?.submittedForReviewAt ?? null,
      createdAt: row.createdAt,
    })),
  );

  return {
    practitioners,
    nextCursor:
      rows.length > query.limit ? (practitioners[practitioners.length - 1]?.userId ?? null) : null,
  };
}

/** More than anybody reads through; past it the file says to narrow the filters. */
const EXPORT_ROW_LIMIT = 5000;

/**
 * The practitioner list as CSV, with the tab, search and order on screen (PLATFORM only). Names and
 * phone numbers leave the system with it, so each export is a security event, as the other lists'
 * are: who, how many rows, which tab; not the search text.
 */
export async function exportPractitioners(input: {
  application?: 'waiting' | 'draft';
  search?: string;
  sort?: 'default' | 'name';
  dir?: 'asc' | 'desc';
  userId: string;
  correlationId: string;
  now?: Date;
}): Promise<{ filename: string; csv: string; rows: number; truncated: boolean }> {
  const rows = await prisma.user.findMany({
    where: practitionerFilter({ application: input.application, search: input.search }),
    orderBy: practitionerOrder(input),
    take: EXPORT_ROW_LIMIT + 1,
    select: {
      fullName: true,
      phone: true,
      status: true,
      createdAt: true,
      practitionerProfile: {
        select: {
          yearsOfExperience: true,
          submittedForReviewAt: true,
          professionalCategory: { select: { name: true } },
        },
      },
      identityVerification: { select: { userId: true } },
      professionalRegistrations: { where: { deletedAt: null }, select: { id: true }, take: 1 },
    },
  });
  const truncated = rows.length > EXPORT_ROW_LIMIT;
  const kept = rows.slice(0, EXPORT_ROW_LIMIT);
  const yesNo = (value: boolean) => (value ? 'Yes' : 'No');

  const csv = toCsv(
    ['Practitioner', 'Phone', 'Profession', 'Years', 'Account', 'Joined (WAT)', 'Submitted for review (WAT)', 'Identity recorded', 'Registration recorded'],
    kept.map((row) => [
      row.fullName,
      row.phone,
      row.practitionerProfile?.professionalCategory.name ?? null,
      row.practitionerProfile?.yearsOfExperience ?? null,
      row.status,
      watSortable(row.createdAt),
      row.practitionerProfile?.submittedForReviewAt
        ? watSortable(row.practitionerProfile.submittedForReviewAt)
        : null,
      yesNo(Boolean(row.identityVerification)),
      yesNo(row.professionalRegistrations.length > 0),
    ]),
  );

  await prisma.securityEvent.create({
    data: {
      userId: input.userId,
      kind: 'practitioner.list_exported',
      severity: 'info',
      detail: {
        application: input.application ?? null,
        searched: Boolean(input.search),
        rows: kept.length,
        truncated,
        correlationId: input.correlationId,
      },
    },
  });

  const day = (input.now ?? new Date()).toISOString().slice(0, 10);
  return { filename: `medilink-practitioners-${day}.csv`, csv, rows: kept.length, truncated };
}
