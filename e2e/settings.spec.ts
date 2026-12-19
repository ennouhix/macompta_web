import { test, expect } from '@playwright/test';
import { login } from './helpers';

test.describe('Paramètres — conformité v1.1', () => {
  test('onglets retenue, rétention et exercices : navigation et enregistrement', async ({ page }) => {
    await login(page);
    await page.goto('/fr/settings');

    // Guide des mentions légales rendu avec la note de la forme juridique (pas de clé manquante)
    await expect(page.getByTestId('legal-guide-note')).toContainText('SARL / SARL AU');

    // Lien d'onglet correctement localisé (pas de double préfixe /fr/fr)
    await page.getByRole('tab', { name: 'Retenue à la source' }).click();
    await expect(page).toHaveURL(/\/fr\/settings\?tab=withholding$/);
    await expect(page.getByTestId('withholding-settings-form')).toBeVisible();

    // Activation : taux 5 %, seuil 1000 MAD HT
    await page.locator('[data-testid="withholding-settings-form"] input[name="withholdingEnabled"]').check();
    await page.fill('#wh-rate', '5');
    await page.fill('#wh-threshold', '1000');
    await page.click('[data-testid="withholding-settings-form-submit"]');
    await expect(page.getByTestId('form-success')).toContainText('Paramètres de retenue enregistrés');
    await page.reload();
    await expect(page.locator('#wh-rate')).toHaveValue('5');
    await expect(page.locator('#wh-threshold')).toHaveValue('1000.00');

    // Rétention : 30 / 60 jours puis remise à 0 (illimité)
    await page.locator('[role="tab"]', { hasText: 'Rétention & archivage' }).click();
    await expect(page).toHaveURL(/\/fr\/settings\?tab=retention$/);
    await page.fill('#ret-attachments', '30');
    await page.fill('#ret-archives', '60');
    await page.click('[data-testid="retention-form-submit"]');
    await expect(page.getByTestId('form-success')).toContainText('Paramètres de rétention enregistrés');
    await page.reload();
    await expect(page.locator('#ret-attachments')).toHaveValue('30');
    await expect(page.locator('#ret-archives')).toHaveValue('60');
    await page.fill('#ret-attachments', '0');
    await page.fill('#ret-archives', '0');
    await page.click('[data-testid="retention-form-submit"]');
    await expect(page.getByTestId('form-success')).toContainText('Paramètres de rétention enregistrés');

    // Exercices : le tableau est accessible et affiche l'exercice de l'activité
    await page.getByRole('tab', { name: 'Exercices' }).click();
    await expect(page).toHaveURL(/\/fr\/settings\?tab=fiscalYears$/);
    await expect(page.getByTestId('fiscal-years-table')).toBeVisible();
    await expect(page.locator('[data-testid^="fiscal-year-"]').first()).toBeVisible();
  });
});
