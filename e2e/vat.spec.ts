import { test, expect } from '@playwright/test';
import { login } from './helpers';

test.describe('TVA', () => {
  test('générer un rapport de TVA mensuel et consulter l’historique', async ({ page }) => {
    await login(page);
    await page.goto('/fr/vat');
    const today = new Date();
    const year = String(today.getFullYear());
    const month = String(today.getMonth() + 1);

    await page.selectOption('#vat-period-type', 'MONTHLY');
    const yearSelect = page.locator('#vat-year');
    const yearValues = await yearSelect
      .locator('option')
      .evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
    if (yearValues.includes(year)) await yearSelect.selectOption(year);
    await page.selectOption('#vat-period', month);
    await page.selectOption('#vat-regime', 'DEBITS');
    await page.click('[data-testid="vat-form-submit"]');

    await page.waitForURL(/\/fr\/vat\/[a-z0-9]+$/);
    await expect(page.getByTestId('vat-report')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/TVA/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      new RegExp(`${year}-${month.padStart(2, '0')}`),
    );
    await expect(page.getByTestId('vat-export-links')).toBeVisible();

    // Export PDF du rapport généré
    const pdfLink = page.locator('[data-testid="vat-export-links"] a').first();
    const href = await pdfLink.getAttribute('href');
    expect(href).toMatch(/\/api\/exports\/vat\/[a-z0-9]+\?format=pdf/);
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/pdf');
    const body = await res.body();
    expect(body.subarray(0, 5).toString('latin1')).toBe('%PDF-');

    // Le rapport figure dans l'historique
    await page.goto('/fr/vat');
    await expect(page.getByTestId('vat-reports-table')).toContainText(`${year}-${month.padStart(2, '0')}`);
  });

  test('un rapport trimestriel invalide (trimestre 5) est refusé', async ({ page }) => {
    await login(page);
    await page.goto('/fr/vat');
    await page.selectOption('#vat-period-type', 'QUARTERLY');
    await page.selectOption('#vat-period', '6'); // valeur > 4 refusée par Zod
    await page.click('[data-testid="vat-form-submit"]');
    await expect(page.getByTestId('form-error')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/vat$/);
  });
});
