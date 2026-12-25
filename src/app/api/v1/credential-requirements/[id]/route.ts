import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { requirementIdSchema } from '@/modules/config/credential-schemas';
import { removeCredentialRequirement } from '@/modules/config/credential-config';

/** DELETE: stop asking a profession for a document. What was verified stays on record. */
export async function DELETE(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return handleGuardedRequest(
    request,
    {
      source: 'query',
      schema: requirementIdSchema,
      permission: 'config.manage',
      scope: () => ({ type: 'PLATFORM' }),
      action: async ({ input, session }) =>
        removeCredentialRequirement({ id: input.id, actorId: session.userId }),
    },
    params,
  );
}
