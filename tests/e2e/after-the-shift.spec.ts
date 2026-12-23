import { expect, test, type Page } from '@playwright/test';
import { formatNaira, formatShiftWindow, formatWhen } from '../../src/components/app/format';
import { signIn, switchTo } from './support/session';
import { card, choose, eventually, expectToast, lagosLocal } from './support/ui';
import { world } from './support/world';

/**
 * After the shift: recorded, priced, submitted, approved, disputed, decided.
 *
 * The ward's network was down, so the facility records the shift by hand.
 * The worker prices it; the nurse submits; the facility approves; the nurse
 * disputes the hours; the facility's owner writes the reply the case asks of it;
 * an administrator takes the case and decides it, saying what it turned on.
 *
 * The timesheet appears through the outbox worker (ShiftCompleted), which the
 * page cannot be told about, so that one step reloads until it is there.
 */
test.describe.configure({ mode: 'serial' });

const HOUR = 60 * 60 * 1000;
const shift = () => world().afterShift;
const shiftLabel = () => formatWhen(shift().startsAt);
// How the facility's own screens (roster, timesheets) write the shift: one window, Lagos time.
const windowLabel = () => formatShiftWindow(shift().startsAt, shift().endsAt);
// Eight hours at the rate agreed when it was offered, in kobo and then naira.
const expected = () => formatNaira(8 * shift().hourlyRateKobo);

/** The nurse's timesheet for the shift: a row of the table (the desktop layout), found by who and when. */
async function facilityTimesheet(page: Page) {
  await page.goto('/facility/timesheets');
  return page
    .getByRole('row')
    .filter({ hasText: world().practitioner.fullName })
    .filter({ hasText: windowLabel() });
}

test('the ward records the shift by hand when no code could be exchanged', async ({ page }) => {
  await signIn(page, world().scheduler);
  await page.goto('/facility/roster');
  await page.getByLabel('Search by practitioner').fill(world().practitioner.fullName);
  await page.getByRole('button', { name: 'Search' }).click();

  const row = page.getByRole('row').filter({ hasText: windowLabel() });
  await row.getByRole('button', { name: 'Record by hand' }).click();

  const dialog = page.getByRole('dialog', { name: 'Record this shift by hand' });
  const from = new Date(shift().startsAt);
  await dialog.getByLabel('Checked in').fill(lagosLocal(from));
  await dialog.getByLabel('Checked out').fill(lagosLocal(new Date(from.getTime() + 8 * HOUR)));
  await dialog.getByLabel('Unpaid break (minutes)').fill('0');
  await dialog
    .getByLabel(/Why by hand/)
    .fill('Ward network was down for the whole shift; times taken from the nursing paper log.');
  await dialog.getByRole('button', { name: 'Record it' }).click();

  await expectToast(page, 'Recorded by hand');
  await expect(row.getByText(/manually corrected/i)).toBeVisible();
});

test('the nurse submits the timesheet the worker priced', async ({ page }) => {
  await signIn(page, world().practitioner);
  await page.goto('/practitioner/timesheets');

  const sheet = card(page, shiftLabel());
  const submit = sheet.getByRole('button', { name: `Submit ${expected()}` });
  await eventually(page, async () => {
    await expect(submit).toBeVisible({ timeout: 5_000 });
  });
  await expect(sheet.getByText('8h', { exact: true }).first()).toBeVisible();

  // Sending is a review: the hours are read back, and nothing goes until she says so there.
  await submit.click();
  const review = page.getByRole('dialog', { name: 'Send these hours to the facility' });
  await expect(review.getByText('8h', { exact: true })).toBeVisible();
  await review.getByRole('button', { name: 'Send to the facility' }).click();
  await expectToast(page, 'Submitted');
  await expect(submit).toBeHidden();
});

test('the facility will not reject without a reason, and approves', async ({ page }) => {
  await signIn(page, world().scheduler);
  const sheet = await facilityTimesheet(page);

  // Rejecting asks for the reason first, and the button that sends it waits for one.
  await sheet.getByRole('button', { name: /^Reject/ }).click();
  const reject = page.getByRole('dialog', { name: 'Reject this timesheet' });
  await expect(reject.getByRole('button', { name: 'Reject timesheet' })).toBeDisabled();
  await reject.getByRole('button', { name: 'Not now' }).click();
  await expect(reject).toBeHidden();

  // Approving commits the figure, so it is read back — with the person and the shift — and confirmed.
  await sheet.getByRole('button', { name: `Approve ${expected()}` }).click();
  const approve = page.getByRole('dialog', { name: 'Approve this timesheet' });
  await expect(approve.getByText(expected())).toBeVisible();
  await approve.getByRole('button', { name: 'Approve timesheet' }).click();
  await expectToast(page, 'Approved — the shift is now completed');
});

