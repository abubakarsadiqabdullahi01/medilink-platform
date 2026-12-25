import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', async () => {
  const { cookieJar } = await import('./support/cookie-jar');
  return { cookies: () => cookieJar };
});

import { prisma } from '@/lib/db';
import { POST as createTypeRoute } from '@/app/api/v1/credential-types/route';
import { POST as setRequirementRoute } from '@/app/api/v1/credential-requirements/route';
import { DELETE as removeRequirementRoute } from '@/app/api/v1/credential-requirements/[id]/route';
import { PATCH as updateTypeRoute } from '@/app/api/v1/credential-types/[id]/route';
import { getEligibility } from '@/modules/practitioners/application/eligibility';
import { getReferenceData } from '@/modules/config/reference';
import { issueSession } from '@/modules/auth/application/session-service';
import { clearCookies } from './support/cookie-jar';
import { buildBookingWorld, eligiblePractitioner } from './support/booking-world';
import { createUser, grant } from './support/fixtures';

/**
 * Which documents each profession must have, entered on a screen (CRE-01, CFG-01).
 *
 * The point of a requirement is the eligibility rule: required for a profession means nobody in it
 * is offered work until it is verified. So the test is that rule, end to end, not the table.
 */

function post(route: (request: Request) => Promise<Response>, url: string, body: unknown) {
  return route(
    new Request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

async function compliance() {
  const officer = await createUser({ fullName: 'Compliance Officer' });
  await grant({
    userId: officer.id,
    roleKey: 'administrator',
    permissions: ['config.manage'],
    scopeType: 'PLATFORM',
  });
  await issueSession({ userId: officer.id });
  return officer;
}

// Reference tables are not emptied between runs, so what this file creates carries the run's mark
// and is removed after each test.
const RUN = Date.now().toString(36);

beforeEach(() => clearCookies());
afterEach(async () => {
  const mine = { name: { contains: RUN } };
  await prisma.credentialRequirement.deleteMany({ where: { credentialType: mine } });
  await prisma.credentialType.deleteMany({ where: mine });
});

describe('the documents a profession must have', () => {
  it('stops a practitioner being offered work the moment a new document is required, and not when optional', async () => {
    const world = await buildBookingWorld();
    const nurse = await eligiblePractitioner(world);
    expect((await getEligibility(nurse.id)).eligible).toBe(true);
    await compliance();

    const created = await post(createTypeRoute, 'http://localhost/api/v1/credential-types', {
      name: `NMCN Annual Licence to Practise ${RUN}`,
      issuer: 'NMCN',
      expires: true,
      reviewDays: 365,
      verificationMethod: 'document_review',
    });
    expect(created.status).toBe(201);
    const type = (await created.json()) as { id: string; key: string };
    expect(type.key).toBe(`nmcn_annual_licence_to_practise_${RUN}`);

    const required = await post(
      setRequirementRoute,
      'http://localhost/api/v1/credential-requirements',
      {
        professionalCategoryId: world.categoryId,
        credentialTypeId: type.id,
        isMandatory: true,
      },
    );
    expect(required.status).toBe(200);
    const requirement = (await required.json()) as { id: string };
    const blocked = await getEligibility(nurse.id);
    expect(blocked.eligible).toBe(false);
    expect(blocked.blockers).toContain('credential_missing');

    // Optional: offered on their form, but it does not stop anybody being matched.
    await post(setRequirementRoute, 'http://localhost/api/v1/credential-requirements', {
      professionalCategoryId: world.categoryId,
      credentialTypeId: type.id,
      isMandatory: false,
    });
    expect((await getEligibility(nurse.id)).eligible).toBe(true);
    const reference = await getReferenceData();
    const listed = reference.credentialTypes.find((row) => row.id === type.id);
    expect(listed?.offeredToCategoryIds).toEqual([world.categoryId]);
    expect(listed?.requiredForCategoryIds).toEqual([]);

    const removed = await removeRequirementRoute(
      new Request(`http://localhost/api/v1/credential-requirements/${requirement.id}`, {
        method: 'DELETE',
      }),
      { params: Promise.resolve({ id: requirement.id }) },
    );
    expect(removed.status).toBe(200);
    expect(await prisma.credentialRequirement.count({ where: { credentialTypeId: type.id } })).toBe(
      0,
    );

    const actions = (
      await prisma.auditLog.findMany({
        where: { action: { startsWith: 'credential_' }, entityType: { startsWith: 'config.' } },
        orderBy: { createdAt: 'asc' },
      })
    ).map((row) => row.action);
    expect(actions).toEqual([
      'credential_type.created',
      'credential_requirement.set',
      'credential_requirement.set',
      'credential_requirement.removed',
    ]);
  });

  it('refuses a second type by the same name, and a way of checking that does not exist', async () => {
    await compliance();
    const body = {
      name: `PCN Annual Licence ${RUN}`,
      issuer: 'PCN',
      expires: true,
      reviewDays: 365,
      verificationMethod: 'document_review',
    };
    expect(
      (await post(createTypeRoute, 'http://localhost/api/v1/credential-types', body)).status,
    ).toBe(201);
    expect(
      (await post(createTypeRoute, 'http://localhost/api/v1/credential-types', body)).status,
    ).toBe(409);
    expect(
      (
        await post(createTypeRoute, 'http://localhost/api/v1/credential-types', {
          ...body,
          name: `Something else ${RUN}`,
          verificationMethod: 'telepathy',
        })
      ).status,
    ).toBe(422);
  });

  it('renames a type, keeping its key and how it is checked, and refuses a name already used', async () => {
    await compliance();
    const licence = await prisma.credentialType.create({
      data: {
        key: `mdcn_licence_${RUN}`,
        name: `MDCN Annual Practising Licence ${RUN}`,
        issuer: 'MDCN',
        verificationMethod: 'mdcn_status_check',
        owner: 'compliance',
      },
    });
    await prisma.credentialType.create({
      data: {
        key: `taken_${RUN}`,
        name: `Already Used ${RUN}`,
        issuer: 'X',
        verificationMethod: 'document_review',
        owner: 'compliance',
      },
    });
    const patch = (body: unknown) =>
      updateTypeRoute(
        new Request(`http://localhost/api/v1/credential-types/${licence.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: licence.id }) },
      );

    const renamed = await patch({
      name: `Annual Practising Licence ${RUN}`,
      issuer: 'The regulator of the profession',
      expires: true,
      reviewDays: 365,
    });
    expect(renamed.status).toBe(200);
    const after = await prisma.credentialType.findUniqueOrThrow({ where: { id: licence.id } });
    expect(after).toMatchObject({
      name: `Annual Practising Licence ${RUN}`,
      key: `mdcn_licence_${RUN}`,
      verificationMethod: 'mdcn_status_check',
    });
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'credential_type.updated', entityId: licence.id },
    });
    expect(audit.before).toMatchObject({ name: `MDCN Annual Practising Licence ${RUN}` });

    const clash = await patch({
      name: `already used ${RUN}`,
      issuer: 'Somebody',
      expires: true,
      reviewDays: 365,
    });
    expect(clash.status, await clash.clone().text()).toBe(409);
  });

  it('is refused to anybody without config.manage', async () => {
    const world = await buildBookingWorld();
    const somebody = await createUser();
    await issueSession({ userId: somebody.id });
    const type = await prisma.credentialType.findFirstOrThrow();

    const refused = await post(
      setRequirementRoute,
      'http://localhost/api/v1/credential-requirements',
      {
        professionalCategoryId: world.categoryId,
        credentialTypeId: type.id,
        isMandatory: true,
      },
    );
    expect(refused.status).toBe(403);
  });
});
