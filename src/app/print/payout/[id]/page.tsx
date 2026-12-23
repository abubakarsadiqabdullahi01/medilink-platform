import { PayoutStatement } from './payout-statement';

/** /print/payout/:id — a practitioner's statement for one of their own payouts. */
export default async function PrintPayoutPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  return <PayoutStatement id={id} />;
}
