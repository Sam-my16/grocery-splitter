import { test, expect } from '@playwright/test';
import { openApp, failOnPageErrors } from './helpers.js';

failOnPageErrors();

const owes = (id, debtor, payer, value, title = id) => ({ id, title, date: '2026-11-01', category: 'Comida', payer, total: value, items: [{ name: title, price: value, assignedTo: [debtor] }], shares: { [debtor]: value } });
const card = (page, text) => page.locator('#pairwise-list .debt-card').filter({ hasText: text });

async function openBalances(page, bills) {
  await openApp(page, { bills }, { tab: 'Saldos' });
}

test('my debts come first, then the others', async ({ page }) => {
  await openBalances(page, [owes('a', 'Sammy', 'Nubi', 12345.5, 'Súper'), owes('b', 'Gabriel', 'Nubi', 1200)]);
  const titles = page.locator('#pairwise-list :is(.group-title, .debt-title)');
  await expect(titles).toHaveText(['Tus deudas', 'Le debés a Nubi', 'Entre los demás', 'Gabriel le debe $1.200,00 a Nubi']);
  await expect(card(page, 'Le debés a Nubi')).toContainText('$12.345,50');
  await expect(card(page, 'Le debés a Nubi')).toContainText('1 compra pendiente');
});

test('copy writes the bare amount, then opens Mercado Pago', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openBalances(page, [owes('a', 'Sammy', 'Nubi', 12345.5)]);
  const before = page.url();
  // The label changes after a copy, so check the button by class, not by name.
  await card(page, 'Le debés a Nubi').getByRole('button', { name: 'Ir a MP para pagarle a Nubi: copia el monto y abre Mercado Pago' }).click();
  await expect(card(page, 'Le debés a Nubi').locator('.copy-btn')).toContainText('Copiado ✓');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('12345,50');
  // The browser hands mercadopago:// to the app; the page itself stays put.
  expect(page.url()).toBe(before);
});

test('copy failure is reported, not thrown', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } });
  });
  await openBalances(page, [owes('a', 'Sammy', 'Nubi', 50)]);
  await card(page, 'Le debés a Nubi').getByRole('button', { name: 'Ir a MP para pagarle a Nubi: copia el monto y abre Mercado Pago' }).click();
  await expect(card(page, 'Le debés a Nubi').locator('.copy-btn')).toContainText('No se pudo copiar');
});

test('reminder only appears where someone owes you', async ({ page }) => {
  await openBalances(page, [owes('a', 'Sammy', 'Nubi', 50), owes('b', 'Gabriel', 'Sammy', 20, 'Pan & Queso?')]);
  await expect(card(page, 'Le debés a Nubi').getByRole('link', { name: /Recordale/ })).toHaveCount(0);
  const link = card(page, 'Gabriel te debe').getByRole('link', { name: /Recordale/ });
  const href = await link.getAttribute('href');
  expect(href).not.toContain('&');
  expect(decodeURIComponent(href.split('text=')[1])).toBe('Holis, me debes $20,00 de Pan & Queso?, no te olvides');
  await expect(card(page, 'Gabriel te debe').getByRole('button', { name: /^Copiar/ })).toHaveCount(0);
});

test('simplified transfer you pay has a copy button', async ({ page }) => {
  const chain = [owes('a', 'Sammy', 'Nubi', 100), owes('b', 'Nubi', 'Gabriel', 100)];
  await openBalances(page, chain);
  const row = page.locator('#simple-list .settle-row').filter({ hasText: 'Sammy le paga $100,00 a Gabriel' });
  await expect(row.getByRole('button', { name: 'Copiar monto para Gabriel' })).toBeVisible();
});

test('simplified transfer someone else pays has no copy button', async ({ page }) => {
  await openApp(page, { bills: [owes('a', 'Sammy', 'Nubi', 100), owes('b', 'Nubi', 'Gabriel', 100)] }, { tab: 'Saldos', me: 'Nubi' });
  await expect(page.locator('#simple-list .settle-row')).toContainText('Sammy le paga');
  await expect(page.locator('#simple-list').getByRole('button', { name: /^Copiar/ })).toHaveCount(0);
});

test('a debt that rounds to one cent is shown in Saldos as on Inicio', async ({ page }) => {
  await openApp(page, {
    bills: [{ id: 'a', title: 'Pan', date: '2026-11-01', category: 'Comida', payer: 'Nubi', total: 20, items: [], shares: { Sammy: 20 / 3 } }],
    settlements: [{ id: 's', from_person: 'Sammy', to_person: 'Nubi', amount: 6.66, created_at: '2026-11-02T12:00:00Z' }]
  }, { tab: 'Saldos' });
  await expect(card(page, 'Le debés a Nubi')).toContainText('$0,01');
});
