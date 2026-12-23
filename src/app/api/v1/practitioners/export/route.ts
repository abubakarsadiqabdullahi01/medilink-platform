import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { exportPractitioners } from '@/modules/practitioners/application/directory';
import { practitionerFilterSchema } from '@/modules/practitioners/presentation/schemas';

/**
 * GET /api/v1/practitioners/export — the practitioner list as CSV, with the tab, search and order on
 * screen. PLATFORM only; recorded as a security event.
 */
export async function GET(request: Request) {
  return handleGuardedRequest(request, {
    source: 'query',
    schema: practitionerFilterSchema,
    permission: 'practitioner.profile.read',
    scope: () => ({ type: 'PLATFORM' }),
    action: async ({ input, session, context }) =>
      exportPractitioners({ ...input, userId: session.userId, correlationId: context.correlationId }),
  });
}
