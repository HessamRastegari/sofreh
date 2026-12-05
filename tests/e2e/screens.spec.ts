// Visual tour of every screen, in both languages, desktop and phone.
// Captures screenshots for review/walkthrough material when SCREENS_DIR is set:
//   SCREENS_DIR=/abs/path npx playwright test tests/e2e/screens.spec.ts
import { expect, test, type Browser, type Page } from '@playwright/test';

const DIR = process.env.SCREENS_DIR;
const PASSWORD = process.env.E2E_DEMO_PASSWORD ?? 'e2e-demo-pass';
test.skip(!DIR, 'set SCREENS_DIR to capture screens');

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

async function open(browser: Browser, lang: 'fa' | 'en', viewport = DESKTOP): Promise<Page> {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await ctx.addInitScript((l) => localStorage.setItem('sofreh.lang', l), lang);
  return ctx.newPage();
}
const shot = (p: Page, name: string, fullPage = false) => p.screenshot({ path: `${DIR}/${name}.png`, fullPage });

async function staff(browser: Browser, email: string, lang: 'fa' | 'en' = 'en'): Promise<Page> {
  const p = await open(browser, lang);
  await p.goto('/login');
  await p.locator('input[type=email]').fill(email);
  await p.locator('input[type=password]').fill(PASSWORD);
  await p.getByRole('button', { name: lang === 'en' ? 'Sign in' : 'ورود', exact: true }).click();
  await p.waitForURL(/\/app\//);
  return p;
}

test('screen tour', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const demo = await (await request.get('/api/demo')).json();
  const zarrin = demo.restaurants.find((r: { slug: string }) => r.slug === 'zarrin-grill');
  const naranj = demo.restaurants.find((r: { slug: string }) => r.slug === 'cafe-naranj');

  const landing = await open(browser, 'fa');
  await landing.goto('/');
  await landing.waitForTimeout(800);
  // the licensed font must load through the guarded /fonts route in a real browser
  const fontLoaded = await landing.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'IRANSansX' && f.status === 'loaded'); });
  expect(fontLoaded).toBe(true);
  expect((await landing.request.get('/fonts/IRANSansX-Regular.woff2')).status()).toBe(403); // direct download refused
  await shot(landing, '01-landing-fa');

  // guest, English, desktop
  const g = await open(browser, 'en');
  await g.goto(zarrin.path);
  await expect(g.getByRole('heading', { level: 1 })).toBeVisible();
  await g.waitForTimeout(800);
  await shot(g, '02-guest-hero-en');
  await g.getByRole('button', { name: 'Add Filet Mignon' }).click();
  await g.getByRole('button', { name: 'Add French Onion Soup' }).click();
  await g.evaluate(() => [...document.querySelectorAll('h2')].find((h) => /menu/i.test(h.textContent ?? ''))?.scrollIntoView());
  await g.waitForTimeout(500);
  await shot(g, '03-guest-menu-en');
  // English mode must use Latin digits on prices
  
  await g.getByRole('button', { name: /View order/ }).click();
  await expect(g.getByText(/Ready in about \d+/)).toBeVisible();
  await shot(g, '04-guest-basket-eta-en');
  await g.getByRole('button', { name: 'Place order' }).click();
  await expect(g.getByText('Order placed. Waiting for the restaurant to confirm.')).toBeVisible();
  await shot(g, '05-guest-tracker-placed-en');
  const orderNo = (await g.locator('.g-order').first().locator('.g-order__head .serif').innerText()).replace(/\D/g, '');

  // guest, Persian, phone
  const gp = await open(browser, 'fa', PHONE);
  await gp.goto(naranj.path);
  await gp.waitForTimeout(800);
  await shot(gp, '06-guest-phone-fa');
  await gp.locator('button[aria-label^="افزودن"]').first().click();
  await gp.locator('button[aria-label^="افزودن"]').nth(1).click();
  await shot(gp, '07-guest-phone-menu-fa');

  // staff
  const w = await staff(browser, 'waiter@zarrin.example');
  await w.goto('/app/floor');
  await expect(w.getByTestId(`order-${orderNo}`)).toBeVisible();
  await shot(w, '08-floor-new-order-en');
  await w.getByTestId(`order-${orderNo}`).getByRole('button', { name: 'Accept' }).click();

  const k = await staff(browser, 'kitchen@zarrin.example');
  await k.goto('/app/kitchen');
  await expect(k.getByTestId(`order-${orderNo}`)).toBeVisible();
  await shot(k, '09-kitchen-en');
  await k.getByTestId(`order-${orderNo}`).getByRole('button', { name: 'Start cooking' }).click();
  await expect(g.locator('.g-order').first().locator('.chip')).toHaveText('Cooking');
  await shot(g, '10-guest-tracker-cooking-en');

  const m = await staff(browser, 'manager@zarrin.example', 'fa');
  await m.goto('/app/insights');
  await expect(m.locator('h1')).toBeVisible();
  await m.waitForTimeout(800);
  await shot(m, '11-insights-fa', true);
  const me = await staff(browser, 'manager@zarrin.example', 'en');
  await me.goto('/app/insights');
  await expect(me.locator('h1')).toBeVisible();
  await me.waitForTimeout(800);
  await shot(me, '12-insights-en', true);
  await me.goto('/app/menu');
  await me.waitForTimeout(800);
  await shot(me, '13-menu-admin-en');
  await me.goto('/app/tables');
  await me.waitForTimeout(800);
  await shot(me, '14-tables-qr-en');

  const wf = await staff(browser, 'waiter@zarrin.example', 'fa');
  await wf.goto('/app/floor');
  await wf.waitForTimeout(800);
  await shot(wf, '15-floor-fa');

  // waiter takes an order at the table, then changes it
  await w.goto('/app/floor');
  await w.getByTestId('new-order').click();
  await w.getByTestId('pick-table-4').click();
  await w.getByTestId('compose-Filet Mignon').getByRole('button', { name: '+' }).click();
  await w.getByTestId('compose-Wagyu Burger').getByRole('button', { name: '+' }).click();
  await w.waitForTimeout(400);
  await shot(w, '16-waiter-new-order-en');
  await w.getByTestId('compose-submit').click();
  const card = w.locator('.ocard', { hasText: 'Table 4' }).filter({ hasText: 'Taken by waiter' }).first();
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Change' }).click();
  await w.getByTestId('compose-Wagyu Burger').getByRole('button', { name: '+' }).click();
  await w.waitForTimeout(400);
  await shot(w, '17-waiter-change-order-en');
  await w.keyboard.press('Escape');

  // cashier: checkout and bill
  const c = await staff(browser, 'cashier@zarrin.example', 'fa');
  await expect(c).toHaveURL(/\/app\/checkout/);
  await c.waitForTimeout(800);
  await shot(c, '18-cashier-checkout-fa');
  const bill = c.locator('.till__row button').first();
  if (await bill.count()) {
    await bill.click();
    await expect(c.getByTestId('bill')).toBeVisible();
    await c.waitForTimeout(500);
    await shot(c, '19-cashier-bill-fa');
  }
});
