import { z } from 'zod';
import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { practitionersOwed } from '@/modules/billing-settlement/application/payout';

/** GET /api/v1/payouts/owed — who is owed money, most first. Operations (PLATFORM) only. */
export async function GET(request: Request) {
  return handleGuardedRequest(request, {
    source: 'query',
    schema: z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) }),
    // A read, so not payout.manage, which asks for the password again because it moves money.
    permission: 'invoice.read',
    scope: () => ({ type: 'PLATFORM' }),
    action: async ({ input }) => ({ practitioners: await practitionersOwed(input.limit) }),
  });
}
