// v101: the admin changed «$1 = N credits» and the Terms page still showed the old numbers. Now Terms / Refund
// read the current tariff from /api/billing/plans.
const { test, expect } = require('@playwright/test');

test('Terms and Refund show the current tariff from the server', async ({ page }) => {
  await page.route('**/api/billing/plans', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({
    credits_per_usd: 150, free_daily: 7, fee: { percent: 5.5, fixed_usd: 0.4 },
    topup_packages: {
      starter: { net_usd: 1, credits: 150, gross_usd: 1.48 }, popular: { net_usd: 5, credits: 825, gross_usd: 5.71 },
      pro: { net_usd: 10, credits: 1800, gross_usd: 11.0 }, business: { net_usd: 20, credits: 3900, gross_usd: 21.6 } } }) }));
  await page.goto('/terms.html');
  await expect(page.locator('[data-pkg-credits="popular"]')).toHaveText('825 (+10% bonus)');
  await expect(page.locator('[data-pkg-credits="starter"]')).toHaveText('150');
  await expect(page.locator('[data-pkg-credits="business"]')).toHaveText('3,900 (+30% bonus)');
  await expect(page.locator('[data-per-usd]').first()).toHaveText('150');
  await expect(page.locator('[data-fee]')).toHaveText('5.5% + $0.40');
  await expect(page.locator('[data-starter-total]')).toHaveText('$1.48');
  await expect(page.locator('[data-free]').first()).toHaveText('7');
  await page.goto('/refund.html');
  await expect(page.locator('[data-per-usd]')).toHaveText('150');
});
