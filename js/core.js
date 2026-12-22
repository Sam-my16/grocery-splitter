// Pure purchase/account rules shared by new purchases, history editing and tests.
export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// Match the UI's sign + Intl-formatted magnitude, including half-cent ties.
export function displayCents(value) {
  const rounded = Math.abs(value).toLocaleString('en-US', { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return Math.sign(value) * Math.round(Number(rounded) * 100);
}

export function amount(value) {
  const text = String(value ?? '').trim();
  if (!/^-?\d+(?:[.,]\d{1,2})?$/.test(text)) return NaN;
  const number = Number(text.replace(',', '.'));
  return Number.isSafeInteger(Math.round(number * 100)) ? number : NaN;
}

export function parseReceipt(raw, parse) {
  const text = raw.trim().replace(/^```(?:csv)?\s*\r?\n/i, '').replace(/\r?\n```\s*$/, '').trim();
  if (!text) throw new Error('Pegá el CSV o elegí un archivo.');
  const result = parse(text, { skipEmptyLines: 'greedy' });
  const errors = result.errors.filter(e => e.code !== 'UndetectableDelimiter');
  if (errors.length) throw new Error(`No se pudo leer el CSV: ${errors[0].message}`);
  const rows = result.data;
  const header = rows[0]?.map(cell => String(cell).trim().toLowerCase()) || [];
  const nameColumn = findColumn(header, ['item', 'producto', 'nombre', 'name', 'descripcion', 'descripción'], /item|producto|nombre/);
  const priceColumn = findColumn(header, ['price', 'precio', 'precio final', 'final', 'total', 'importe'], /price|precio|final|total/, nameColumn);
  const hasHeader = nameColumn >= 0 && priceColumn >= 0;
  const start = hasHeader ? 1 : 0;
  if (rows.length <= start) throw new Error('Agregá al menos un item debajo del encabezado.');
  return rows.slice(start).map((row, index) => {
    const line = index + start + 1;
    if (row.length !== (hasHeader ? header.length : 2)) throw new Error(`Fila ${line}: revisá las columnas y las comillas.`);
    const name = String(row[hasHeader ? nameColumn : 0] ?? '').trim();
    const price = amount(row[hasHeader ? priceColumn : 1]);
    if (!name || !Number.isFinite(price)) throw new Error(`Fila ${line}: falta el nombre o el precio no es válido. Usá hasta dos decimales, sin símbolo de moneda ni separador de miles.`);
    return { name, price, assignedTo: [] };
  });
}

// Exact header names win over partial matches, so "subtotal" or "precio unitario"
// columns next to a real "precio" column are never picked by accident.
function findColumn(header, exact, partial, exclude = -1) {
  const exactIndex = header.findIndex((cell, i) => i !== exclude && exact.includes(cell));
  if (exactIndex >= 0) return exactIndex;
  return header.findIndex((cell, i) => i !== exclude && partial.test(cell) && !/sub|unit/.test(cell));
}

export function calculateShares(items, people) {
  const shares = Object.fromEntries(people.map(person => [person, 0]));
  for (const item of items) {
    if (!item.assignedTo.length || !Number.isFinite(amount(item.price))) continue;
    const share = amount(item.price) / item.assignedTo.length;
    for (const person of item.assignedTo) if (person in shares) shares[person] += share;
  }
  return shares;
}

export function prepareBill(draft, people) {
  if (!draft.items.length) throw new Error('Agregá al menos un item.');
  const items = draft.items.map((item, index) => {
    if (!item.name.trim() || !Number.isFinite(amount(item.price))) throw new Error(`Item ${index + 1}: completá el nombre y un precio válido.`);
    if (!item.assignedTo.length || item.assignedTo.some(p => !people.includes(p)) || new Set(item.assignedTo).size !== item.assignedTo.length) throw new Error(`Item ${index + 1}: elegí quiénes lo comparten.`);
    return { name: item.name.trim(), price: amount(item.price), assignedTo: [...item.assignedTo] };
  });
  if (!people.includes(draft.payer)) throw new Error('Elegí quién pagó.');
  const date = draft.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T12:00:00Z`)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error('Elegí una fecha válida.');
  const total = amount(draft.total);
  const cents = items.reduce((sum, item) => sum + Math.round(item.price * 100), 0);
  if (!Number.isFinite(total) || total <= 0) throw new Error('El total debe ser mayor que cero.');
  if (Math.round(total * 100) !== cents) throw new Error('El total de la boleta no coincide con la suma de items. Corregí los precios o el total.');
  return { date, payer: draft.payer, total, title: draft.title.trim() || null, category: draft.category, items, shares: calculateShares(items, people) };
}

export function applyParticipants(items, previous, next, confirmOverwrite) {
  const same = assigned => assigned.length === previous.length && assigned.every(p => previous.includes(p));
  if (items.some(item => item.assignedTo.length && !same(item.assignedTo)) && !confirmOverwrite()) return null;
  return items.map(item => ({ ...item, assignedTo: [...next] }));
}

export function restoreDraft(raw, people) {
  try {
    const value = JSON.parse(raw);
    const validPeople = list => Array.isArray(list) && list.every(p => people.includes(p)) && new Set(list).size === list.length;
    if (value?.version !== 1 || !['quick', 'import'].includes(value.mode) || !validPeople(value.participants) || !Array.isArray(value.items) || !value.fields || typeof value.raw !== 'string') return null;
    if (!Object.values(value.fields).every(v => typeof v === 'string')) return null;
    if (!value.items.every(i => typeof i.name === 'string' && ['string', 'number'].includes(typeof i.price) && validPeople(i.assignedTo))) return null;
    return value;
  } catch { return null; }
}

// A positive net means `person` owes `other`. Preserve unrounded legacy shares.
export function pairAccount(bills, payments, person, other) {
  let purchasesOwed = 0, purchasesOffset = 0, paymentsSent = 0, paymentsReceived = 0;
  const entries = [];
  for (const bill of bills) {
    let value = 0;
    if (bill.payer === other) { value = Number(bill.shares?.[person]) || 0; purchasesOwed += value; }
    if (bill.payer === person) { const share = Number(bill.shares?.[other]) || 0; purchasesOffset += share; value = -share; }
    if (value) entries.push({ kind: 'purchase', amount: value, date: bill.date, title: bill.title?.trim() || null, payer: bill.payer, id: bill.id });
  }
  for (const payment of payments) {
    let value = 0;
    if (payment.from_person === person && payment.to_person === other) { paymentsSent += Number(payment.amount); value = -Number(payment.amount); }
    if (payment.from_person === other && payment.to_person === person) { paymentsReceived += Number(payment.amount); value = Number(payment.amount); }
    if (value) entries.push({ kind: 'payment', amount: value, date: payment.created_at?.slice(0, 10) || '', from: payment.from_person, to: payment.to_person, id: payment.id });
  }
  const net = purchasesOwed - purchasesOffset - paymentsSent + paymentsReceived;
  const pending = [];
  let remaining = Math.max(0, net);
  // Keep the newest purchases outstanding, offsetting the oldest first.
  // ID breaks same-date ties independently of database response order.
  const purchases = entries.filter(e => e.kind === 'purchase' && e.amount > 0)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.id || '').localeCompare(String(a.id || '')));
  for (const entry of purchases) {
    const value = Math.min(entry.amount, remaining);
    const next = Math.max(0, remaining - value);
    // Differences of rounded running totals preserve the displayed net exactly.
    const cents = displayCents(remaining) - displayCents(next);
    if (cents > 0) pending.push({ ...entry, amount: cents / 100 });
    remaining = next;
  }
  pending.reverse();
  // An excess reverse payment may create debt with no purchase behind it.
  if (displayCents(remaining) > 0) pending.push({ kind: 'payment', title: 'Saldo por pagos', amount: displayCents(remaining) / 100 });
  return { purchasesOwed, purchasesOffset, paymentsSent, paymentsReceived, net, entries, pending };
}

// Fewest transfers that settle every pairwise balance. Each transfer keeps the
// pairwise legs it pays (e.g. A pays C on behalf of B = legs A→B and B→C), so
// recording them as ordinary settlements keeps every pairwise explanation valid.
// Legs that consume a whole pairwise balance use its unrounded value to clear it exactly.
export function settlePlan(bills, payments, people) {
  const edges = new Map();
  const key = (from, to) => `${from}\u0000${to}`;
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const [a, b] = [people[i], people[j]];
      const net = pairAccount(bills, payments, a, b).net;
      const cents = displayCents(net);
      if (cents > 0) edges.set(key(a, b), { from: a, to: b, cents, exact: net });
      if (cents < 0) edges.set(key(b, a), { from: b, to: a, cents: -cents, exact: -net });
    }
  }
  const pairwiseCount = edges.size;
  const outgoing = person => people.map(to => edges.get(key(person, to))).filter(e => e && e.cents > 0);
  const take = (edge, cents) => {
    const amount = cents === edge.cents ? edge.exact : cents / 100;
    edge.cents -= cents; edge.exact -= amount;
    return { from: edge.from, to: edge.to, amount };
  };

  // Debts that go around in a circle cancel without anyone moving money.
  const cycleLegs = [];
  for (let cycle = findCycle(people, outgoing); cycle; cycle = findCycle(people, outgoing)) {
    const cents = Math.min(...cycle.map(e => e.cents));
    for (const edge of cycle) cycleLegs.push(take(edge, cents));
  }

  const transfers = [];
  for (;;) {
    const hasIncoming = new Set([...edges.values()].filter(e => e.cents > 0).map(e => e.to));
    const source = people.find(p => outgoing(p).length && !hasIncoming.has(p));
    if (!source) break;
    const path = [];
    for (let next = outgoing(source); next.length; next = outgoing(path.at(-1).to)) path.push(next[0]);
    const cents = Math.min(...path.map(e => e.cents));
    const to = path.at(-1).to;
    let transfer = transfers.find(t => t.from === source && t.to === to);
    if (!transfer) transfers.push(transfer = { from: source, to, cents: 0, legs: [] });
    transfer.cents += cents;
    for (const edge of path) transfer.legs.push(take(edge, cents));
  }
  return {
    pairwiseCount,
    cycleLegs,
    transfers: transfers.map(({ cents, ...t }) => ({ ...t, amount: cents / 100 })),
    simpler: cycleLegs.length > 0 || transfers.length < pairwiseCount
  };
}

function findCycle(people, outgoing) {
  const visit = (person, path) => {
    for (const edge of outgoing(person)) {
      const start = path.findIndex(e => e.from === edge.to);
      if (start >= 0) return [...path.slice(start), edge];
      const found = visit(edge.to, [...path, edge]);
      if (found) return found;
    }
    return null;
  };
  for (const person of people) { const cycle = visit(person, []); if (cycle) return cycle; }
  return null;
}

// How a group of recorded settlements reads to people: who actually moved money.
export function describeSettlementGroup(rows, people) {
  const net = Object.fromEntries(people.map(p => [p, 0]));
  for (const row of rows) {
    const cents = Math.round(Number(row.amount) * 100);
    if (row.from_person in net) net[row.from_person] -= cents;
    if (row.to_person in net) net[row.to_person] += cents;
  }
  const payers = people.filter(p => net[p] < 0), receivers = people.filter(p => net[p] > 0);
  if (!payers.length && !receivers.length) return { kind: 'offset' };
  if (payers.length === 1 && receivers.length === 1) return { kind: 'transfer', from: payers[0], to: receivers[0], amount: net[receivers[0]] / 100 };
  return { kind: 'mixed' };
}

export function formatMoney(n) {
  return '$' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// One person's view of the household: positive = they owe. Each account is
// seen from the debtor's side, so its pending list explains the debt.
export function personBalance(bills, payments, me, people) {
  const others = people.filter(p => p !== me).map(person => {
    const mine = pairAccount(bills, payments, me, person);
    const account = mine.net >= 0 ? mine : pairAccount(bills, payments, person, me);
    return { person, net: mine.net, account };
  });
  // Sum what each row displays, so the total never differs from its breakdown by a cent.
  return { net: others.reduce((sum, o) => sum + displayCents(o.net), 0) / 100, others };
}

export function balanceState(net) {
  const cents = displayCents(net);
  return cents === 0 ? 'even' : cents > 0 ? 'owe' : 'owed';
}

// What a transfer form accepts when pasted: no currency or thousands separator.
export function copyAmount(value) {
  const cents = Math.abs(displayCents(value));
  const units = Math.floor(cents / 100), rest = cents % 100;
  return rest ? `${units},${String(rest).padStart(2, '0')}` : String(units);
}

// My side of one purchase: positive when others owe me, null when I am not in it.
export function billImpact(bill, me) {
  const shares = bill.shares || {};
  if (bill.payer === me) {
    const others = Object.entries(shares).reduce((sum, [p, v]) => p === me ? sum : sum + (Number(v) || 0), 0);
    return others > 0.009 ? others : null; // a purchase only I share does not change what anyone owes
  }
  const mine = Number(shares[me]) || 0;
  return mine > 0.009 ? -mine : null;
}

export function reminderText(amountText, pending) {
  // A balance left over from payments has no purchase to name.
  const purchases = pending.filter(e => e.kind !== 'payment');
  if (!purchases.length) return `Holis, me debes ${amountText}, no te olvides`;
  const label = e => e.title?.trim() || (e.date ? `la compra del ${e.date.slice(8, 10)}/${e.date.slice(5, 7)}` : 'una compra');
  const what = purchases.length > 3 ? `${purchases.length} compras`
    : new Intl.ListFormat('es', { type: 'conjunction' }).format(purchases.map(label));
  return `Holis, me debes ${amountText} de ${what}, no te olvides`;
}

export function whatsappUrl(text) {
  return 'https://wa.me/?text=' + encodeURIComponent(text);
}

// Mercado Pago has no public link that fills in a transfer amount, so this only opens
// the app (iPhone): the amount is on the clipboard, ready to paste.
export function mercadoPagoUrl() {
  return 'mercadopago://';
}
