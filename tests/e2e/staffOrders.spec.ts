// A waiter takes an order at the table, changes it before the kitchen starts,
// the kitchen cooks it, and the cashier prints the bill and takes payment.
import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = process.env.E2E_DEMO_PASSWORD ?? 'e2e-demo-pass';

async function staffLogin(browser: Browser, email: string): Promise<Page> {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem('sofreh.lang', 'en'));
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(/\/app\//);
  return page;
}

test('waiter order → edit → kitchen → served → cashier bill and payment', async ({ browser }) => {
  const waiter = await staffLogin(browser, 'waiter@zarrin.example');
  await waiter.goto('/app/floor');
  await waiter.getByTestId('new-order').click();
  await waiter.getByTestId('pick-table-7').click();
  const steak = waiter.getByTestId('compose-Filet Mignon');
  await steak.getByRole('button', { name: '+' }).click();
  await steak.getByRole('button', { name: '+' }).click();
  await waiter.getByTestId('compose-submit').click();
  await expect(waiter.getByText(/Order #\d+ sent to the kitchen\./)).toBeVisible();

  const card = waiter.locator('.ocard', { hasText: 'Table 7' }).filter({ hasText: 'Taken by waiter' }).first();
  await expect(card).toContainText('2× Filet Mignon');
  await expect(card.locator('.chip')).toHaveText('Accepted');
  const orderNo = (await card.locator('.ocard__no').innerText()).replace(/\D/g, '');

  // change it before the kitchen starts
  await card.getByRole('button', { name: 'Change' }).click();
  await waiter.getByTestId('compose-Filet Mignon').getByRole('button', { name: '−' }).click();
  await waiter.getByTestId('compose-submit').click();
  await expect(waiter.getByText(`Order #${orderNo} updated.`)).toBeVisible();
  await expect(waiter.getByTestId(`order-${orderNo}`)).toContainText('1× Filet Mignon');

  // kitchen sees the changed order and cooks it
  const kitchen = await staffLogin(browser, 'kitchen@zarrin.example');
  await kitchen.goto('/app/kitchen');
  const kCard = kitchen.getByTestId(`order-${orderNo}`);
  await expect(kCard).toContainText('1× Filet Mignon');
  await kCard.getByRole('button', { name: 'Start cooking' }).click();
  await kCard.getByRole('button', { name: 'Ready' }).click();

  // once cooking started the waiter can no longer change it; serve it
  const wCard = waiter.getByTestId(`order-${orderNo}`);
  await expect(wCard.getByRole('button', { name: 'Change' })).toHaveCount(0);
  await wCard.getByRole('button', { name: 'Served' }).click();

  // cashier settles
  const cashier = await staffLogin(browser, 'cashier@zarrin.example');
  await expect(cashier).toHaveURL(/\/app\/checkout/);
  await expect(cashier.getByRole('link', { name: 'Floor' })).toHaveCount(0);
  const row = cashier.getByTestId(`till-order-${orderNo}`);
  await expect(cashier.getByTestId('till-7')).toContainText(`#${orderNo}`);
  await row.getByRole('button', { name: 'Bill' }).click();
  const bill = cashier.getByTestId('bill');
  await expect(bill).toContainText('Zarrin Grill');
  await expect(bill).toContainText('Filet Mignon');
  await expect(bill).toContainText('Total');
  await cashier.getByTestId('pay-cash').click();
  await expect(row).toHaveCount(0);
});
