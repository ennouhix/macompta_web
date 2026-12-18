import { expect, type Page } from '@playwright/test';

export const DEMO_EMAIL = 'demo@macompta.ma';
export const DEMO_PASSWORD = 'Demo2026!';

export function unique(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`;
}

export async function login(page: Page, locale = 'fr'): Promise<void> {
  await page.goto(`/${locale}/login`);
  await page.fill('#email', DEMO_EMAIL);
  await page.fill('#password', DEMO_PASSWORD);
  await page.click('[data-testid="login-form-submit"]');
  await page.waitForURL(new RegExp(`/${locale}/dashboard`));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

export async function createClientViaUi(page: Page, name: string, ice?: string): Promise<void> {
  await page.goto('/fr/partners/new');
  await page.fill('[data-testid="partner-name"]', name);
  if (ice) await page.fill('[data-testid="partner-ice"]', ice);
  await page.click('[data-testid="partner-form-submit"]');
  await page.waitForURL('**/fr/partners');
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
}

export async function createAndValidateInvoiceViaUi(
  page: Page,
  clientName: string,
  opts: { description?: string; quantity?: string; priceHt?: string } = {},
): Promise<{ id: string }> {
  await page.goto('/fr/documents/new?type=INVOICE');
  await page.selectOption('[data-testid="doc-partner"]', { label: clientName });
  await page.fill('[data-testid="line-description-0"]', opts.description ?? 'Prestation de conseil E2E');
  await page.fill('[data-testid="line-unit-0"]', 'U');
  await page.fill('[data-testid="line-quantity-0"]', opts.quantity ?? '2');
  await page.fill('[data-testid="line-price-0"]', opts.priceHt ?? '1000');

  // Choisit explicitement une taxe standard à 20 % (paramétrable en base)
  const taxSelect = page.locator('[data-testid="line-tax-0"]');
  const options = await taxSelect
    .locator('option')
    .evaluateAll((els) =>
      els.map((el) => ({ value: (el as HTMLOptionElement).value, text: el.textContent ?? '' })),
    );
  const tax20 = options.find((o) => /20\s*%/.test(o.text) && !/exon/i.test(o.text));
  if (tax20) await taxSelect.selectOption(tax20.value);

  await expect(page.getByTestId('doc-total-ttc')).toContainText(/2[.\s\u00a0\u202f]?400,00/);
  await page.click('[data-testid="save-validate"]');
  await page.waitForURL(/\/fr\/documents\/[a-z0-9]+$/);
  const id = page.url().split('/').pop()!;
  await expect(page.getByTestId('document-actions')).toBeVisible();
  return { id };
}
