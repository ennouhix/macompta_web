import { test, expect } from '@playwright/test';
import { DEMO_EMAIL, DEMO_PASSWORD, login } from './helpers';

test.describe('Authentification', () => {
  test('connexion avec le compte de démonstration puis accès au tableau de bord', async ({ page }) => {
    await login(page);
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Tableau de bord/i);
  });

  test('refuse un mot de passe incorrect avec un message traduit', async ({ page }) => {
    await page.goto('/fr/login');
    await page.fill('#email', DEMO_EMAIL);
    await page.fill('#password', 'MauvaisMotDePasse!');
    await page.click('[data-testid="login-form-submit"]');
    await expect(page.getByTestId('form-error')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/login/);
  });

  test('la page de connexion arabe est en RTL', async ({ page }) => {
    await page.goto('/ar/login');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  });

  test('le compte démo est prérempli dans l’indication de connexion', async ({ page }) => {
    await page.goto('/fr/login');
    await expect(page.getByTestId('demo-hint')).toContainText(DEMO_EMAIL);
    await expect(page.getByTestId('demo-hint')).toContainText(DEMO_PASSWORD);
  });
});
