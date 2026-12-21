import { test } from 'node:test';
import assert from 'node:assert/strict';
import Papa from 'papaparse';
import { parseReceipt, prepareBill, calculateShares, pairAccount, localDate, applyParticipants, restoreDraft, displayCents, settlePlan, describeSettlementGroup, personBalance, balanceState, copyAmount, billImpact, reminderText, whatsappUrl, formatMoney, mercadoPagoUrl } from '../js/core.js';

const people = ['Sammy', 'Nubi', 'Gabriel'];
const item = (price, assignedTo = people) => ({ name: 'Pan', price, assignedTo });
const bill = (changes = {}) => ({ date: '2026-10-30', payer: 'Sammy', total: '10.00', title: 'Compra', category: 'Comida', items: [item('10')], ...changes });

test('imports fenced CSV, quoted names, flexible headers and headerless rows', () => {
  assert.deepEqual(parseReceipt('```csv\nproducto,precio\n"Pan, integral",12.50\n```', Papa.parse), [{ name: 'Pan, integral', price: 12.5, assignedTo: [] }]);
  assert.equal(parseReceipt('Leche,1200', Papa.parse)[0].price, 1200);
  assert.equal(parseReceipt('precio;producto\n"12,50";Pan', Papa.parse)[0].price, 12.5);
});

test('rejects malformed rows and prices instead of silently creating zero amounts', () => {
  for (const csv of ['item,price\nPan,no', 'item,price\nPan,', 'item,price\nPan,12oops', 'item,price\nPan,Infinity', 'item,price\nPan,1,20', 'item,price', 'item,price\n,12', 'item,price\n"Pan,12']) {
    assert.throws(() => parseReceipt(csv, Papa.parse), undefined, csv);
  }
});

test('validates both quick expenses and edited purchases through the same builder', () => {
  const result = prepareBill(bill(), people);
  assert.equal(result.total, 10);
  assert.equal(result.items[0].price, 10);
  assert.equal(result.shares.Nubi, 10 / 3);
  for (const invalid of [bill({ payer: '' }), bill({ date: '2026-02-30' }), bill({ items: [] }), bill({ items: [item('')] }), bill({ items: [item('NaN')] }), bill({ items: [item(10, [])] }), bill({ items: [{ ...item(10), name: ' ' }] }), bill({ total: 10.01 }), bill({ items: [item(10, ['Stranger'])] })]) {
    assert.throws(() => prepareBill(invalid, people));
  }
});

test('fractional shares and discounts retain the existing equal-split calculation', () => {
  const shares = calculateShares([item(10), item(-1, ['Nubi'])], people);
  assert.equal(shares.Sammy, 10 / 3);
  assert.equal(shares.Nubi, 10 / 3 - 1);
  assert.equal(shares.Gabriel, 10 / 3);
});

test('bulk selection preserves exceptions when confirmation is declined', () => {
  const rows = [item(10, people), item(5, ['Nubi'])];
  assert.equal(applyParticipants(rows, people, ['Sammy'], () => false), null);
  const updated = applyParticipants(rows, people, ['Sammy'], () => true);
  assert.deepEqual(updated.map(i => i.assignedTo), [['Sammy'], ['Sammy']]);
  assert.deepEqual(rows[1].assignedTo, ['Nubi']);
});

test('pair account explains purchases and payments in both directions, excluding third parties', () => {
  const bills = [
    { id: '1', date: '2026-10-01', title: 'Super', payer: 'Sammy', total: 300, shares: { Sammy: 100, Nubi: 100, Gabriel: 100 } },
    { id: '2', date: '2026-10-02', title: 'Cena', payer: 'Nubi', total: 80, shares: { Sammy: 40, Nubi: 40 } },
    { id: '3', payer: 'Gabriel', shares: { Sammy: 999, Nubi: 999 } }
  ];
  const payments = [{ from_person: 'Nubi', to_person: 'Sammy', amount: 30 }, { from_person: 'Sammy', to_person: 'Nubi', amount: 5 }];
  const account = pairAccount(bills, payments, 'Nubi', 'Sammy');
  assert.equal(account.purchasesOwed, 100);
  assert.equal(account.purchasesOffset, 40);
  assert.equal(account.paymentsSent, 30);
  assert.equal(account.paymentsReceived, 5);
  assert.equal(account.net, 35);
  assert.deepEqual(account.entries.map(e => e.amount), [100, -40, -30, 5]);
  assert.equal(pairAccount(bills, payments, 'Sammy', 'Nubi').net, -35);
  assert.equal(pairAccount([], [], 'Sammy', 'Nubi').net, 0);
});

test('local date does not roll into tomorrow at UTC midnight', () => {
  const date = new Date(2026, 9, 30, 23, 30);
  assert.equal(localDate(date), '2026-10-30');
});

const purchase = (id, date, value, title = id, payer = 'Sammy') => ({ id, date, title, payer, shares: { [payer === 'Sammy' ? 'Nubi' : 'Sammy']: value } });
const payment = (amount, reverse = false) => ({ amount, from_person: reverse ? 'Sammy' : 'Nubi', to_person: reverse ? 'Nubi' : 'Sammy' });
const pending = (bills, payments = []) => pairAccount(bills, payments, 'Nubi', 'Sammy').pending;

