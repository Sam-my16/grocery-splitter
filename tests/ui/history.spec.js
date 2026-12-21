import { test, expect } from '@playwright/test';
import { openApp, failOnPageErrors } from './helpers.js';

failOnPageErrors();

const bill = (id, date, title, payer, shares) =>
  ({ id, date, title, category: 'Supermercado', payer, total: Object.values(shares).reduce((a, b) => a + b, 0), items: [{ name: title, price: 1, assignedTo: Object.keys(shares) }], shares });
const bills = [
  bill('a', '2026-12-20', 'Súper Coto', 'Nubi', { Sammy: 4200, Nubi: 4200 }),
  bill('b', '2026-12-18', 'Cine', 'Sammy', { Sammy: 3000, Gabriel: 3000 }),
  bill('c', '2026-11-22', 'Sushi', 'Nubi', { Nubi: 10000, Gabriel: 11000 })
];
const row = (page, text) => page.locator('#history-list .history-item').filter({ hasText: text });

test('movements show total and my side', async ({ page }) => {
  await openApp(page, { bills }, { tab: 'Movimientos' });
  await expect(row(page, 'Súper Coto')).toContainText('pagó Nubi');
  await expect(row(page, 'Súper Coto')).toContainText('$8.400,00');
  await expect(row(page, 'Súper Coto')).toContainText('tu parte −$4.200,00');
  await expect(row(page, 'Cine')).toContainText('pagaste vos');
  await expect(row(page, 'Cine')).toContainText('te deben +$3.000,00');
  await expect(row(page, 'Sushi')).toContainText('no participaste');
});

test('filters narrow the list and the trash is one of them', async ({ page }) => {
  await openApp(page, { bills: [...bills, { ...bill('d', '2026-12-01', 'Pizza vieja', 'Sammy', { Sammy: 1, Nubi: 1 }), deleted_at: '2026-12-02T00:00:00Z' }] }, { tab: 'Movimientos' });
  const filter = name => page.getByRole('button', { name, exact: true });
  await expect(filter('Todos')).toHaveAttribute('aria-pressed', 'true');
  await filter('Pagué yo').click();
  await expect(filter('Pagué yo')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#history-list .history-item:visible')).toHaveCount(1);
  await expect(row(page, 'Cine')).toBeVisible();
  await filter('Donde estoy').click();
  await expect(page.locator('#history-list .history-item:visible')).toHaveCount(2);
  await expect(row(page, 'Sushi')).toBeHidden();
  await filter('Papelera').click();
  await expect(page.locator('#history-list')).toBeHidden();
  await expect(page.locator('#trash-list')).toContainText('Pizza vieja');
  await expect(page.locator('#trash-list').getByRole('button', { name: 'Restaurar' })).toBeVisible();
  await filter('Todos').click();
  await expect(page.locator('#history-list .history-item:visible')).toHaveCount(3);
  await expect(page.locator('#trash-list')).toBeHidden();
});

test('month card shows what was spent this month', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T12:00:00'));
  await openApp(page, { bills }, { tab: 'Movimientos' });
  await expect(page.locator('#month-total')).toHaveText('$14.400,00');
});

test('export is an icon button with an accessible name', async ({ page }) => {
  await openApp(page, { bills }, { tab: 'Movimientos' });
  await expect(page.getByRole('button', { name: 'Exportar CSV' })).toBeVisible();
});
