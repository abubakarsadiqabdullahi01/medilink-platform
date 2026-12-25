import { z } from 'zod';
import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { createCredentialTypeSchema } from '@/modules/config/credential-schemas';
import { createCredentialType, credentialOverview } from '@/modules/config/credential-config';

/** GET: each profession, every document type, and which is asked of whom. POST: a new type. */
export async function GET(request: Request) {
  return handleGuardedRequest(request, {
    source: 'query',
    schema: z.object({}),
    permission: 'config.manage',
    scope: () => ({ type: 'PLATFORM' }),
    action: async () => credentialOverview(),
  });
}

export async function POST(request: Request) {
  return handleGuardedRequest(request, {
    source: 'body',
    schema: createCredentialTypeSchema,
    permission: 'config.manage',
    scope: () => ({ type: 'PLATFORM' }),
    successStatus: 201,
    action: async ({ input, session }) =>
      createCredentialType({ ...input, actorId: session.userId }),
  });
}
