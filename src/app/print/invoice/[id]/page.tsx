import { InvoiceDocument } from './invoice-document';

/**
 * /print/invoice/:id?facilityId=…&scope=FACILITY|PLATFORM&as=invoice|receipt
 *
 * The printed invoice, or, once it is paid, its receipt. Outside the consoles on purpose: no menu,
 * no header, only the page that goes on paper.
 */
export default async function PrintInvoicePage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await props.params;
  const query = await props.searchParams;
  return (
    <InvoiceDocument
      id={id}
      facilityId={query.facilityId ?? ''}
      scope={query.scope === 'PLATFORM' ? 'PLATFORM' : 'FACILITY'}
      receipt={query.as === 'receipt'}
    />
  );
}
