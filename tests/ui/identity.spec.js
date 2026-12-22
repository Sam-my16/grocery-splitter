import { test, expect } from '@playwright/test';
import { openApp, failOnPageErrors } from './helpers.js';

failOnPageErrors();

const who = page => page.locator('#who-card');

test('a device without an identity asks who you are before showing Inicio', async ({ page }) => {
  await openApp(page, {}, { me: null });
  await expect(who(page)).toBeVisible();
  for (const name of ['Sammy', 'Nubi', 'Gabriel']) await expect(who(page).getByRole('button', { name, exact: true })).toBeVisible();
  await who(page).getByRole('button', { name: 'Nubi', exact: true }).click();
  await expect(who(page)).toBeHidden();
  await expect(page.locator('#hello-name')).toHaveText('Nubi');
  expect(await page.evaluate(() => localStorage.getItem('cc-me'))).toBe('Nubi');
});

test('an identity not in the household is ignored', async ({ page }) => {
  await openApp(page, {}, { me: 'Pedro' });
  await expect(who(page)).toBeVisible();
});

test('tapping your avatar lets you switch person', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#hello-name')).toHaveText('Sammy');
  await expect(who(page)).toBeHidden();
  await page.getByRole('button', { name: /cambiar de persona/ }).click();
  await expect(who(page)).toBeVisible();
  await who(page).getByRole('button', { name: 'Gabriel', exact: true }).click();
  await expect(page.locator('#hello-name')).toHaveText('Gabriel');
});

test('without storage the choice lasts for the session', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new Error('Almacenamiento bloqueado'); };
    Storage.prototype.getItem = () => { throw new Error('Almacenamiento bloqueado'); };
  });
  await openApp(page, {}, { me: null });
  await who(page).getByRole('button', { name: 'Sammy', exact: true }).click();
  await expect(who(page)).toBeHidden();
  await expect(page.locator('#hello-name')).toHaveText('Sammy');
});

test('nothing personal shows before joining the household', async ({ page }) => {
  await openApp(page, {}, { member: false });
  await expect(page.locator('#join-card')).toBeVisible();
  await expect(page.locator('#home')).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Inicio' })).toBeHidden();
});
