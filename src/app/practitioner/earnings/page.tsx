'use client';

import { useQuery } from '@tanstack/react-query';
import { Printer, Wallet } from 'lucide-react';
import { api } from '@/lib/ui/api';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { AmountFigure } from '@/components/app/amount-figure';
import { Money } from '@/components/app/money';
import { MyPayoutAccount } from '@/components/app/my-payout-account';
import { StatusBadge } from '@/components/app/status-badge';
import { EmptyState, PageHeader } from '@/components/app/page-shell';
import { StaleNote } from '@/components/app/stale-note';
import { ErrorState, ListSkeleton } from '@/components/app/states';
import { formatDate, formatNaira } from '@/components/app/format';

interface Payout {
  id: string;
  amountKobo: number;
  status: string;
  providerReference: string | null;
  failureReason: string | null;
  releasedAt: string | null;
  settledAt: string | null;
  /** The date the transfer left the bank, when it was made by hand. */
  paidOn: string | null;
  createdAt: string;
}

/**
 * What the platform owes this practitioner, and what it has already paid.
 *
 * The timesheets page shows each shift at its agreed rate, but says — rightly
 * — that this is not what is credited: the facility's rate card prices night
 * and holiday hours when the shift is invoiced, and the platform's share comes
 * off then too. So until now a practitioner could see every shift they had
 * worked and not one naira they were owed.
 *
 * The owed figure is the ledger's own balance for them, not a sum this page
 * does over rows it happens to have loaded, so it cannot disagree with what
 * finance will actually pay.
 */
function owedHint(position: { heldKobo: number; awaitingKobo: number } | undefined): string {
  if (!position) return 'Approved, invoiced and not yet paid out.';
  const parts: string[] = [];
  // Said plainly, because a figure owed that cannot yet be paid looks like a mistake
  // unless somebody says why: payment waits for the facility's own payment to arrive.
  if (position.awaitingKobo > 0) {
    parts.push(
      `${formatNaira(position.awaitingKobo)} is waiting for the hospital to pay its invoice.`,
    );
  }
  if (position.heldKobo > 0) {
    parts.push(`${formatNaira(position.heldKobo)} is held while a dispute is decided.`);
  }
  return parts.length > 0 ? parts.join(' ') : 'Approved, invoiced and not yet paid out.';
}

export default function EarningsPage() {
  const earnings = useQuery({
    queryKey: ['my-earnings'],
    queryFn: () =>
      api.get<{ payouts: Payout[]; owedKobo: number; heldKobo: number; awaitingKobo: number }>(
        '/api/v1/payouts?scopeType=SELF',
      ),
  });

  const payouts = earnings.data?.payouts ?? [];
  const inFlight = payouts.filter((row) => row.status === 'PREPARED' || row.status === 'RELEASED');
  const inFlightKobo = inFlight.reduce((sum, row) => sum + row.amountKobo, 0);
  const paidKobo = payouts
    .filter((row) => row.status === 'SETTLED')
    .reduce((sum, row) => sum + row.amountKobo, 0);

  return (
    <>
      <PageHeader
        title="Earnings"
        description="What you are owed for shifts that have been approved and invoiced, and every payment made to you."
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <AmountFigure
          label="Owed to you"
          amountKobo={earnings.data?.owedKobo ?? 0}
          hint={owedHint(earnings.data)}
          isPending={earnings.isPending}
          isError={earnings.isError}
          emphasise
        />
        <AmountFigure
          label="On its way"
          amountKobo={inFlightKobo}
          hint={
            inFlight.length === 0
              ? 'No payment is being made right now.'
              : 'Prepared or sent, not yet confirmed received.'
          }
          isPending={earnings.isPending}
          isError={earnings.isError}
        />
        <AmountFigure
          label="Paid to you"
          amountKobo={paidKobo}
          hint="Every payment confirmed, all time."
          isPending={earnings.isPending}
          isError={earnings.isError}
        />
      </div>

      <Alert variant="info" className="mb-6">
        <AlertDescription>
          A shift is credited here when it is invoiced, not when it is approved — that is when the
          facility&rsquo;s rate card prices its night and holiday hours. An approved shift that is
          not here yet is waiting for the next invoice.
        </AlertDescription>
      </Alert>

      <MyPayoutAccount />

      <h2 className="mb-3 text-base font-semibold">Payments</h2>

      <StaleNote
        show={earnings.isError && Boolean(earnings.data)}
        onRetry={() => void earnings.refetch()}
        retrying={earnings.isFetching}
        what="your earnings"
      />

      {earnings.isPending ? (
        <ListSkeleton rows={2} label="Loading your payments" />
      ) : earnings.isError && !earnings.data ? (
        <ErrorState
          error={earnings.error}
          onRetry={() => void earnings.refetch()}
          retrying={earnings.isFetching}
        />
      ) : payouts.length === 0 ? (
        <EmptyState
          icon={<Wallet />}
          title="No payments yet"
          description="Each payment to you appears here, with where it has got to."
        />
      ) : (
        <div className="space-y-3">
          {payouts.map((row) => (
            <Card key={row.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
                <div className="min-w-0">
                  <p className="font-medium">
                    <Money kobo={row.amountKobo} strong />
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {row.settledAt
                      ? `${row.paidOn ? 'Paid' : 'Received'} ${formatDate(row.paidOn ?? row.settledAt)}`
                      : row.releasedAt
                        ? `Approved for payment ${formatDate(row.releasedAt)}`
                        : `Prepared ${formatDate(row.createdAt)}`}
                    {row.providerReference ? ` · ref ${row.providerReference}` : ''}
                  </p>
                  {row.failureReason ? (
                    <p className="mt-1 text-sm font-medium text-destructive-text [overflow-wrap:anywhere]">
                      Could not be paid: {row.failureReason}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-center gap-3">
                  {row.status === 'SETTLED' ? (
                    <a
                      href={`/print/payout/${row.id}`}
                      target="_blank"
                      rel="noopener"
                      className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    >
                      <Printer />
                      Print statement
                      <span className="sr-only">
                        {' '}
                        for the payment of {formatNaira(row.amountKobo)} (opens in a new tab)
                      </span>
                    </a>
                  ) : null}
                  <StatusBadge status={row.status} />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
