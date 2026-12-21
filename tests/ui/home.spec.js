import { test, expect } from '@playwright/test';
import { openApp, failOnPageErrors } from './helpers.js';

failOnPageErrors();

const bill = (id, date, title, payer, shares, category = 'Supermercado') =>
  ({ id, date, title, category, payer, total: Object.values(shares).reduce((a, b) => a + b, 0), items: [], shares });
const fixtures = {
  bills: [
    bill('a', '2026-12-01', 'Súper', 'Nubi', { Sammy: 100, Nubi: 100 }),
    bill('b', '2026-12-02', 'Cine', 'Sammy', { Sammy: 30, Gabriel: 30 }, 'Salidas')
  ]
};

test('home shows the personal balance with words, not only colour', async ({ page }) => {
  await openApp(page, fixtures);
  await expect(page.getByRole('tab', { name: 'Inicio', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#hero-amount')).toHaveText('−$70,00');
  await expect(page.locator('#hero-state')).toHaveText('Debés en total');
});

test('home says you are even when nothing is owed', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#hero-state')).toHaveText('Estás al día');
  await expect(page.locator('#hero-amount')).toHaveText('$0,00');
});

test('home lists each person with copy and reminder actions', async ({ page }) => {
  await openApp(page, fixtures);
  const nubi = page.locator('#home-people .person-row', { hasText: 'Nubi' });
  await expect(nubi).toContainText('Le debés');
  await expect(nubi).toContainText('$100,00');
  await expect(nubi.getByRole('button', { name: 'Ir a MP para pagarle a Nubi: copia el monto y abre Mercado Pago' })).toBeVisible();
  await expect(nubi.getByRole('link', { name: /Recordale/ })).toHaveCount(0);
  const gabriel = page.locator('#home-people .person-row', { hasText: 'Gabriel' });
  await expect(gabriel).toContainText('Te debe');
  await expect(gabriel.getByRole('button', { name: /^Copiar/ })).toHaveCount(0);
  const href = await gabriel.getByRole('link', { name: /Recordale/ }).getAttribute('href');
  expect(decodeURIComponent(href.split('text=')[1])).toBe('Holis, me debes $30,00 de Cine, no te olvides');
});

test('recent movements show my side of the last five purchases I am in', async ({ page }) => {
  const bills = Array.from({ length: 7 }, (_, i) => bill(`m${i}`, `2026-12-0${i + 1}`, `Compra ${i + 1}`, i % 2 ? 'Sammy' : 'Nubi', { Sammy: 10, Nubi: 10 }));
  bills.push(bill('x', '2026-12-09', 'Sin mí', 'Nubi', { Nubi: 5, Gabriel: 5 }));
  await openApp(page, { bills });
  const rows = page.locator('#home-recent .tx-row');
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText('Compra 7');
  await expect(rows.first()).toContainText('−$10,00');
  await expect(rows.nth(1)).toContainText('+$10,00');
  await expect(page.locator('#home-recent')).not.toContainText('Sin mí');
});

test('quick actions open Nueva and Saldos', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Nueva compra' }).click();
  await expect(page.getByRole('tab', { name: 'Nueva', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Inicio', exact: true }).click();
  await page.getByRole('button', { name: 'Saldar' }).click();
  await expect(page.getByRole('tab', { name: 'Saldos', exact: true })).toHaveAttribute('aria-selected', 'true');
});

test('the balance card does not suggest a monthly balance', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00'));
  await openApp(page, fixtures);
  await expect(page.locator('#home .hero')).not.toContainText('dic');
});