test('pending purchases explain the 6000 balance and preserve missing titles for date fallback', () => {
  const rows = pending([purchase('a', '2026-08-30', 4000, 'Supermercado'), purchase('b', '2026-08-31', 500, null), purchase('c', '2026-10-30', 1500, 'Compra de hoy')]);
  assert.deepEqual(rows.map(r => [r.title, r.amount]), [['Supermercado', 4000], [null, 500], ['Compra de hoy', 1500]]);
});

test('offsets oldest purchases first, handles reverse purchases/payments and clears paid purchases', () => {
  const bills = [purchase('new', '2026-10-02', 50), purchase('old', '2026-10-01', 100), purchase('offset', '2026-10-03', 40, 'Cena', 'Nubi')];
  assert.deepEqual(pending(bills, [payment(80), payment(5, true)]).map(r => [r.id, r.amount]), [['new', 35]]);
  assert.deepEqual(pending(bills, [payment(110)]), []);
  const reverse = pairAccount(bills, [payment(120)], 'Sammy', 'Nubi');
  assert.equal(reverse.net, 10);
  assert.equal(reverse.pending.reduce((sum, r) => sum + r.amount, 0), 10);
});

test('payment-only and excess-payment balances are explicit instead of invented purchases', () => {
  assert.deepEqual(pending([], [payment(25, true)]).map(r => [r.title, r.amount]), [['Saldo por pagos', 25]]);
  assert.deepEqual(pending([purchase('a', '2026-10-01', 10)], [payment(15, true)]).map(r => r.amount), [10, 15]);
});

test('pending cents reconcile fractional shares and use deterministic same-date ordering', () => {
  const bills = ['a', 'b', 'c'].map(id => purchase(id, '2026-10-01', 1 / 3));
  for (const paid of [0, 0.125, 0.5, 0.99, 1]) {
    const account = pairAccount(bills, [payment(paid)], 'Nubi', 'Sammy');
    assert.equal(account.pending.reduce((sum, r) => sum + displayCents(r.amount), 0), displayCents(account.net));
    assert.ok(account.pending.every(r => r.amount > 0));
    assert.deepEqual(pending([...bills].reverse(), [payment(paid)]), account.pending);
  }
});

test('display rounding reconciles half-cent offsets and decimal floating point ties', () => {
  assert.equal(displayCents(-0.125), -13);
  assert.equal(displayCents(0.875), 88);
  assert.equal(displayCents(1.005), 101);
  assert.equal(displayCents(-1.005), -101);
  assert.equal(displayCents(0.875) - (displayCents(1) + displayCents(-0.125)), 1);
});

test('draft restoration preserves unfinished input and rejects corrupt or obsolete drafts', () => {
  const draft = { version: 1, mode: 'import', items: [item('')], participants: people, raw: 'Pan,', fields: { payer: '', date: '2026-10-30', total: '' } };
  assert.deepEqual(restoreDraft(JSON.stringify(draft), people), draft);
  assert.equal(restoreDraft('{bad', people), null);
  assert.equal(restoreDraft('{"version":99}', people), null);
  assert.equal(restoreDraft(JSON.stringify({ ...draft, participants: ['Someone else'] }), people), null);
});

test('exact price headers win over subtotal and unit-price columns', () => {
  const rows = parseReceipt('Producto,Precio unitario,Cantidad,Subtotal,Precio\nYerba,10,2,20,18', Papa.parse);
  assert.deepEqual(rows, [{ name: 'Yerba', price: 18, assignedTo: [] }]);
  assert.equal(parseReceipt('item,item_total\nPan,5', Papa.parse)[0].price, 5);
});

// A share-only bill: `payer` paid and `debtor` owes `value` of it.
const owes = (id, debtor, payer, value) => ({ id, date: '2026-11-01', payer, total: value, shares: { [debtor]: value } });
const applyLegs = legs => legs.map((l, i) => ({ id: 'leg' + i, from_person: l.from, to_person: l.to, amount: l.amount }));

test('settle plan turns a chain of debts into one direct transfer that clears every pair', () => {
  const bills = [owes('1', 'Sammy', 'Nubi', 100), owes('2', 'Nubi', 'Gabriel', 100)];
  const plan = settlePlan(bills, [], people);
  assert.equal(plan.pairwiseCount, 2);
  assert.equal(plan.simpler, true);
  assert.deepEqual(plan.transfers.map(({ from, to, amount }) => ({ from, to, amount })), [{ from: 'Sammy', to: 'Gabriel', amount: 100 }]);
  const after = applyLegs(plan.transfers[0].legs);
  for (const [a, b] of [['Sammy', 'Nubi'], ['Nubi', 'Gabriel'], ['Sammy', 'Gabriel']]) assert.equal(pairAccount(bills, after, a, b).net, 0);
  assert.deepEqual(describeSettlementGroup(after, people), { kind: 'transfer', from: 'Sammy', to: 'Gabriel', amount: 100 });
});

