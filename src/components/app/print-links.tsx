import { Printer, ReceiptText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';

/**
 * The printable copies of one invoice: the invoice itself, and once it is paid, its receipt. Each
 * opens its own tab (the page to print has no console around it), and says which invoice it is, since
 * a list holds many and "Print invoice" alone would not tell a screen reader user which.
 */
export function InvoicePrintLinks({
  invoiceId,
  invoiceNumber,
  facilityId,
  paid,
  scope = 'FACILITY',
  className,
}: {
  invoiceId: string;
  invoiceNumber: string;
  facilityId: string;
  paid: boolean;
  scope?: 'FACILITY' | 'PLATFORM';
  className?: string;
}) {
  const base = `/print/invoice/${invoiceId}?facilityId=${facilityId}&scope=${scope}`;
  const link = buttonVariants({ variant: 'outline', size: 'sm' });
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      <a href={base} target="_blank" rel="noopener" className={link}>
        <Printer />
        Print invoice
        <span className="sr-only"> {invoiceNumber} (opens in a new tab)</span>
      </a>
      {paid ? (
        <a href={`${base}&as=receipt`} target="_blank" rel="noopener" className={link}>
          <ReceiptText />
          Print receipt
          <span className="sr-only"> for {invoiceNumber} (opens in a new tab)</span>
        </a>
      ) : null}
    </div>
  );
}
