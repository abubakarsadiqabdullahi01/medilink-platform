import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { exportSubmissionsSchema } from '@/modules/credentials/presentation/schemas';
import { exportSubmissions } from '@/modules/credentials/application/submission';

/**
 * GET /api/v1/credentials/export — the review queue as CSV, with the filters and order the officer
 * has on screen. PLATFORM only: it is the operations queue, not a practitioner's own history. The
 * file comes back inside JSON, as "Download my data" does, and the browser saves it.
 */
export async function GET(request: Request) {
  return handleGuardedRequest(request, {
    source: 'query',
    schema: exportSubmissionsSchema,
    permission: 'credential.document.read',
    scope: () => ({ type: 'PLATFORM' }),
    action: async ({ input, session, context }) =>
      exportSubmissions({ ...input, userId: session.userId, correlationId: context.correlationId }),
  });
}
