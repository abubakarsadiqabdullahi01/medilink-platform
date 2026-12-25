import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { HttpError } from '@/lib/http/errors';

/**
 * Which documents each profession must have verified, entered by the people who own it (CRE-01,
 * CRE-02, CFG-01, UXO-05).
 *
 * The lists were seeded for doctors only and changed only by a developer, so a nurse, pharmacist,
 * laboratory scientist or radiographer could be approved with no document at all. This is the screen
 * behind them. Nothing here proposes what the lists are: that is the regulators' to say, and
 * compliance's to enter.
 *
 * A document type is never deleted (a submission holds it). A requirement can be removed: it is a
 * rule, not a record, and removing it is audited with what it was.
 */

const OWNER = 'compliance';

/** How an officer checks it. Each is a different review flow, so only these three exist. */
export const VERIFICATION_METHODS = [
  'document_review',
  'nimc_verification',
  'mdcn_status_check',
] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

export const CredentialConfigErrors = {
  invalidName: () =>
    new HttpError(
      'credential_type_invalid',
      'Give the document a name and an issuer, 2 to 120 characters each.',
      422,
    ),
  invalidReview: () =>
    new HttpError(
      'credential_type_invalid',
      'Give the review period in days, from 1 to 3650.',
      422,
    ),
  nameTaken: () =>
    new HttpError(
      'credential_type_name_taken',
      'There is already a document type by that name.',
      409,
    ),
  categoryNotFound: () => new HttpError('category_not_found', 'There is no such profession.', 404),
  typeNotFound: () =>
    new HttpError('credential_type_not_found', 'There is no such document type.', 404),
  requirementNotFound: () =>
    new HttpError('credential_requirement_not_found', 'There is no such requirement.', 404),
};

export interface CredentialOverview {
  categories: { id: string; name: string; regulator: string | null; practitioners: number }[];
  types: {
    id: string;
    key: string;
    name: string;
    issuer: string;
    expires: boolean;
    reviewDays: number;
    verificationMethod: string;
  }[];
  requirements: {
    id: string;
    professionalCategoryId: string;
    credentialTypeId: string;
    isMandatory: boolean;
  }[];
}

/** Everything the screen shows: each profession, every document type, and which is asked of whom. */
export async function credentialOverview(): Promise<CredentialOverview> {
  const [categories, counts, types, requirements] = await Promise.all([
    prisma.professionalCategory.findMany({
      select: { id: true, name: true, regulator: true },
      orderBy: { name: 'asc' },
    }),
    prisma.practitionerProfile.groupBy({
      by: ['professionalCategoryId'],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
    prisma.credentialType.findMany({
      select: {
        id: true,
        key: true,
        name: true,
        issuer: true,
        expires: true,
        reviewDays: true,
        verificationMethod: true,
      },
      orderBy: { name: 'asc' },
    }),
    prisma.credentialRequirement.findMany({
      select: { id: true, professionalCategoryId: true, credentialTypeId: true, isMandatory: true },
    }),
  ]);
  const countOf = new Map(counts.map((row) => [row.professionalCategoryId, row._count._all]));
  return {
    categories: categories.map((category) => ({
      ...category,
      practitioners: countOf.get(category.id) ?? 0,
    })),
    types,
    requirements,
  };
}

/** "NMCN Annual Licence to Practise" → "nmcn_annual_licence_to_practise". */
export function credentialTypeKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

export async function createCredentialType(input: {
  name: string;
  issuer: string;
  expires: boolean;
  reviewDays: number;
  verificationMethod: VerificationMethod;
  actorId: string;
}) {
  const name = input.name.trim();
  const issuer = input.issuer.trim();
  if (name.length < 2 || name.length > 120 || issuer.length < 2 || issuer.length > 120) {
    throw CredentialConfigErrors.invalidName();
  }
  if (!Number.isInteger(input.reviewDays) || input.reviewDays < 1 || input.reviewDays > 3650) {
    throw CredentialConfigErrors.invalidReview();
  }
  const key = credentialTypeKey(name);
  if (!key) throw CredentialConfigErrors.invalidName();

  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.credentialType.create({
        data: {
          key,
          name,
          issuer,
          expires: input.expires,
          reviewDays: input.reviewDays,
          verificationMethod: input.verificationMethod,
          owner: OWNER,
        },
      });
      await recordAudit(tx, {
        action: 'credential_type.created',
        entityType: 'config.credential_types',
        entityId: created.id,
        actorId: input.actorId,
        scopeType: 'PLATFORM',
        after: {
          key,
          name,
          issuer,
          expires: input.expires,
          reviewDays: input.reviewDays,
          verificationMethod: input.verificationMethod,
        },
      });
      return created;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw CredentialConfigErrors.nameTaken();
    }
    throw error;
  }
}

