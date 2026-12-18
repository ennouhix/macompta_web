import { test, expect } from '@playwright/test';
import { createAndValidateInvoiceViaUi, createClientViaUi, login, unique } from './helpers';

test.describe('Paiements', () => {
  test('enregistrer un paiement partiel alloué à une facture', async ({ page }) => {
    await login(page);
    const clientName = unique('Client Paiement');
    await createClientViaUi(page, clientName);
    await createAndValidateInvoiceViaUi(page, clientName);

    const reference = unique('VIR-E2E');
    await page.goto('/fr/payments/new');
    await page.selectOption('[data-testid="payment-partner"]', { label: clientName });
    const allocation = page.locator('[data-testid^="allocation-"]').first();
    await expect(allocation).toBeVisible();
    await page.fill('[data-testid="payment-amount"]', '500');
    await page.selectOption('[data-testid="payment-method"]', 'VIREMENT');
    await page.fill('#pay-ref', reference);
    await allocation.fill('500');
    await page.click('[data-testid="payment-submit"]');

    await page.waitForURL(/\/fr\/payments$/);
    await expect(page.getByTestId('payments-table')).toContainText(clientName);
    await expect(page.getByTestId('payments-table')).toContainText(reference);
    await expect(page.getByTestId('payments-table')).toContainText(/500,00/);

    // La facture passe en paiement partiel avec un solde de 1 900,00 MAD
    await page.goto('/fr/documents');
    const row = page.locator('[data-testid="documents-table"] tbody tr', { hasText: clientName }).first();
    await row.getByRole('link').first().click();
    await page.waitForURL(/\/fr\/documents\/[a-z0-9]+$/);
    await expect(page.getByText('Payé partiellement')).toBeVisible();
    await expect(page.getByTestId('document-total-ttc')).toContainText(/2[.\s\u00a0\u202f]?400,00/);
    await expect(page.locator('body')).toContainText(/1[.\s\u00a0\u202f]?900,00/);
  });

  test('validation : un paiement sans tiers est refusé', async ({ page }) => {
    await login(page);
    await page.goto('/fr/payments/new');
    await page.fill('[data-testid="payment-amount"]', '100');
    await page.click('[data-testid="payment-submit"]');
    await expect(page.getByTestId('form-error')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/payments\/new/);
  });
});
