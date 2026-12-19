// End-to-end check of the Custom theme: pick colours in Settings → General, see them applied,
// see them kept after a reload, and see the theme switch between light and dark bases.
//
// Needs a Synapse at http://localhost:8008 with user alice / pass-alice-123, this app on :8080
// (`npm start`), and Playwright with Chromium. Run: node tests/theme/custom-colors.e2e.cjs
// DEVICE='Pixel 7' for a phone-sized screen; SHOTS=<folder> to save screenshots.
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

const HS = process.env.MATRIX_TEST_HS || 'http://localhost:8008';
const APP = process.env.APP_URL || 'http://localhost:8080';
const DEVICE = process.env.DEVICE
  ? devices[process.env.DEVICE]
  : { viewport: { width: 1100, height: 800 } };
const { SHOTS } = process.env;
const shot = (page, name) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

// The page background (folds Background.Container, on <html>) and the theme classes in use.
const resolved = (page) =>
  page.evaluate(() => ({
    page: getComputedStyle(document.documentElement).backgroundColor,
    htmlClass: document.documentElement.className,
  }));

const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

async function openGeneralSettings(page) {
  // The sidebar's user menu button shows the user's initial ("A" for alice).
  // (its text is a lowercase "a", shown uppercase by CSS)
  await page.locator('button').filter({ hasText: /^a$/i }).last().click();
  await page.getByText('User Settings', { exact: true }).first().click();
  await page.getByText('General', { exact: true }).first().click();
  await page.locator('input[data-custom-color="background"]').waitFor({ timeout: 15000 });
}

(async () => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ ...DEVICE });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.goto(`${APP}/login/${encodeURIComponent(HS)}`);
    await page.locator('input[name=usernameInput]').fill('alice');
    await page.locator('input[type=password]').fill('pass-alice-123');
    await page.getByRole('button', { name: 'Login' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
    await page.waitForTimeout(2000);

    await openGeneralSettings(page);
    await shot(page, 'theme-0-before');

    // A light custom theme: cream background, green accent.
    await page.locator('input[data-custom-color="background"]').fill('#f6efe0');
    await page.locator('input[data-custom-color="accent"]').fill('#2e6b5e');
    await page.waitForTimeout(300);
    let r = await resolved(page);
    assert.equal(r.page, rgb('#F6EFE0'), 'page background is the picked colour');
    assert.match(r.htmlClass, /custom-theme/);
    assert.ok(!/dark-theme/.test(r.htmlClass), 'a light background uses the light base theme');
    await shot(page, 'theme-1-light-custom');

    // A dark custom theme: navy background, orange accent.
    await page.locator('input[data-custom-color="background"]').fill('#14213d');
    await page.locator('input[data-custom-color="accent"]').fill('#fca311');
    await page.waitForTimeout(300);
    r = await resolved(page);
    assert.equal(r.page, rgb('#14213D'), 'dark background applied');
    assert.match(r.htmlClass, /dark-theme/, 'a dark background switches to the dark base theme');
    await shot(page, 'theme-2-dark-custom');

    // Kept after a reload.
    await page.reload();
    await page.waitForTimeout(3000);
    r = await resolved(page);
    assert.equal(r.page, rgb('#14213D'), 'colours are kept after a reload');

    // A mid-tone background is adjusted so text stays readable.
    await openGeneralSettings(page);
    await page.locator('input[data-custom-color="background"]').fill('#777777');
    await page.waitForTimeout(300);
    r = await resolved(page);
    assert.notEqual(r.page, rgb('#777777'), 'mid-grey is moved toward black or white');

    // Reset returns to the default custom colours.
    await page.getByText('Reset colours').click();
    await page.waitForTimeout(300);
    r = await resolved(page);
    assert.equal(r.page, rgb('#F4F1EA'), 'reset to the default custom colours');
    await shot(page, 'theme-3-reset');
    console.log('ok: custom colours e2e passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
