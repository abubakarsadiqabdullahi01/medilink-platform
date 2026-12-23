import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { exportFacilitiesSchema } from '@/modules/facilities/presentation/schemas';
import { exportFacilities } from '@/modules/facilities/application/facility';

/**
 * GET /api/v1/facilities/export — the operations list of facilities as CSV, with the filters and
 * order on screen. PLATFORM only; the file comes back inside JSON and the browser saves it.
 */
export async function GET(request: Request) {
  return handleGuardedRequest(request, {
    source: 'query',
    schema: exportFacilitiesSchema,
    permission: 'facility.read',
    scope: () => ({ type: 'PLATFORM' }),
    action: async ({ input, session, context }) =>
      exportFacilities({ ...input, userId: session.userId, correlationId: context.correlationId }),
  });
}
