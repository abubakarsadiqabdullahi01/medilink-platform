import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { updateCredentialTypeSchema } from '@/modules/config/credential-schemas';
import { updateCredentialType } from '@/modules/config/credential-config';

/** PATCH: rename a document type, or change its issuer, expiry or review period. */
export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return handleGuardedRequest(
    request,
    {
      source: 'body',
      schema: updateCredentialTypeSchema,
      permission: 'config.manage',
      scope: () => ({ type: 'PLATFORM' }),
      action: async ({ input, session }) =>
        updateCredentialType({ ...input, actorId: session.userId }),
    },
    params,
  );
}
