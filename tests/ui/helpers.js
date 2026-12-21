import { test, expect } from '@playwright/test';

// Page errors fail the test: every spec calls this once at the top.
export function failOnPageErrors() {
  const errors = new WeakMap();
  test.beforeEach(async ({ page }) => {
    errors.set(page, []);
    page.on('pageerror', error => errors.get(page).push(error.message));
  });
  test.afterEach(async ({ page }) => { expect(errors.get(page)).toEqual([]); });
}

export async function openApp(page, fixtures = {}, { member = true, me = 'Sammy', tab = null } = {}) {
  if (me) await page.addInitScript(name => { try { localStorage.setItem('cc-me', name); } catch {} }, me);
  await page.addInitScript(({ bills = [], settlements = [], member }) => {
    window.testDB = { bills, settlements, requests: [], fail: false, delay: 0, member, joinCode: 'codigo-del-hogar', listeners: [] };
    window.testClient = {
      auth: { getSession: async () => ({ data: { session: {} } }) },
      async rpc(name, args) {
        const db = window.testDB;
        if (name === 'is_member') return { data: db.member, error: null };
        if (name === 'join_household') { db.member = args.code === db.joinCode; return { data: db.member, error: null }; }
        return { data: null, error: { message: 'rpc desconocida' } };
      },
      channel() {
        const channel = { on(type, filter, callback) { window.testDB.listeners.push(callback); return channel; }, subscribe() { return channel; } };
        return channel;
      },
      from(table) {
        let action = 'select', payload, id;
        const filters = [];
        const query = {
          select() { return query; }, order() { return query; }, limit() { return query; },
          insert(value) { action = 'insert'; payload = value; return query; },
          update(value) { action = 'update'; payload = value; return query; },
          delete() { action = 'delete'; return query; },
          eq(key, value) { if (key === 'id') id = value; filters.push(row => row[key] === value); return query; },
          is(key, value) { filters.push(row => (row[key] ?? null) === value); return query; },
          not(key, op, value) { filters.push(row => (row[key] ?? null) !== value); return query; },
          then(resolve, reject) {
            return (async () => {
              const db = window.testDB;
              const matches = row => filters.every(f => f(row));
              if (action !== 'select') {
                db.requests.push({ table, action, payload, id });
                await new Promise(r => setTimeout(r, db.delay));
                if (db.fail) return { error: { message: 'Sin conexión de prueba' } };
                if (action === 'insert') for (const value of [].concat(payload)) db[table].push({ ...value, id: String(db[table].length + db.requests.length) + '-' + Math.random(), created_at: '2026-10-30T12:00:00Z' });
                if (action === 'update') db[table] = db[table].map(row => matches(row) ? { ...row, ...payload } : row);
                if (action === 'delete') db[table] = db[table].filter(row => !matches(row));
              }
              return { data: JSON.parse(JSON.stringify(db[table].filter(matches))), error: null };
            })().then(resolve, reject);
          }
        };
        return query;
      }
    };
  }, { ...fixtures, member });
  await page.route('https://cdn.jsdelivr.net/**', route => route.fulfill({ contentType: 'text/javascript', body: 'export function createClient() { return window.testClient; }' }));
  await page.goto('/');
  if (member) await expect(page.locator('#auth-status')).toHaveText('Conectado');
  if (tab) await page.getByRole('tab', { name: tab, exact: true }).click();
}
