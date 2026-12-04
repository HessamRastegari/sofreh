// The landing film: chapters, 3D canvas, fallbacks, and the routes it hands off to.
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 900 } });

test('renders the 3D film with five chapters and no errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => localStorage.setItem('sofreh.lang', 'en'));
  await page.goto('/');

  await expect(page.locator('[data-chapter]')).toHaveCount(5);
  const canvas = page.locator('canvas.film-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-film', /full|lite/);

  // scrolling all the way down reaches the demo hand-off
  await page.locator('[data-chapter="houses"]').scrollIntoViewIfNeeded();
  const sit = page.getByRole('link', { name: /Sit at table/ }).first();
  await expect(sit).toBeVisible();
  await expect(sit).toHaveAttribute('href', /^\/t\//);
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toHaveAttribute('href', '/login');

  expect(errors).toEqual([]);
});

test('the scene actually draws geometry', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-film-ready', 'true', { timeout: 20_000 });
  const tris = Number(await page.locator('html').getAttribute('data-film-triangles'));
  expect(tris).toBeGreaterThan(1000);
});

test('falls back to photographs when WebGL is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    // @ts-expect-error test shim
    HTMLCanvasElement.prototype.getContext = function (type: string, ...rest: unknown[]) {
      if (type.startsWith('webgl')) return null;
      return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
    };
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-film', 'static');
  await expect(page.locator('canvas.film-canvas')).toHaveCount(0);
  await expect(page.locator('img.film-still').first()).toBeVisible();
  await expect(page.locator('[data-chapter]')).toHaveCount(5);
});

test('works in Persian, right to left, on a phone', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('data-film', 'lite');
  await page.locator('[data-chapter="houses"]').scrollIntoViewIfNeeded();
  await expect(page.getByRole('link', { name: /نشستن سرِ میز/ }).first()).toBeVisible();
  await ctx.close();
});
