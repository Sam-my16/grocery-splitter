// Inicio: the device owner's balance, each pairwise balance and recent purchases.
import { personBalance, balanceState, billImpact, copyAmount, reminderText, whatsappUrl, formatMoney, mercadoPagoUrl } from "./core.js";

const CATEGORY_ICON = { Supermercado: "🛒", Salidas: "🍿", Comida: "🍕" };
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export function shortDate(iso) {
  return iso ? `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}` : "";
}

export function categoryIcon(category) {
  const span = document.createElement("span");
  span.className = "cat-icon cat-" + String(category || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-");
  span.setAttribute("aria-hidden", "true");
  span.textContent = CATEGORY_ICON[category] || "🧾";
  return span;
}

function signed(value) {
  const state = balanceState(-value); // value > 0 favours me
  if (state === "even") return formatMoney(0);
  return (value > 0 ? "+" : "−") + formatMoney(Math.abs(value));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(id) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#" + id);
  svg.append(use);
  return svg;
}

const timers = new WeakMap();
// Copies the bare amount a transfer form accepts. The label says what is copied;
// the status next to it announces the outcome. `then` runs only after a successful copy.
function copyControl(value, label, hiddenName, then) {
  const wrap = el("span", "copy");
  const button = el("button", "copy-btn");
  button.type = "button";
  const text = el("span", "copy-label", label);
  button.append(icon("i-copy"), text, el("span", "visually-hidden", hiddenName));
  const status = el("span", "visually-hidden");
  status.setAttribute("role", "status");
  button.addEventListener("click", async () => {
    clearTimeout(timers.get(button));
    let ok = true;
    try { await navigator.clipboard.writeText(copyAmount(value)); } catch { ok = false; }
    button.dataset.state = ok ? "copied" : "failed";
    text.textContent = ok ? "Copiado ✓" : "No se pudo copiar";
    status.textContent = ok ? "Monto copiado" : "No se pudo copiar el monto";
    timers.set(button, setTimeout(() => {
      delete button.dataset.state;
      text.textContent = label;
      status.textContent = "";
    }, 2000));
    if (ok) then?.();
  });
  wrap.append(button, status);
  return wrap;
}

export function copyButton(value, whose, label = "Copiar") {
  return copyControl(value, label, `${label.includes("monto") ? "" : " monto"} ${whose}`);
}

// Copies the debt, then opens the Mercado Pago app so it can be pasted into a transfer.
// The click's user activation is still valid after the copy, which opening an app needs.
export function payButton(value, person) {
  const label = "Ir a MP", name = ` para pagarle a ${person}: copia el monto y abre Mercado Pago`;
  return copyControl(value, label, name, () => {
    location.href = mercadoPagoUrl();
  });
}

export function reminderLink(person, account) {
  const link = el("a", "remind-btn");
  link.href = whatsappUrl(reminderText(formatMoney(account.net), account.pending));
  link.target = "_blank";
  link.rel = "noopener";
  link.append(icon("i-chat"), el("span", "", "Recordale"), el("span", "visually-hidden", ` a ${person} por WhatsApp`));
  return link;
}

export function personAvatar(person) {
  const span = el("span", `avatar person-${person.toLowerCase()}`, person[0]);
  span.setAttribute("aria-hidden", "true");
  return span;
}

export function renderHome({ bills, payments, me, people }) {
  const balance = personBalance(bills, payments, me, people);
  const state = balanceState(balance.net);
  const hero = document.querySelector("#home .hero");
  hero.dataset.state = state;
  const amount = document.getElementById("hero-amount");
  const cents = Math.abs(balance.net).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const [whole, decimals] = state === "even" ? ["0", "00"] : cents.split(",");
  amount.replaceChildren(`${state === "owe" ? "−" : state === "owed" ? "+" : ""}$${whole}`, el("span", "cents", `,${decimals}`));
  document.getElementById("hero-state").textContent =
    state === "owe" ? "Debés en total" : state === "owed" ? "Te deben en total" : "Estás al día";

  const peopleEl = document.getElementById("home-people");
  peopleEl.replaceChildren();
  for (const { person, net, account } of balance.others) {
    const pair = balanceState(net);
    const row = el("div", "person-row");
    const main = el("div", "row-main");
    main.append(el("span", "row-title", person),
      el("span", "row-sub", pair === "owe" ? "Le debés" : pair === "owed" ? "Te debe" : "Están a mano"));
    const value = el("span", `row-amount ${pair === "owe" ? "neg" : pair === "owed" ? "pos" : ""}`, formatMoney(Math.abs(net)));
    row.append(personAvatar(person), main, value);
    if (pair === "owe") row.append(payButton(net, person));
    if (pair === "owed") row.append(reminderLink(person, account));
    peopleEl.append(row);
  }

  const recentEl = document.getElementById("home-recent");
  const mine = bills
    .map((bill) => ({ bill, impact: billImpact(bill, me) }))
    .filter(({ impact }) => impact !== null)
    .sort((a, b) => (b.bill.date || "").localeCompare(a.bill.date || "") || String(b.bill.id).localeCompare(String(a.bill.id)))
    .slice(0, 5);
  recentEl.replaceChildren();
  if (!mine.length) recentEl.textContent = "Todavía no hay compras en las que participes.";
  for (const { bill, impact } of mine) {
    const row = el("div", "tx-row");
    const main = el("div", "row-main");
    main.append(el("span", "row-title", bill.title?.trim() || "Compra"),
      el("span", "row-sub", `${shortDate(bill.date)} · ${bill.payer === me ? "pagaste vos" : "pagó " + bill.payer}`));
    row.append(categoryIcon(bill.category), main, el("span", `row-amount ${impact >= 0 ? "pos" : "neg"}`, signed(impact)));
    recentEl.append(row);
  }
}
