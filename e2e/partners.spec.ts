import { test, expect } from '@playwright/test';
import { createClientViaUi, login, unique } from './helpers';

test.describe('Tiers', () => {
  test('créer un client avec ICE depuis le formulaire', async ({ page }) => {
    await login(page);
    const name = unique('Client E2E');
    await createClientViaUi(page, name, '001525487000061');
    await expect(page).toHaveURL(/\/fr\/partners/);
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    // La fiche client conserve l'ICE saisi
    await page.getByRole('link', { name }).first().click();
    await page.waitForURL(/\/fr\/partners\/[a-z0-9]+$/);
    await expect(page.locator('#partner-ice')).toHaveValue('001525487000061');
    await expect(page.locator('#partner-name')).toHaveValue(name);
  });

  test('un tiers sans nom valide est refusé (validation Zod)', async ({ page }) => {
    await login(page);
    await page.goto('/fr/partners/new');
    await page.fill('[data-testid="partner-name"]', 'A');
    await page.click('[data-testid="partner-form-submit"]');
    await expect(page.getByTestId('form-error')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/partners\/new/);
  });
});