test('settle plan cancels circular debts and keeps fractional shares exact', () => {
  const bills = [owes('1', 'Sammy', 'Nubi', 1000 / 3), owes('2', 'Nubi', 'Gabriel', 50), owes('3', 'Gabriel', 'Sammy', 80)];
  const plan = settlePlan(bills, [], people);
  assert.equal(plan.simpler, true);
  assert.ok(plan.cycleLegs.length === 3);
  const legs = [...plan.cycleLegs, ...plan.transfers.flatMap(t => t.legs)];
  for (const [a, b] of [['Sammy', 'Nubi'], ['Nubi', 'Gabriel'], ['Sammy', 'Gabriel']]) assert.equal(displayCents(pairAccount(bills, applyLegs(legs), a, b).net), 0);
  assert.deepEqual(describeSettlementGroup(applyLegs(plan.cycleLegs), people), { kind: 'offset' });
});

test('settle plan is not offered when pairwise payments are already minimal', () => {
  const plan = settlePlan([owes('1', 'Sammy', 'Nubi', 100), owes('2', 'Gabriel', 'Nubi', 50)], [], people);
  assert.equal(plan.simpler, false);
  assert.equal(plan.transfers.length, 2);
  assert.equal(settlePlan([], [], people).transfers.length, 0);
});

test('personal balance sums pairwise nets and keeps each pair', () => {
  const bills = [
    { id: 'a', date: '2026-12-01', title: 'Súper', payer: 'Nubi', shares: { Sammy: 100, Nubi: 100 } },
    { id: 'b', date: '2026-12-02', title: 'Cine', payer: 'Sammy', shares: { Sammy: 30, Gabriel: 30 } }
  ];
  const result = personBalance(bills, [], 'Sammy', people);
  assert.equal(result.net, 70);
  assert.deepEqual(result.others.map(o => [o.person, o.net]), [['Nubi', 100], ['Gabriel', -30]]);
  assert.equal(result.others[0].account.pending[0].title, 'Súper');
  assert.equal(result.others[1].account.pending[0].title, 'Cine');
});

test('balance state treats sub-cent balances as even', () => {
  assert.equal(balanceState(0.004), 'even');
  assert.equal(balanceState(-0.004), 'even');
  assert.equal(balanceState(0.01), 'owe');
  assert.equal(balanceState(-5), 'owed');
});

test('copied amount has no currency, no thousands and a decimal comma', () => {
  assert.equal(copyAmount(12345.5), '12345,50');
  assert.equal(copyAmount(12345), '12345');
  assert.equal(copyAmount(-3000), '3000');
  assert.equal(copyAmount(10 / 3), '3,33');
  assert.equal(copyAmount(0.999), '1');
});

test('bill impact is my side of a purchase', () => {
  const b = { payer: 'Sammy', shares: { Sammy: 10, Nubi: 10, Gabriel: 5 } };
  assert.equal(billImpact(b, 'Sammy'), 15);
  assert.equal(billImpact(b, 'Nubi'), -10);
  assert.equal(billImpact({ payer: 'Nubi', shares: { Nubi: 10, Gabriel: 10 } }, 'Sammy'), null);
});

test('reminder names up to three purchases, counts more and dates untitled ones', () => {
  const p = (title, date = '2026-12-12') => ({ kind: 'purchase', title, date, amount: 1 });
  assert.equal(reminderText('$3.000,00', [p('Súper Coto'), p('Cine')]), 'Holis, me debes $3.000,00 de Súper Coto y Cine, no te olvides');
  assert.equal(reminderText('$1,00', [p('A'), p(null), p('C')]), 'Holis, me debes $1,00 de A, la compra del 12/12 y C, no te olvides');
  assert.equal(reminderText('$1,00', [p('A'), p('B'), p('C'), p('D'), p('E')]), 'Holis, me debes $1,00 de 5 compras, no te olvides');
});

test('whatsapp link encodes the whole message', () => {
  const url = whatsappUrl('Holis, me debes $5 de Pan & Queso?, no te olvides 🙂');
  assert.ok(url.startsWith('https://wa.me/?text='));
  assert.equal(decodeURIComponent(url.split('text=')[1]), 'Holis, me debes $5 de Pan & Queso?, no te olvides 🙂');
});

test('mercado pago link opens the app', () => {
  assert.equal(mercadoPagoUrl(), 'mercadopago://');
});

test('money format matches the app display', () => {
  assert.equal(formatMoney(12345.5), '$12.345,50');
});

test('personal total matches the sum of the rounded pair amounts', () => {
  const bills = [
    { id: 'a', date: '2026-12-01', payer: 'Nubi', shares: { Sammy: 10 / 3 } },
    { id: 'b', date: '2026-12-02', payer: 'Sammy', shares: { Gabriel: 5 / 3 } }
  ];
  const result = personBalance(bills, [], 'Sammy', people);
  assert.deepEqual(result.others.map(o => displayCents(o.net)), [333, -167]);
  assert.equal(displayCents(result.net), 166);
});
