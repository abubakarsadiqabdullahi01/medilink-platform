import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { exportPlatformInvoices } from '@/modules/billing-settlement/application/finance-summary';
import { platformInvoiceFilterSchema } from '@/modules/billing-settlement/presentation/schemas';

/**
 * GET /api/v1/finance/invoices/export — invoices across facilities as CSV, with the filters on the
 * finance overview (status, facility name, month). Operations only; recorded as a security event.
 */
export async function GET(request: Request) {
  return handleGuardedRequest(request, {
    source: 'query',
    schema: platformInvoiceFilterSchema,
    permission: 'invoice.read',
    scope: () => ({ type: 'PLATFORM' }),
    action: async ({ input, session, context }) =>
      exportPlatformInvoices({
        ...input,
        userId: session.userId,
        correlationId: context.correlationId,
      }),
  });
}
