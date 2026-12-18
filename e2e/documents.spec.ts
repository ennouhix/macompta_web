import { test, expect } from '@playwright/test';
import { createAndValidateInvoiceViaUi, createClientViaUi, login, unique } from './helpers';

test.describe('Documents commerciaux', () => {
  test('créer et valider une facture avec calcul TVA et numérotation', async ({ page }) => {
    await login(page);
    const clientName = unique('Client Facture');
    await createClientViaUi(page, clientName);
    const { id } = await createAndValidateInvoiceViaUi(page, clientName);

    await expect(page).toHaveURL(new RegExp(`/fr/documents/${id}$`));
    await expect(page.getByTestId('document-total-ttc')).toContainText(/2[.\s\u00a0\u202f]?400,00/);
    // Numéro attribué, statut validé et mention d'immuabilité
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/FA\/2026\/\d{4}/);
    await expect(page.getByText(/immuable|ne peut plus être modifié/i).first()).toBeVisible();
    await expect(page.getByTestId('document-lines')).toContainText('Prestation de conseil E2E');
    // Le brouillon n'est plus modifiable : pas de bouton d'édition
    await expect(page.getByTestId('edit-document')).toHaveCount(0);
  });

  test('télécharger le PDF français et arabe d’une facture validée', async ({ page, request }) => {
    await login(page);
    const clientName = unique('Client PDF');
    await createClientViaUi(page, clientName);
    const { id } = await createAndValidateInvoiceViaUi(page, clientName, {
      description: 'Prestation PDF E2E',
      quantity: '2',
      priceHt: '1000',
    });

    await expect(page.getByTestId('pdf-fr')).toBeVisible();
    await expect(page.getByTestId('pdf-ar')).toBeVisible();
    const frHref = await page.getByTestId('pdf-fr').getAttribute('href');
    const arHref = await page.getByTestId('pdf-ar').getAttribute('href');
    expect(frHref).toBe(`/api/documents/${id}/pdf?lang=fr`);
    expect(arHref).toBe(`/api/documents/${id}/pdf?lang=ar`);

    for (const href of [frHref!, arHref!]) {
      const res = await page.request.get(href);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('application/pdf');
      const body = await res.body();
      expect(body.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(body.length).toBeGreaterThan(2000);
    }

    // Un visiteur non authentifié n'obtient jamais le PDF
    const anonymous = await request.get(frHref!, { maxRedirects: 0 });
    expect([401, 307, 302]).toContain(anonymous.status());
  });
});
