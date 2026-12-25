import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { setCredentialRequirementSchema } from '@/modules/config/credential-schemas';
import { setCredentialRequirement } from '@/modules/config/credential-config';

/** POST: ask a profession for a document, as required or optional, or change which. */
export async function POST(request: Request) {
  return handleGuardedRequest(request, {
    source: 'body',
    schema: setCredentialRequirementSchema,
    permission: 'config.manage',
    scope: () => ({ type: 'PLATFORM' }),
    action: async ({ input, session }) =>
      setCredentialRequirement({ ...input, actorId: session.userId }),
  });
}
