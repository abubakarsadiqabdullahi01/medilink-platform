'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/ui/api';
import { ErrorState } from '@/components/app/states';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate, formatMinutes, formatNaira, formatShiftWindow } from '@/components/app/format';
import { Fact, PrintSheet } from '../../print-sheet';

interface Line {
  assignmentId: string;
  practitionerName: string;
  startsAt: string | null;
  endsAt: string | null;
  hourlyRateKobo: number;
  ordinaryMinutes: number;
  nightMinutes: number;
  holidayMinutes: number;
  overtimeMinutes: number;
  onCallMinutes: number;
  amountKobo: number;
}

interface Document {
  invoice: {
    id: string;
    number: string;
    periodStart: string;
    periodEnd: string;
    grossKobo: number;
    status: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID' | string;
    issuedAt: string | null;
    paidAt: string | null;
    paymentReference: string | null;
    paymentAmountKobo: number | null;
    paidOn: string | null;
    payerName: string | null;
    lines: Line[];
  };
  facility: {
    name: string;
    cacNumber: string;
    addressLine: string;
    lgaName: string | null;
    stateName: string;
    contactPhone: string;
    contactEmail: string | null;
  };
}

/** The hours on a line, by the band they were paid in; a band with none is left out. */
function hours(line: Line): string {
  const bands: [string, number][] = [
    ['ordinary', line.ordinaryMinutes],
    ['night', line.nightMinutes],
    ['holiday', line.holidayMinutes],
    ['overtime', line.overtimeMinutes],
    ['on call', line.onCallMinutes],
  ];
  return (
    bands
      .filter(([, minutes]) => minutes > 0)
      // "19m", not "0h 19m": a band under an hour is minutes on a printed line.
      .map(([band, minutes]) => `${minutes < 60 ? `${minutes}m` : formatMinutes(minutes)} ${band}`)
      .join(', ')
  );
}

export function InvoiceDocument({
  id,
  facilityId,
  scope,
  receipt,
}: {
  id: string;
  facilityId: string;
  scope: 'FACILITY' | 'PLATFORM';
  receipt: boolean;
}) {
  const document = useQuery({
    queryKey: ['invoice-document', id, facilityId, scope],
    queryFn: () =>
      api.get<Document>(`/api/v1/invoices/${id}?facilityId=${facilityId}&scopeType=${scope}`),
    retry: false,
  });

  if (document.isPending) {
    return (
      <div className="mx-auto max-w-[210mm] space-y-4 p-10">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (document.isError) {
    return (
      <div className="mx-auto max-w-xl p-10">
        <ErrorState error={document.error} onRetry={() => void document.refetch()} />
      </div>
    );
  }

  const { invoice, facility } = document.data;
  const paid = invoice.status === 'PAID';
  // A receipt is for money that arrived; asked for one on an unpaid invoice, the invoice is shown.
  const asReceipt = receipt && paid;
  const stamp =
    invoice.status === 'DRAFT'
      ? 'Draft: not a bill'
      : invoice.status === 'VOID'
        ? 'Void: not payable'
        : undefined;
  const where = [facility.addressLine, facility.lgaName, facility.stateName]
    .filter(Boolean)
    .join(', ');

  return (
    <PrintSheet
      title={asReceipt ? 'Payment receipt' : 'Invoice'}
      reference={invoice.number}
      stamp={stamp}
    >
      <section className="grid grid-cols-2 gap-6">
        <div>
          <h2 className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            {asReceipt ? 'Received from' : 'Billed to'}
          </h2>
          <p className="mt-1 text-base font-semibold">{facility.name}</p>
          <p>{where}</p>
          <p>CAC {facility.cacNumber}</p>
          <p>
            {facility.contactPhone}
            {facility.contactEmail ? ` · ${facility.contactEmail}` : ''}
          </p>
        </div>
        <dl className="grid grid-cols-2 content-start gap-3">
          <Fact label="Invoice">{invoice.number}</Fact>
          <Fact label="Status">
            {invoice.status.charAt(0) + invoice.status.slice(1).toLowerCase()}
          </Fact>
          <Fact label="Work done">
            {formatDate(invoice.periodStart)} to {formatDate(invoice.periodEnd)}
          </Fact>
          <Fact label="Issued">
            {invoice.issuedAt ? formatDate(invoice.issuedAt) : 'Not yet issued'}
          </Fact>
        </dl>
      </section>

      {asReceipt ? (
        <section className="rounded border border-neutral-300 p-4">
          <h2 className="font-semibold">Payment received</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Fact label="Amount">{formatNaira(invoice.paymentAmountKobo)}</Fact>
            <Fact label="Arrived on">{invoice.paidOn ? formatDate(invoice.paidOn) : '—'}</Fact>
            <Fact label="Bank reference">{invoice.paymentReference ?? '—'}</Fact>
            <Fact label="Paid by">{invoice.payerName ?? '—'}</Fact>
          </dl>
          <p className="mt-3 text-neutral-600">
            Recorded by Medilink against invoice {invoice.number}, for the shifts listed below.
          </p>
        </section>
      ) : null}

      <section>
        <h2 className="sr-only">Shifts billed</h2>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-neutral-400 text-xs uppercase tracking-wide text-neutral-500">
              <th scope="col" className="py-2 pr-3 font-medium">
                Shift
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Practitioner
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Hours
              </th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">
                Rate / hour
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((line) => (
              <tr
                key={line.assignmentId}
                className="break-inside-avoid border-b border-neutral-200 align-top"
              >
                <td className="py-2 pr-3">
                  {line.startsAt ? formatShiftWindow(line.startsAt, line.endsAt) : '—'}
                </td>
                <td className="py-2 pr-3">{line.practitionerName}</td>
                <td className="py-2 pr-3">{hours(line)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">
                  {formatNaira(line.hourlyRateKobo)}
                </td>
                <td className="py-2 text-right tabular-nums">{formatNaira(line.amountKobo)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} className="pr-3 pt-3 text-right font-semibold">
                {asReceipt ? 'Invoice total' : paid ? 'Total (paid)' : 'Total due'}
              </td>
              <td className="pt-3 text-right text-base font-semibold tabular-nums">
                {formatNaira(invoice.grossKobo)}
              </td>
            </tr>
          </tfoot>
        </table>
        <p className="mt-2 text-xs text-neutral-500">
          {invoice.lines.length} {invoice.lines.length === 1 ? 'shift' : 'shifts'}. Night and
          holiday hours are paid at the rates in force when each shift was booked.
        </p>
      </section>

      {!asReceipt && invoice.status === 'ISSUED' ? (
        <p className="rounded bg-neutral-100 p-3">
          Please quote <strong>{invoice.number}</strong> as the reference when you pay. It shows as
          paid once Medilink has recorded your transfer.
        </p>
      ) : null}
    </PrintSheet>
  );
}