test('the nurse disputes the approved hours', async ({ page }) => {
  await signIn(page, world().practitioner);
  await page.goto('/practitioner/timesheets');

  await card(page, shiftLabel()).getByRole('button', { name: 'Dispute this' }).click();
  const dialog = page.getByRole('dialog', { name: 'Dispute this shift' });
  await choose(dialog, 'What is wrong', 'The hours are wrong');
  const open = dialog.getByRole('button', { name: 'Open the dispute' });
  await dialog.getByLabel('In your words').fill('Too short.');
  await expect(open).toBeDisabled();
  await dialog
    .getByLabel('In your words')
    .fill('I stayed ninety minutes past handover; the paper log on the ward shows it.');
  await open.click();

  await expectToast(page, 'Dispute opened');
});

test('the nurse finds the case on their own screen, with nothing yet to reply to', async ({
  page,
}) => {
  await signIn(page, world().practitioner);
  await page.goto('/practitioner/disputes');

  const row = card(page, world().facility.name).filter({ hasText: shiftLabel() });
  await expect(row.getByText('raised', { exact: false })).toContainText('by you');
  // She raised it, so the reply is the facility's to write, not hers.
  await expect(page.getByText(/waiting for your reply/)).toBeHidden();
  await row.getByRole('button', { name: 'Open' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('dispute-reply')).toContainText('is asked to reply by');
  await expect(dialog.getByLabel('Your side of it')).toBeHidden();
});

test('the facility owner is asked for a reply, and writes it', async ({ page }) => {
  await signIn(page, world().owner);
  await page.goto('/facility/disputes');

  await expect(page.getByText(/waiting for your reply/)).toBeVisible();
  const row = card(page, world().practitioner.fullName).filter({ hasText: shiftLabel() });
  // The queue draws each case as a table row and, for a phone, as a card; only one is shown.
  await expect(row.getByText(/Reply by/).filter({ visible: true })).toBeVisible();
  await row.getByRole('button', { name: 'Open' }).click();

  const dialog = page.getByRole('dialog');
  const send = dialog.getByRole('button', { name: 'Send reply' });
  await dialog.getByLabel('Your side of it').fill('Too short.');
  await expect(send).toBeDisabled();
  await dialog
    .getByLabel('Your side of it')
    .fill(
      'Handover was at the scheduled time; the ward sister signed the log at the end of shift.',
    );
  await send.click();

  await expectToast(page, 'Reply sent');
  // Written once: the form is gone and the words are on the case.
  await expect(dialog.getByTestId('dispute-reply')).toContainText('the ward sister signed the log');
  await expect(dialog.getByLabel('Your side of it')).toBeHidden();
});

test('an administrator takes the case and decides it', async ({ page }) => {
  await signIn(page, world().admin);
  await page.goto('/admin/disputes');
  await page.getByLabel('Search by practitioner or facility').fill(world().practitioner.fullName);
  await page.getByRole('button', { name: 'Search' }).click();

  await page
    .getByRole('row')
    .filter({ hasText: world().practitioner.fullName })
    .filter({ hasText: shiftLabel() })
    .getByRole('button', { name: /Open the case/ })
    .click();

  // The facility's reply is in front of the officer, beside the nurse's own account.
  await expect(page.getByTestId('dispute-reply')).toContainText('the ward sister signed the log');

  await page.getByRole('button', { name: 'Start reviewing' }).click();
  await expectToast(page, 'Marked as under review');

  await page
    .getByLabel(/Your finding/)
    .fill('The ward paper log shows handover at the scheduled time; the approved hours stand.');
  // No decision without what it turned on, and only the reasons that belong to the outcome.
  const dismiss = page.getByRole('button', { name: 'Dismiss…' });
  await expect(dismiss).toBeDisabled();
  await choose(page, 'Reason to dismiss', /The record of the shift was checked/);
  await dismiss.click();
  // A decision is read back before it is made.
  await page
    .getByRole('dialog', { name: 'Dismiss this dispute' })
    .getByRole('button', { name: 'Dismiss dispute' })
    .click();
  await expectToast(page, 'Dismissed');

  // The decision reaches the facility's side too: the shift is out of dispute.
  await switchTo(page, world().scheduler);
  await page.goto('/facility/timesheets');
  await page.getByRole('tab', { name: 'approved' }).click();
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: world().practitioner.fullName })
      .filter({ hasText: windowLabel() }),
  ).toBeVisible();
});
