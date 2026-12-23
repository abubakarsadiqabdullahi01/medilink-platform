import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', async () => {
  const { cookieJar } = await import('./support/cookie-jar');
  return { cookies: () => cookieJar };
});

import { prisma } from '@/lib/db';
import { GET as listQueue } from '@/app/api/v1/credentials/route';
import { GET as exportQueue } from '@/app/api/v1/credentials/export/route';
import { issueSession } from '@/modules/auth/application/session-service';
import { clearCookies } from './support/cookie-jar';
import { createCredentialType, createUser, grant } from './support/fixtures';

/**
 * The operations queue sorted on the server and taken out as a file.
 *
 * Sorting is done by the database, not the browser, so the order holds across pages: the
 * oldest submission is on the first page when the officer asks for it, not on the last.
 */

async function call(
  route: (request: Request) => Promise<Response>,
  path: string,
  query: Record<string, string>,
) {
  const response = await route(
    new Request(`http://localhost${path}?${new URLSearchParams(query)}`),
  );
  return { status: response.status, body: await response.json() };
}

async function officer() {
  const user = await createUser({ fullName: 'Queue Officer' });
  await grant({
    userId: user.id,
    roleKey: 'compliance_officer',
    permissions: ['credential.review', 'credential.document.read'],
    scopeType: 'PLATFORM',
  });
  await issueSession({ userId: user.id });
  return user;
}

/** Three waiting submissions, made a day apart, from practitioners whose names sort the other way. */
async function queue() {
  const type = await createCredentialType({ name: 'Practising licence' });
  const made = [];
  for (const [index, name] of ['Zainab Musa', 'Musa Bello', 'Ada Obi'].entries()) {
    const user = await createUser({ fullName: name });
    made.push(
      await prisma.credentialSubmission.create({
        data: {
          userId: user.id,
          credentialTypeId: type.id,
          referenceNumber: `REF-${index}`,
          createdAt: new Date(Date.UTC(2026, 10, 1 + index, 9)),
        },
      }),
    );
  }
  return { type, made };
}

const names = (body: { submissions: { practitionerName: string }[] }) =>
  body.submissions.map((row) => row.practitionerName);

beforeEach(() => clearCookies());

describe('sorting the queue', () => {
  it('is newest first unless asked, and oldest first across pages when asked', async () => {
    await queue();
    await officer();
    const base = { scopeType: 'PLATFORM', status: 'PENDING' };

    expect(names((await call(listQueue, '/api/v1/credentials', base)).body)).toEqual([
      'Ada Obi',
      'Musa Bello',
      'Zainab Musa',
    ]);

    const first = await call(listQueue, '/api/v1/credentials', {
      ...base,
      sort: 'submitted',
      dir: 'asc',
      limit: '2',
    });
    expect(names(first.body)).toEqual(['Zainab Musa', 'Musa Bello']);
    const second = await call(listQueue, '/api/v1/credentials', {
      ...base,
      sort: 'submitted',
      dir: 'asc',
      limit: '2',
      cursor: first.body.nextCursor,
    });
    expect(names(second.body)).toEqual(['Ada Obi']);
  });

  it('sorts by the practitioner’s name, and the cursor follows that order', async () => {
    await queue();
    await officer();
    const query = {
      scopeType: 'PLATFORM',
      status: 'PENDING',
      sort: 'practitioner',
      dir: 'asc',
      limit: '2',
    };

    const first = await call(listQueue, '/api/v1/credentials', query);
    expect(names(first.body)).toEqual(['Ada Obi', 'Musa Bello']);
    const second = await call(listQueue, '/api/v1/credentials', {
      ...query,
      cursor: first.body.nextCursor,
    });
    expect(names(second.body)).toEqual(['Zainab Musa']);
  });

  it('refuses a column it cannot sort by', async () => {
    await officer();
    const result = await call(listQueue, '/api/v1/credentials', {
      scopeType: 'PLATFORM',
      sort: 'phone',
    });
    expect(result.status).toBe(422);
  });
});

describe('exporting the queue', () => {
  it('is every matching row in the order on screen, as CSV, and is recorded as a security event', async () => {
    await queue();
    const me = await officer();

    const result = await call(exportQueue, '/api/v1/credentials/export', {
      scopeType: 'PLATFORM',
      status: 'PENDING',
      sort: 'practitioner',
      dir: 'asc',
      search: 'a',
    });

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ rows: 3, truncated: false });
    expect(result.body.filename).toMatch(/^medilink-credentials-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = (result.body.csv as string).replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe(
      'Practitioner,Phone,Credential,Status,Reference,Document,Submitted (WAT),Reviewed (WAT),Expires',
    );
    expect(lines.slice(1).map((line) => line.split(',')[0])).toEqual([
      'Ada Obi',
      'Musa Bello',
      'Zainab Musa',
    ]);
    // Lagos time, in a form a spreadsheet sorts as a date: 09:00 UTC is 10:00 WAT.
    expect(lines[3]).toContain('2026-11-01 10:00');

    const [event] = await prisma.securityEvent.findMany({
      where: { kind: 'credential.queue_exported' },
    });
    expect(event?.userId).toBe(me.id);
    expect(event?.detail).toMatchObject({
      status: 'PENDING',
      rows: 3,
      truncated: false,
      searched: true,
    });
    // The search may be a phone number, so only the fact of it is kept.
    expect(JSON.stringify(event?.detail)).not.toContain('"a"');
  });

  it('writes a name that looks like a formula as text', async () => {
    const type = await createCredentialType({ name: 'Practising licence' });
    const user = await createUser({ fullName: '=HYPERLINK("http://x","click")' });
    await prisma.credentialSubmission.create({
      data: { userId: user.id, credentialTypeId: type.id },
    });
    await officer();

    const result = await call(exportQueue, '/api/v1/credentials/export', { scopeType: 'PLATFORM' });
    expect(result.body.csv).toContain(`"'=HYPERLINK(""http://x"",""click"")"`);
  });

  it('is refused to a practitioner, who has no operations queue', async () => {
    const user = await createUser();
    await grant({
      userId: user.id,
      roleKey: 'practitioner',
      permissions: ['credential.submit', 'credential.document.read'],
      scopeType: 'SELF',
      scopeId: user.id,
    });
    await issueSession({ userId: user.id });

    const result = await call(exportQueue, '/api/v1/credentials/export', { scopeType: 'PLATFORM' });
    expect(result.status).toBe(403);
    expect(await prisma.securityEvent.count({ where: { kind: 'credential.queue_exported' } })).toBe(
      0,
    );
  });
});
