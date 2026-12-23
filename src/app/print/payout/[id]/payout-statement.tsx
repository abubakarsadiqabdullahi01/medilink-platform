'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/ui/api';
import type { SessionState } from '@/lib/ui/session';
import { ErrorState } from '@/components/app/states';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate, formatNaira } from '@/components/app/format';
import { Fact, PrintSheet } from '../../print-sheet';

interface Payout {
  id: string;
  amountKobo: number;
  status: 'PREPARED' | 'RELEASED' | 'SETTLED' | 'FAILED' | 'CANCELLED' | string;
  providerReference: string | null;
  releasedAt: string | null;
  settledAt: string | null;
  paidOn: string | null;
  createdAt: string;
}

const STATUS_WORDS: Record<string, string> = {
  PREPARED: 'Being prepared',
  RELEASED: 'Sent, awaiting the bank',
  SETTLED: 'Paid',
  FAILED: 'Not paid: the transfer failed',
  CANCELLED: 'Not paid: withdrawn before it was sent',
};

/**
 * One payout as a statement the practitioner can keep, for a bank, a landlord or their own records.
 * Read from their own payouts (SELF): nobody prints somebody else's here.
 */
export function PayoutStatement({ id }: { id: string }) {
  const data = useQuery({
    queryKey: ['payout-statement', id],
    queryFn: async () => {
      const [session, mine] = await Promise.all([
        api.get<SessionState>('/api/v1/auth/session'),
        api.get<{ payouts: Payout[] }>('/api/v1/payouts?scopeType=SELF'),
      ]);
      const payout = mine.payouts.find((row) => row.id === id);
      if (!payout) throw new Error('This payout is not one of yours, or it no longer exists.');
      return { payee: session.user, payout };
    },
    retry: false,
  });

  if (data.isPending) {
    return (
      <div className="mx-auto max-w-[210mm] space-y-4 p-10">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (data.isError) {
    return (
      <div className="mx-auto max-w-xl p-10">
        <ErrorState error={data.error} onRetry={() => void data.refetch()} />
      </div>
    );
  }

  const { payee, payout } = data.data;
  const notPaid = payout.status === 'FAILED' || payout.status === 'CANCELLED';
  const paidAt = payout.paidOn ?? payout.settledAt;
  const reference = `PO-${payout.id.slice(0, 8).toUpperCase()}`;

  return (
    <PrintSheet
      title="Payout statement"
      reference={reference}
      stamp={notPaid ? 'Not paid' : undefined}
    >
      <section className="grid grid-cols-2 gap-6">
        <div>
          <h2 className="text-xs font-medium uppercase tracking-wide text-neutral-500">Paid to</h2>
          <p className="mt-1 text-base font-semibold">{payee.fullName}</p>
          <p>{payee.phone}</p>
          <p className="mt-1 text-neutral-600">
            Into the bank account on record with Medilink when it was paid.
          </p>
        </div>
        <dl className="grid grid-cols-2 content-start gap-3">
          <Fact label="Status">{STATUS_WORDS[payout.status] ?? payout.status}</Fact>
          <Fact label="Prepared">{formatDate(payout.createdAt)}</Fact>
          <Fact label="Sent">{payout.releasedAt ? formatDate(payout.releasedAt) : '—'}</Fact>
          <Fact label="Paid">
            {paidAt && payout.status === 'SETTLED' ? formatDate(paidAt) : '—'}
          </Fact>
        </dl>
      </section>

      <section className="rounded border border-neutral-300 p-4">
        <dl className="grid grid-cols-2 gap-3">
          <Fact label="Amount">
            <span className="text-xl font-semibold tabular-nums">
              {formatNaira(payout.amountKobo)}
            </span>
          </Fact>
          <Fact label="Bank reference">{payout.providerReference ?? '—'}</Fact>
        </dl>
      </section>

      <p className="text-neutral-600">
        This is what Medilink paid you for approved shifts, after any fee. The shifts it covers are
        in your earnings in the app.
      </p>
    </PrintSheet>
  );
}
