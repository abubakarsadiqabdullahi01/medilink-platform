'use client';

import type { ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DocumentTitle } from '@/components/app/document-title';
import { LogoMark } from '@/components/app/logo';
import { watMoment } from '@/lib/wat';

/**
 * One A4 page to print or keep as a PDF: an invoice, a receipt, a payout statement.
 *
 * Always black on white, whatever theme the console is in, because it is going on paper or to
 * somebody's accounts. The bar at the top is for the screen and is not printed. "Save as PDF" is
 * the browser's own print dialog, so there is no PDF library and nothing to download first.
 */
export function PrintSheet({
  title,
  reference,
  stamp,
  children,
}: {
  /** "Invoice", "Payment receipt", "Payout statement". */
  title: string;
  /** The document's own number, under the title. */
  reference: string;
  /** A word across the top of the page when it is not an ordinary copy: DRAFT, VOID. */
  stamp?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-neutral-100 text-neutral-900 print:bg-white">
      <DocumentTitle title={`${title} ${reference}`} />
      <style>
        {'@page { size: A4; margin: 14mm; } @media print { html { color-scheme: light; } }'}
      </style>

      <div className="mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-3 px-4 py-4 print:hidden">
        <p className="text-sm text-neutral-600">
          Print it, or choose “Save as PDF” as the printer to keep a copy.
        </p>
        <Button onClick={() => window.print()}>
          <Printer />
          Print or save as PDF
        </Button>
      </div>

      <article className="relative mx-auto mb-10 max-w-[210mm] bg-white px-[14mm] py-[12mm] text-sm shadow-sm print:m-0 print:max-w-none print:p-0 print:shadow-none">
        {stamp ? (
          <p
            aria-label={`This copy is marked ${stamp}`}
            className="mb-6 rounded border-2 border-red-700 px-3 py-2 text-center text-base font-bold uppercase tracking-widest text-red-700"
          >
            {stamp}
          </p>
        ) : null}

        <header className="flex items-start justify-between gap-6 border-b border-neutral-300 pb-5">
          <div className="flex items-center gap-3">
            <LogoMark className="size-10" />
            <div>
              <p className="text-lg font-semibold">Medilink</p>
              <p className="text-neutral-600">Verified healthcare workforce</p>
            </div>
          </div>
          <div className="text-right">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-1 font-mono text-neutral-700">{reference}</p>
          </div>
        </header>

        <div className="space-y-6 pt-6">{children}</div>

        <footer className="mt-10 border-t border-neutral-300 pt-3 text-xs text-neutral-500">
          Produced from Medilink’s records on {watMoment(new Date())}. Amounts are in naira.
        </footer>
      </article>
    </div>
  );
}

/** A labelled fact in a document's heading block. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-neutral-500">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  );
}
