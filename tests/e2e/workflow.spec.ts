// The primary business workflow, end to end, in real browsers:
// a guest orders from a table QR page; a waiter accepts; the kitchen cooks;
// the waiter serves and settles — and the guest's page follows every step
// live (Server-Sent Events), without reloading.
import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = process.env.E2E_DEMO_PASSWORD ?? 'e2e-demo-pass';

async function newPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => localStorage.setItem('sofreh.lang', 'en'));
  return ctx.newPage();
}

async function staffLogin(browser: Browser, email: string): Promise<Page> {
  const page = await newPage(browser);
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(/\/app\//);
  return page;
}

test('guest order travels through floor and kitchen to paid, live on every screen', async ({ browser, request }) => {
  const demo = await (await request.get('/api/demo')).json();
  const zarrin = demo.restaurants.find((r: { slug: string }) => r.slug === 'zarrin-grill');

  // --- guest orders ---------------------------------------------------------
  const guest = await newPage(browser);
  await guest.goto(zarrin.path);
  await expect(guest.getByRole('heading', { level: 1 })).toHaveText('Not all gold is worn.');
  await guest.getByRole('button', { name: 'Add Filet Mignon' }).click();
  await guest.getByRole('button', { name: 'Add French Onion Soup' }).click();
  await guest.getByRole('button', { name: /View order/ }).click();
  await expect(guest.getByText(/Ready in about \d+/)).toBeVisible();
  await expect(guest.getByText("Estimated from this kitchen's real recent orders", { exact: false })).toBeVisible();
  await guest.getByLabel('Note').fill('Filet medium-rare please');
  await guest.getByRole('button', { name: 'Place order' }).click();
  await expect(guest.getByText('Order placed. Waiting for the restaurant to confirm.')).toBeVisible();
  const tracker = guest.locator('.g-order').first();
  await expect(tracker.locator('.chip')).toHaveText('Placed');
  const orderNo = (await tracker.locator('.g-order__head .serif').innerText()).replace(/\D/g, '');

  // --- waiter accepts --------------------------------------------------------
  const waiter = await staffLogin(browser, 'waiter@zarrin.example');
  await waiter.goto('/app/floor');
  const wCard = waiter.getByTestId(`order-${orderNo}`);
  await expect(wCard).toContainText('Filet Mignon');
  await expect(wCard).toContainText('Filet medium-rare please');
  await wCard.getByRole('button', { name: 'Accept' }).click();
  await expect(tracker.locator('.chip')).toHaveText('Accepted'); // guest updated live
  await expect(tracker).toContainText(/min to go|any moment/);

  // --- kitchen cooks ----------------------------------------------------------
  const kitchen = await staffLogin(browser, 'kitchen@zarrin.example');
  await kitchen.goto('/app/kitchen');
  const kCard = kitchen.getByTestId(`order-${orderNo}`);
  await expect(kCard).toContainText('ML');
  await kCard.getByRole('button', { name: 'Start cooking' }).click();
  await expect(tracker.locator('.chip')).toHaveText('Cooking');
  await kitchen.getByTestId(`order-${orderNo}`).getByRole('button', { name: 'Mark ready' }).click();
  await expect(kitchen.getByTestId(`order-${orderNo}`)).toHaveCount(0);
  await expect(tracker.locator('.chip')).toHaveText('Ready');

  // --- waiter serves and settles ------------------------------------------------
  await expect(waiter.getByRole('region', { name: 'Ready to serve' }).getByTestId(`order-${orderNo}`)).toBeVisible(); // arrived live
  await waiter.getByTestId(`order-${orderNo}`).getByRole('button', { name: 'Served' }).click();
  await expect(tracker.locator('.chip')).toHaveText('Served');
  await waiter.getByTestId(`order-${orderNo}`).getByRole('button', { name: 'Take payment' }).click();
  await waiter.getByRole('button', { name: 'Card (POS)' }).click();
  await expect(waiter.getByTestId(`order-${orderNo}`)).toHaveCount(0);
  await expect(tracker.locator('.chip')).toHaveText('Paid');
});

test('kitchen staff cannot reach manager pages, and the API refuses them too', async ({ browser }) => {
  const kitchen = await staffLogin(browser, 'kitchen@zarrin.example');
  await expect(kitchen.getByRole('link', { name: 'Insights' })).toHaveCount(0);
  await kitchen.goto('/app/insights');
  await expect(kitchen).toHaveURL(/\/app\/kitchen/);
  const res = await kitchen.request.get('/api/insights');
  expect(res.status()).toBe(403);
});

test('two waiters racing on the same order: the second sees a conflict, not a silent overwrite', async ({ browser, request }) => {
  const demo = await (await request.get('/api/demo')).json();
  const guest = await newPage(browser);
  await guest.goto(demo.restaurants.find((r: { slug: string }) => r.slug === 'zarrin-grill').path);
  await guest.getByRole('button', { name: 'Add Truffle Fries' }).click();
  await guest.getByRole('button', { name: /View order/ }).click();
  await guest.getByRole('button', { name: 'Place order' }).click();
  const orderNo = (await guest.locator('.g-order').first().locator('.g-order__head .serif').innerText()).replace(/\D/g, '');

  const w1 = await staffLogin(browser, 'waiter@zarrin.example');
  const w2 = await staffLogin(browser, 'waiter2@zarrin.example');
  await w1.goto('/app/floor');
  await w2.goto('/app/floor');
  await expect(w2.getByTestId(`order-${orderNo}`)).toBeVisible();
  // w2's realtime connection is cut so its screen goes stale, then w1 acts
  await w2.context().route('**/api/stream', (r) => r.abort());
  await w1.getByTestId(`order-${orderNo}`).getByRole('button', { name: 'Cancel' }).click();
  await w1.getByLabel('Reason').fill('Guest changed table');
  await w1.getByRole('dialog').getByRole('button', { name: 'Cancel' }).last().click();
  await expect(w1.getByTestId(`order-${orderNo}`)).toHaveCount(0);
  await w2.getByTestId(`order-${orderNo}`).getByRole('button', { name: 'Accept' }).click();
  await expect(w2.getByText(`Order #${orderNo} was just updated by a colleague`)).toBeVisible();
  await expect(w2.getByTestId(`order-${orderNo}`)).toHaveCount(0);
});