/**
 * Corrects what a document type is called and how long it lasts: the seeded registration licence is
 * named after MDCN, though every profession's registration goes through it. Its key and how an
 * officer checks it stay: submissions hold the one, and the review flow is chosen by the other.
 */
export async function updateCredentialType(input: {
  id: string;
  name: string;
  issuer: string;
  expires: boolean;
  reviewDays: number;
  actorId: string;
}) {
  const name = input.name.trim();
  const issuer = input.issuer.trim();
  if (name.length < 2 || name.length > 120 || issuer.length < 2 || issuer.length > 120) {
    throw CredentialConfigErrors.invalidName();
  }
  if (!Number.isInteger(input.reviewDays) || input.reviewDays < 1 || input.reviewDays > 3650) {
    throw CredentialConfigErrors.invalidReview();
  }
  return prisma.$transaction(async (tx) => {
    const existing = await tx.credentialType.findUnique({ where: { id: input.id } });
    if (!existing) throw CredentialConfigErrors.typeNotFound();
    const clash = await tx.credentialType.findFirst({
      where: { id: { not: existing.id }, name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (clash) throw CredentialConfigErrors.nameTaken();
    const updated = await tx.credentialType.update({
      where: { id: existing.id },
      data: { name, issuer, expires: input.expires, reviewDays: input.reviewDays },
    });
    await recordAudit(tx, {
      action: 'credential_type.updated',
      entityType: 'config.credential_types',
      entityId: existing.id,
      actorId: input.actorId,
      scopeType: 'PLATFORM',
      before: {
        name: existing.name,
        issuer: existing.issuer,
        expires: existing.expires,
        reviewDays: existing.reviewDays,
      },
      after: { name, issuer, expires: input.expires, reviewDays: input.reviewDays },
    });
    return updated;
  });
}

/**
 * Asks a profession for a document, as required or optional; asked again, changes which.
 *
 * Making one required for a profession is immediate: everybody in it who has not had it verified
 * stops being offered work until they submit it and it is verified. The screen says so before it
 * is done.
 */
export async function setCredentialRequirement(input: {
  professionalCategoryId: string;
  credentialTypeId: string;
  isMandatory: boolean;
  actorId: string;
}) {
  const [category, type] = await Promise.all([
    prisma.professionalCategory.findUnique({
      where: { id: input.professionalCategoryId },
      select: { id: true },
    }),
    prisma.credentialType.findUnique({
      where: { id: input.credentialTypeId },
      select: { id: true },
    }),
  ]);
  if (!category) throw CredentialConfigErrors.categoryNotFound();
  if (!type) throw CredentialConfigErrors.typeNotFound();

  return prisma.$transaction(async (tx) => {
    const before = await tx.credentialRequirement.findUnique({
      where: {
        professionalCategoryId_credentialTypeId: {
          professionalCategoryId: input.professionalCategoryId,
          credentialTypeId: input.credentialTypeId,
        },
      },
    });
    const saved = await tx.credentialRequirement.upsert({
      where: {
        professionalCategoryId_credentialTypeId: {
          professionalCategoryId: input.professionalCategoryId,
          credentialTypeId: input.credentialTypeId,
        },
      },
      create: {
        professionalCategoryId: input.professionalCategoryId,
        credentialTypeId: input.credentialTypeId,
        isMandatory: input.isMandatory,
        owner: OWNER,
      },
      update: { isMandatory: input.isMandatory },
    });
    await recordAudit(tx, {
      action: 'credential_requirement.set',
      entityType: 'config.credential_requirements',
      entityId: saved.id,
      actorId: input.actorId,
      scopeType: 'PLATFORM',
      before: before ? { isMandatory: before.isMandatory } : undefined,
      after: {
        professionalCategoryId: saved.professionalCategoryId,
        credentialTypeId: saved.credentialTypeId,
        isMandatory: saved.isMandatory,
      },
    });
    return {
      id: saved.id,
      professionalCategoryId: saved.professionalCategoryId,
      credentialTypeId: saved.credentialTypeId,
      isMandatory: saved.isMandatory,
    };
  });
}

/** Stops asking a profession for a document. What was submitted and verified stays on record. */
export async function removeCredentialRequirement(input: { id: string; actorId: string }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.credentialRequirement.findUnique({ where: { id: input.id } });
    if (!existing) throw CredentialConfigErrors.requirementNotFound();
    await tx.credentialRequirement.delete({ where: { id: existing.id } });
    await recordAudit(tx, {
      action: 'credential_requirement.removed',
      entityType: 'config.credential_requirements',
      entityId: existing.id,
      actorId: input.actorId,
      scopeType: 'PLATFORM',
      before: {
        professionalCategoryId: existing.professionalCategoryId,
        credentialTypeId: existing.credentialTypeId,
        isMandatory: existing.isMandatory,
      },
    });
    return { removed: true };
  });
}
