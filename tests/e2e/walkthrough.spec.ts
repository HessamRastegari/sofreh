// The walkthrough page: both recorded videos are reachable from the landing page,
// actually stream (range requests), and the chapter list seeks the right video.
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 900 } });

test('landing links to the walkthrough page with both videos playable', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('sofreh.lang', 'en'));
  await page.goto('/');
  await page.getByTestId('nav-watch').click();
  await expect(page).toHaveURL(/\/walkthrough$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/walkthrough/i);

  const videos = page.locator('video');
  await expect(videos).toHaveCount(2);
  for (const id of ['walkthrough', 'addendum']) {
    const v = page.getByTestId(`video-${id}`);
    const src = await v.getAttribute('src');
    expect(src).toMatch(/\.mp4$/);
    // the server honours byte ranges, so the browser can seek without downloading everything
    const r = await request.get(src!, { headers: { range: 'bytes=0-1023' } });
    expect(r.status()).toBe(206);
    expect(r.headers()['content-type']).toContain('video/mp4');
    await expect.poll(() => v.evaluate((el: HTMLVideoElement) => el.duration), { timeout: 20_000 }).toBeGreaterThan(200);
  }

  // a chapter button seeks its own video
  await page.getByTestId('chapter-addendum-3').click();
  const t = await page.getByTestId('video-addendum').evaluate((el: HTMLVideoElement) => el.currentTime);
  expect(t).toBeGreaterThan(60);
  expect(await page.getByTestId('video-walkthrough').evaluate((el: HTMLVideoElement) => el.currentTime)).toBe(0);

  expect(errors).toEqual([]);
});

test('the walkthrough page reads right-to-left in Persian', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sofreh.lang', 'fa'));
  await page.goto('/walkthrough');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('ویدیو');
  await expect(page.locator('video')).toHaveCount(2);
});

test('the landing page promotes the videos on the first screen and at the end', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sofreh.lang', 'en'));
  await page.goto('/');
  // a play call-to-action in the hero, visible without scrolling
  const hero = page.getByTestId('hero-watch');
  await expect(hero).toBeInViewport();
  await expect(hero).toHaveAttribute('href', '/walkthrough');
  await expect(hero).toContainText(/Watch/);
  // highlighted link in the top bar
  await expect(page.getByTestId('nav-watch')).toBeVisible();
  // a thumbnail card in the last chapter
  await page.locator('[data-chapter="houses"]').scrollIntoViewIfNeeded();
  const card = page.getByTestId('houses-watch');
  await expect(card).toHaveAttribute('href', '/walkthrough');
  await expect(card.locator('img')).toHaveAttribute('src', /sofreh-walkthrough-fa\.jpg$/);
});
