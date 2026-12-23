import { handleGuardedRequest } from '@/lib/http/guarded-handler';
import { invoiceDocumentSchema } from '@/modules/billing-settlement/presentation/schemas';
import { getInvoiceDocument } from '@/modules/billing-settlement/application/invoice';

/**
 * GET /api/v1/invoices/:id?facilityId=…&scopeType=FACILITY|PLATFORM — one invoice, whole, for the
 * printed invoice and receipt. The facility's own people see what was billed to them; operations,
 * at PLATFORM, may also print a draft.
 */
export async function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return handleGuardedRequest(
    request,
    {
      source: 'query',
      schema: invoiceDocumentSchema,
      permission: 'invoice.read',
      scope: (input) =>
        input.scopeType === 'PLATFORM'
          ? { type: 'PLATFORM' }
          : { type: 'FACILITY', id: input.facilityId },
      action: async ({ input }) =>
        getInvoiceDocument({
          invoiceId: input.id,
          facilityId: input.facilityId,
          includeDrafts: input.scopeType === 'PLATFORM',
        }),
    },
    params,
  );
}
