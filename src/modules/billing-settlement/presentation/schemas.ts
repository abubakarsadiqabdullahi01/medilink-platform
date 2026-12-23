import { z } from 'zod';

const uuid = z.string().uuid();

export const generateInvoiceSchema = z.object({
  facilityId: uuid,
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
});
export type GenerateInvoiceInput = z.infer<typeof generateInvoiceSchema>;

export const listInvoicesSchema = z.object({
  facilityId: uuid,
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: uuid.optional(),
  billedOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

export const invoiceActionSchema = z.object({ id: uuid, facilityId: uuid });
export type InvoiceActionInput = z.infer<typeof invoiceActionSchema>;

/**
 * One invoice, whole, for the printed copy. FACILITY is the facility's own people, who are shown
 * only what was billed to them; PLATFORM is operations, who may also print a draft.
 */
export const invoiceDocumentSchema = z.object({
  id: uuid,
  facilityId: uuid,
  scopeType: z.enum(['FACILITY', 'PLATFORM']).default('FACILITY'),
});
export type InvoiceDocumentInput = z.infer<typeof invoiceDocumentSchema>;

/**
 * A payment is recorded with what makes it checkable: the bank's reference, how
 * much arrived, when and from whom. Whether the amount is the invoice's and the
 * date is plausible is the application's to say, so it can say why.
 */
export const recordPaymentSchema = invoiceActionSchema.extend({
  paymentReference: z.string().trim().min(1).max(200),
  amountKobo: z.coerce.number().int().positive(),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Write the date as year-month-day.'),
  payerName: z.string().trim().min(1).max(300),
});
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;

export const voidInvoiceSchema = invoiceActionSchema.extend({
  reason: z.string().trim().min(10).max(500),
});

export const preparePayoutSchema = z.object({ practitionerId: uuid });

export const payoutIdSchema = z.object({ id: uuid });

/**
 * A transfer made by hand, as finance record it. What counts as a plausible
 * reference and date is the application's to say, so it can say why.
 */
export const settlePayoutSchema = payoutIdSchema.extend({
  bankReference: z.string().trim().min(1).max(200),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Write the date as year-month-day.'),
});

/** Failing or cancelling a payout says why, once, and the reason is kept with it. */
export const payoutReasonSchema = payoutIdSchema.extend({
  reason: z.string().trim().min(1).max(500),
});

export const myPayoutsSchema = z.object({
  scopeType: z.enum(['SELF', 'PLATFORM']),
  scopeId: uuid.optional(),
});

/** The finance overview's invoice filters, shared by the list and its CSV export. */
export const platformInvoiceFilterSchema = z.object({
  status: z.enum(['DRAFT', 'ISSUED', 'PAID']).optional(),
  search: z.string().trim().max(120).optional(),
  /** Work that started in this month, Lagos time. */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Write the month as year-month.')
    .optional(),
});
