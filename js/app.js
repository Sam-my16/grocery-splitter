// Pinned: an unpinned "@2" could change under the app without a deploy.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, PEOPLE } from "./supabase-config.js";

import { prepareBill, pairAccount, localDate, amount, displayCents, settlePlan, describeSettlementGroup, formatMoney, billImpact } from "./core.js";
import { initPurchase, renderItemCards } from "./purchase.js";
import { getMe, askWho } from "./identity.js";
import { renderHome, copyButton, payButton, reminderLink, personAvatar, categoryIcon, shortDate } from "./home.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const statusEl = document.getElementById("auth-status");
let ready = false;

function friendlyError(error) {
  if (!error) return "";
  if (/future|issued at|clock/i.test(error.message)) {
    return "La fecha y hora de tu celular están mal. Activá \"Ajustar automáticamente\" " +
      "en Ajustes → General → Fecha y hora, y volvé a entrar a la página.";
  }
  return "Error: " + error.message;
}

(async () => {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) {
      statusEl.textContent = friendlyError(error);
      return;
    }
  }
  const { data: member, error } = await supabase.rpc("is_member");
  if (error) { statusEl.textContent = friendlyError(error); return; }
  if (member) start();
  else { statusEl.textContent = ""; document.getElementById("join-card").hidden = false; document.getElementById("join-code").focus(); }
})();

document.getElementById("join-card").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = document.getElementById("join-btn");
  const status = document.getElementById("join-status");
  const code = document.getElementById("join-code").value.trim();
  if (!code || button.disabled) return;
  button.disabled = true; status.textContent = "Verificando…";
  try {
    const { data: joined, error } = await supabase.rpc("join_household", { code });
    if (error) throw error;
    if (!joined) { status.textContent = "Código incorrecto."; return; }
    document.getElementById("join-card").hidden = true;
    status.textContent = "";
    start();
  } catch (error) { status.textContent = friendlyError(error); }
  finally { button.disabled = false; }
});

async function start() {
  ready = true;
  statusEl.textContent = "Conectado";
  statusEl.classList.add("visually-hidden"); // Only problems need to be seen.
  if (!getMe(PEOPLE)) await askWho(PEOPLE);
  document.body.classList.remove("loading");
  showMe();
  refreshAll();
  watchForChanges();
}

function showMe() {
  const me = getMe(PEOPLE);
  document.getElementById("hello-name").textContent = me;
  const button = document.getElementById("me-btn");
  button.textContent = me[0];
  button.className = `avatar me-avatar person-${me.toLowerCase()}`;
  button.setAttribute("aria-label", `${me}: cambiar de persona`);
}

document.getElementById("me-btn").addEventListener("click", async () => {
  const before = getMe(PEOPLE);
  const chosen = await askWho(PEOPLE, { cancelable: true });
  document.getElementById("me-btn").focus(); // back where the user started
  if (!chosen || chosen === before) return;
  showMe();
  // Re-rendering the lists would wipe a half-typed edit: offer the refresh instead.
  if (isBusy()) {
    loadBalances();
    document.getElementById("refresh-banner").hidden = false;
  } else refreshAll();
});

function refreshAll() {
  document.getElementById("refresh-banner").hidden = true;
  return Promise.all([loadHistory(), loadBalances(), loadTrash()]);
}

// ---------- Live updates ----------
// Re-rendering wipes half-typed edits and open panels, so while someone is
// working on a list the change is announced instead of applied.
function isBusy() {
  const active = document.activeElement;
  const typing = active?.matches?.("input, select, textarea") && active.closest("#history, #balances");
  const editing = [...document.querySelectorAll("#history-list .edit-form")].some(form => !form.hidden);
  return Boolean(typing || editing);
}

let refreshTimer;
function onRemoteChange() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    if (isBusy()) document.getElementById("refresh-banner").hidden = false;
    else refreshAll();
  }, 400);
}

function watchForChanges() {
  supabase.channel("household")
    .on("postgres_changes", { event: "*", schema: "public", table: "bills" }, onRemoteChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "settlements" }, onRemoteChange)
    .subscribe();
  // Phones suspend sockets in the background; catch up when the app comes back.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") onRemoteChange(); });
}
document.getElementById("refresh-btn").addEventListener("click", refreshAll);

// ---------- Person colors ----------
const PERSON_PALETTE = ["oklch(68% 0.17 45)", "oklch(62% 0.17 310)", "oklch(62% 0.15 230)", "oklch(62% 0.16 190)"];
const PERSON_VAR = { Sammy: "--sammy", Nubi: "--nubi", Gabriel: "--gabriel" };
let personColorIdx = { Sammy: 0, Nubi: 1, Gabriel: 2 };
try {
  const stored = JSON.parse(localStorage.getItem("cc-person-colors"));
  if (stored && PEOPLE.every(p => Number.isInteger(stored[p]) && stored[p] >= 0 && stored[p] < PERSON_PALETTE.length)) personColorIdx = stored;
} catch { /* Preferences must not prevent purchase entry. */ }

function applyPersonColors() {
  PEOPLE.forEach((p) => {
    document.documentElement.style.setProperty(PERSON_VAR[p], PERSON_PALETTE[personColorIdx[p]]);
  });
}
applyPersonColors();

document.querySelectorAll(".avatar").forEach((el) => {
  const person = PEOPLE.find((p) => el.classList.contains("person-" + p.toLowerCase()));
  if (!person) return;
  el.addEventListener("click", (e) => {
    e.stopPropagation();
    document.querySelectorAll(".color-picker").forEach((p) => p.remove());
    const picker = document.createElement("div");
    picker.className = "color-picker";
    const taken = PEOPLE.filter((p) => p !== person).map((p) => personColorIdx[p]);
    PERSON_PALETTE.forEach((color, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.style.background = color;
      if (taken.includes(idx)) btn.classList.add("taken");
      if (idx === personColorIdx[person]) btn.classList.add("current");
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (taken.includes(idx)) return;
        personColorIdx = { ...personColorIdx, [person]: idx };
        try { localStorage.setItem("cc-person-colors", JSON.stringify(personColorIdx)); } catch {}
        applyPersonColors();
        picker.remove();
      });
      picker.appendChild(btn);
    });
    el.appendChild(picker);
  });
});
document.addEventListener("click", () => document.querySelectorAll(".color-picker").forEach((p) => p.remove()));

// ---------- Theme ----------
// Two states: follow the system (nothing stored), or the opposite of it.
// CSS reads <meta name="color-scheme"> and picks the button label.
const schemeMeta = document.querySelector('meta[name="color-scheme"]');
const systemDark = matchMedia("(prefers-color-scheme: dark)");

document.getElementById("theme-toggle").addEventListener("click", () => {
  const system = systemDark.matches ? "dark" : "light";
  const pinned = ["light", "dark"].includes(schemeMeta.content) ? schemeMeta.content : null;
  const target = (pinned ?? system) === "dark" ? "light" : "dark";
  const stored = target === system ? null : target;
  schemeMeta.content = stored ?? "light dark";
  try { stored ? localStorage.setItem("cc-theme", stored) : localStorage.removeItem("cc-theme"); } catch {}
});
addEventListener("storage", (event) => {
  if (event.key === "cc-theme" || event.key === null) schemeMeta.content = event.newValue ?? "light dark";
});

// ---------- Tabs ----------
// Arrow keys move between tabs via focusgroup (native or polyfilled); a click
// or Enter selects, because switching panels changes the page height a lot.
const tabs = [...document.querySelectorAll('[role="tab"]')];

function selectTab(selected) {
  for (const tab of tabs) {
    const isSelected = tab === selected;
    tab.setAttribute("aria-selected", String(isSelected));
    tab.toggleAttribute("focusgroupstart", isSelected);
    const panel = document.getElementById(tab.dataset.tab);
    if (isSelected) panel.removeAttribute("hidden");
    else panel.hidden = "until-found";
  }
}
tabs.forEach((tab) => tab.addEventListener("click", () => selectTab(tab)));
document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => {
  const tab = tabs.find((t) => t.dataset.tab === button.dataset.go);
  selectTab(tab);
  tab.focus();
}));
// Find-in-page can reveal a hidden panel; keep the tabs in step with it.
document.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
  panel.addEventListener("beforematch", () => selectTab(tabs.find((tab) => tab.dataset.tab === panel.id)));
});
if (!Object.hasOwn(HTMLElement.prototype, "focusGroup")) {
  import("../vendor/focusgroup-polyfill.min.mjs").then(({ polyfill }) => polyfill()).catch(() => {});
}

// ---------- AI prompt helper ----------
const INVOICE_PROMPT = `Tengo la foto/PDF de una factura de supermercado. Extraé cada producto
y devolvé SOLO un CSV con dos columnas: item,price

Reglas:
- Encabezado exacto: item,price
- Una fila por producto (usá el nombre tal como aparece, sin abreviar de más)
- price = precio final de ese producto YA con descuentos, promociones
  o cupones aplicados (no el precio de lista si hubo descuento)
- Usá punto como separador decimal, sin símbolo de moneda ni miles
- No incluyas impuestos, envío ni el total como una fila más
- Devolvé el CSV directamente en el chat, como texto (en un bloque de código),
  NO como un archivo para descargar
- No agregues texto extra ni explicaciones, solo el CSV`;

document.getElementById("copy-prompt-btn").addEventListener("click", async () => {
  const status = document.getElementById("copy-prompt-status");
  try {
    await navigator.clipboard.writeText(INVOICE_PROMPT);
    status.textContent = "Copiado ✓";
  } catch {
    status.textContent = "No se pudo copiar. Copialo manualmente.";
  }
  setTimeout(() => { status.textContent = ""; }, 3000);
});

function pairCombos(arr) {
  const res = [];
  for (let i = 0; i < arr.length; i++) {
    for (let j = i + 1; j < arr.length; j++) {
      res.push([arr[i], arr[j]]);
    }
  }
  return res;
}

function catClass(cat) {
  return "cat-" + String(cat || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-");
}

initPurchase({ supabase, people: PEOPLE, isReady: () => ready, friendlyError,
  onSaved: () => { loadHistory(); loadBalances(); }
});

// ---------- History ----------
let historyBills = [];

async function loadHistory() {
  const el = document.getElementById("history-list");
  const catEl = document.getElementById("category-list");
  const { data: bills, error } = await supabase
    .from("bills")
    .select("*")
    .is("deleted_at", null)
    .order("date", { ascending: false });

  if (error) {
    el.textContent = friendlyError(error);
    catEl.textContent = "";
    return;
  }
  historyBills = bills || [];
  if (!bills || bills.length === 0) {
    el.textContent = "Todavía no hay compras cargadas.";
    catEl.textContent = "Todavía no hay compras cargadas.";
    return;
  }

  const currentMonth = localDate().slice(0, 7);
  const billsThisMonth = bills.filter((bill) => bill.date.slice(0, 7) === currentMonth);

  const byCategory = {};
  billsThisMonth.forEach((bill) => {
    const cat = bill.category || "Sin categoría";
    byCategory[cat] = (byCategory[cat] || 0) + bill.total;
  });
  document.getElementById("month-total").textContent = fmt(billsThisMonth.reduce((sum, bill) => sum + Number(bill.total), 0));
  catEl.replaceChildren();
  if (billsThisMonth.length === 0) {
    catEl.textContent = "Todavía no hay compras este mes.";
  }
  const maxCat = Math.max(1, ...Object.values(byCategory));
  Object.entries(byCategory)
    .sort((a, b) => b[1] - a[1])
    .forEach(([cat, total]) => {
      const row = document.createElement("div");
      row.style.marginBottom = "0.75rem";
      const pct = Math.round((total / maxCat) * 100);
      row.innerHTML = `<div class="balance-row" style="border-bottom:none;padding-bottom:0;"><span>${escapeHTML(cat)}</span><span>${fmt(total)}</span></div>` +
        `<div class="cat-bar-track"><div class="cat-bar-fill ${catClass(cat)}" style="width:${pct}%"></div></div>`;
      catEl.appendChild(row);
    });

  el.replaceChildren();
  let currentMonthKey = null;
  let monthGroupEl = null;
  bills.forEach((bill) => {
    const monthKey = bill.date.slice(0, 7);
    if (monthKey !== currentMonthKey) {
      currentMonthKey = monthKey;
      const header = document.createElement("h3");
      header.className = "month-header";
      header.textContent = monthLabel(bill.date);
      el.appendChild(header);
      monthGroupEl = document.createElement("div");
      monthGroupEl.className = "month-group";
      el.appendChild(monthGroupEl);
    }

    const details = document.createElement("details");
    details.className = "history-item";
    const me = getMe(PEOPLE);
    const impact = billImpact(bill, me);
    details.dataset.mine = String(impact !== null);
    details.dataset.paid = String(bill.payer === me);
    details.appendChild(transactionSummary(bill, me, impact));

    const owed = PEOPLE.filter((p) => p !== bill.payer && bill.shares && bill.shares[p] > 0.009)
      .map((p) => `${p} le debe ${fmt(bill.shares[p])} a ${bill.payer}`);
    if (owed.length) {
      const owedP = document.createElement("p");
      owedP.className = "hint";
      owedP.textContent = owed.join(" · ");
      details.appendChild(owedP);
    }

    const ul = document.createElement("ul");
    (bill.items || []).forEach((i) => {
      const li = document.createElement("li");
      li.textContent = `${i.name}: ${fmt(i.price)} → ${i.assignedTo.join(", ")}`;
      ul.appendChild(li);
    });
    details.appendChild(ul);

    const actions = document.createElement("div");
    actions.style.marginTop = "0.5rem";
    actions.style.display = "flex";
    actions.style.gap = "0.5rem";

    const editForm = document.createElement("div");
    editForm.className = "row edit-form";
    editForm.hidden = true;

    const titleLabel = document.createElement("label");
    titleLabel.textContent = "Título";
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.value = bill.title || "";
    titleLabel.appendChild(titleInput);

    const dateLabel = document.createElement("label");
    dateLabel.textContent = "Fecha";
    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.value = bill.date;
    dateLabel.appendChild(dateInput);

    const payerLabel = document.createElement("label");
    payerLabel.textContent = "¿Quién pagó?";
    const payerSelect = document.createElement("select");
    PEOPLE.forEach((p) => {
      const opt = document.createElement("option");
      opt.textContent = p;
      if (p === bill.payer) opt.selected = true;
      payerSelect.appendChild(opt);
    });
    payerLabel.appendChild(payerSelect);

    const categoryLabel = document.createElement("label");
    categoryLabel.textContent = "Categoría";
    const categorySelect = document.createElement("select");
    ["Supermercado", "Salidas", "Comida"].forEach((c) => {
      const opt = document.createElement("option");
      opt.textContent = c;
      if (c === bill.category) opt.selected = true;
      categorySelect.appendChild(opt);
    });
    categoryLabel.appendChild(categorySelect);

    // -- Items editing --
    const editItems = (bill.items || []).map((i) => ({
      name: i.name,
      price: i.price,
      assignedTo: [...(i.assignedTo || [])]
    }));

    const itemsWrap = document.createElement("div");
    itemsWrap.style.width = "100%";
    const itemsList = document.createElement("div");
    itemsWrap.appendChild(itemsList);

    const addItemBtn = document.createElement("button");
    addItemBtn.type = "button";
    addItemBtn.className = "assign-btn";
    addItemBtn.textContent = "+ Agregar item";
    addItemBtn.addEventListener("click", () => {
      editItems.push({ name: "", price: 0, assignedTo: [] });
      renderEditItems();
    });

    const editTotalsRow = document.createElement("div");
    editTotalsRow.className = "row totals";
    editTotalsRow.style.width = "100%";
    const editSumEl = document.createElement("span");
    const editTotalLabel = document.createElement("label");
    editTotalLabel.textContent = "Total de la boleta";
    const editTotalInput = document.createElement("input");
    editTotalInput.type = "text";
    editTotalInput.inputMode = "decimal";
    editTotalInput.value = bill.total;
    editTotalLabel.appendChild(editTotalInput);
    const editMatchBadge = document.createElement("span");
    editMatchBadge.className = "badge";
    editTotalsRow.appendChild(editSumEl);
    editTotalsRow.appendChild(editTotalLabel);
    editTotalsRow.appendChild(editMatchBadge);

    function checkEditMatch() {
      const valid = editItems.every(i => Number.isFinite(amount(i.price)));
      const sum = editItems.reduce((s, i) => s + (Number.isFinite(amount(i.price)) ? Math.round(amount(i.price) * 100) : 0), 0) / 100;
      const total = amount(editTotalInput.value);
      const diff = Math.abs(sum - total);
      editSumEl.textContent = `Suma de items: ${fmt(sum)}`;
      if (!valid || !Number.isFinite(total)) {
        editMatchBadge.textContent = "Revisá los precios y el total";
        editMatchBadge.className = "badge bad";
      } else if (Math.round(sum * 100) === Math.round(total * 100)) {
        editMatchBadge.textContent = "Coincide";
        editMatchBadge.className = "badge ok";
      } else {
        editMatchBadge.textContent = `Diferencia: ${fmt(diff)}`;
        editMatchBadge.className = "badge bad";
      }
    }
    editTotalInput.addEventListener("input", checkEditMatch);

    function renderEditItems() {
      renderItemCards(itemsList, editItems, PEOPLE, checkEditMatch);
      checkEditMatch();
    }
    renderEditItems();

    const saveEditBtn = document.createElement("button");
    saveEditBtn.type = "button";
    saveEditBtn.className = "primary";
    saveEditBtn.textContent = "Guardar cambios";
    const editStatus = document.createElement("p");
    editStatus.className = "hint";
    editStatus.setAttribute("role", "status");
    saveEditBtn.addEventListener("click", async () => {
      if (saveEditBtn.disabled) return;
      let payload;
      try {
        payload = prepareBill({ title: titleInput.value, date: dateInput.value,
          payer: payerSelect.value, category: categorySelect.value,
          items: editItems, total: editTotalInput.value }, PEOPLE);
      } catch (error) { editStatus.textContent = error.message; return; }
      const controls = [...editForm.querySelectorAll("input, select, button")];
      controls.forEach(control => { control.disabled = true; });
      editStatus.textContent = "Guardando…";
      try {
        const { error } = await supabase.from("bills").update(payload).eq("id", bill.id);
        if (error) throw error;
        loadHistory(); loadBalances();
      } catch (error) { editStatus.textContent = friendlyError(error); }
      finally { controls.forEach(control => { control.disabled = false; }); }
    });

    editForm.appendChild(titleLabel);
    editForm.appendChild(dateLabel);
    editForm.appendChild(payerLabel);
    editForm.appendChild(categoryLabel);
    editForm.appendChild(itemsWrap);
    editForm.appendChild(addItemBtn);
    editForm.appendChild(editTotalsRow);
    editForm.appendChild(saveEditBtn);
    details.appendChild(editForm);
    details.appendChild(editStatus);

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.textContent = "Editar";
    editBtn.className = "assign-btn";
    editBtn.addEventListener("click", (e) => {
      e.preventDefault();
      editForm.hidden = !editForm.hidden;
    });
    actions.appendChild(editBtn);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.textContent = "Eliminar";
    delBtn.className = "assign-btn";
    delBtn.addEventListener("click", async (e) => {
      e.preventDefault();
      if (!confirm("¿Eliminar esta compra? Va a quedar en la Papelera.")) return;
      await runMutation(delBtn, editStatus, () => supabase.from("bills").update({ deleted_at: new Date().toISOString() }).eq("id", bill.id), refreshAll);
    });
    actions.appendChild(delBtn);
    details.appendChild(actions);

    monthGroupEl.appendChild(details);
  });

  // Like a bank statement, every movement is listed by month; the filters narrow it.
  applyHistoryFilter();
}

function makeCollapsible(container, { itemSelector, groupSelector, headerSelector, visibleCount, moreLabel, lessLabel }) {
  const items = Array.from(container.querySelectorAll(itemSelector));
  if (items.length <= visibleCount) return;

  let expanded = false;
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "assign-btn toggle-list-btn";

  function render() {
    items.forEach((item, idx) => {
      item.hidden = !expanded && idx >= visibleCount;
    });
    if (groupSelector && headerSelector) {
      container.querySelectorAll(groupSelector).forEach((group) => {
        const header = group.previousElementSibling;
        if (!header || !header.matches(headerSelector)) return;
        const hasVisible = Array.from(group.children).some((c) => !c.hidden);
        header.hidden = !hasVisible;
      });
    }
    toggleBtn.textContent = expanded ? lessLabel : `${moreLabel} (${items.length - visibleCount})`;
  }

  toggleBtn.addEventListener("click", () => {
    expanded = !expanded;
    render();
  });

  render();
  container.appendChild(toggleBtn);
}

function monthLabel(dateStr) {
  const d = new Date(dateStr + "T00:00:00");
  const label = d.toLocaleDateString("es-AR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function csvEscape(value) {
  const s = String(value ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

document.getElementById("export-csv-btn").addEventListener("click", () => {
  if (historyBills.length === 0) return;

  const headers = ["fecha", "mes", "titulo", "categoria", "pago", "total", ...PEOPLE.map((p) => `parte_${p}`)];
  const rows = historyBills.map((bill) => [
    bill.date,
    bill.date.slice(0, 7),
    bill.title || "",
    bill.category || "",
    bill.payer,
    bill.total,
    ...PEOPLE.map((p) => (bill.shares && bill.shares[p] ? bill.shares[p].toFixed(2) : "0"))
  ]);

  const csv = [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `gastos_${localDate()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById("clear-payments-btn").addEventListener("click", async () => {
  if (!confirm("¿Deshacer todos los pagos registrados? Las deudas vuelven a aparecer.")) return;
  await runMutation(document.getElementById("clear-payments-btn"), document.getElementById("payments-status"),
    () => supabase.from("settlements").update({ deleted_at: new Date().toISOString() }).is("deleted_at", null), loadBalances);
});

// ---------- Trash ----------
async function loadTrash() {
  const el = document.getElementById("trash-list");
  const { data: bills, error } = await supabase.from("bills").select("id,date,title,payer,total,deleted_at")
    .not("deleted_at", "is", null).order("deleted_at", { ascending: false }).limit(20);
  if (error) { el.textContent = friendlyError(error); return; }
  el.replaceChildren();
  if (!bills?.length) { el.textContent = "La papelera está vacía."; return; }
  bills.forEach((bill) => {
    const row = document.createElement("div");
    row.className = "settle-row";
    const text = document.createElement("span");
    text.textContent = `${bill.title ? bill.title + " " : ""}(${bill.date}) — pagó ${bill.payer} ${fmt(Number(bill.total))}`;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "assign-btn"; btn.textContent = "Restaurar";
    const status = document.createElement("p");
    status.className = "hint error-text"; status.setAttribute("role", "status");
    btn.addEventListener("click", () => runMutation(btn, status,
      () => supabase.from("bills").update({ deleted_at: null }).eq("id", bill.id), refreshAll));
    row.append(text, btn, status);
    el.appendChild(row);
  });
}

// A purchase as a bank movement: what it was, who paid, the total and my side.
function transactionSummary(bill, me, impact) {
  const summary = document.createElement("summary");
  summary.className = "tx-row";
  const main = document.createElement("span");
  main.className = "row-main";
  const title = document.createElement("span");
  title.className = "row-title";
  title.textContent = bill.title?.trim() || "Compra";
  const sub = document.createElement("span");
  sub.className = "row-sub";
  sub.textContent = `${shortDate(bill.date)} · ${bill.payer === me ? "pagaste vos" : "pagó " + bill.payer}`;
  main.append(title, sub);
  const value = document.createElement("span");
  value.className = "row-amount";
  const side = document.createElement("span");
  side.className = "row-sub";
  if (impact === null) side.textContent = "no participaste";
  else if (bill.payer === me) { side.textContent = `te deben +${fmt(impact)}`; side.classList.add("pos"); }
  else { side.textContent = `tu parte −${fmt(-impact)}`; side.classList.add("neg"); }
  value.append(fmt(Number(bill.total)), side);
  summary.append(categoryIcon(bill.category), main, value);
  return summary;
}

// Filters run on the rendered list; the trash replaces it.
let historyFilter = "all";
function applyHistoryFilter() {
  document.querySelectorAll("#history [data-filter]").forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.filter === historyFilter)));
  const trash = historyFilter === "trash";
  document.getElementById("history-card").hidden = trash;
  document.getElementById("trash-card").hidden = !trash;
  document.querySelectorAll("#history-list .history-item").forEach((item) => {
    item.hidden = (historyFilter === "mine" && item.dataset.mine !== "true") || (historyFilter === "paid" && item.dataset.paid !== "true");
  });
  document.querySelectorAll("#history-list .month-group").forEach((group) => {
    const empty = !group.querySelector(".history-item:not([hidden])");
    group.hidden = empty;
    group.previousElementSibling.hidden = empty;
  });
}
document.querySelectorAll("#history [data-filter]").forEach((chip) => chip.addEventListener("click", () => {
  historyFilter = chip.dataset.filter;
  applyHistoryFilter();
}));

// ---------- Balances ----------
async function loadBalances() {
  const pairEl = document.getElementById("pairwise-list");
  const paymentsEl = document.getElementById("payments-list");
  const simpleCard = document.getElementById("simple-card");

  const [{ data: bills, error: billsErr }, { data: payments, error: paysErr }] = await Promise.all([
    supabase.from("bills").select("id,date,title,category,payer,total,shares").is("deleted_at", null),
    supabase.from("settlements").select("*").is("deleted_at", null).order("created_at", { ascending: false })
  ]);

  if (billsErr || paysErr) {
    document.getElementById("home-people").textContent = friendlyError(billsErr || paysErr);
    document.getElementById("home-recent").textContent = "";
    pairEl.textContent = friendlyError(billsErr || paysErr);
    paymentsEl.textContent = friendlyError(billsErr || paysErr);
    simpleCard.hidden = true;
    return;
  }

  const me = getMe(PEOPLE);
  if (me) renderHome({ bills: bills || [], payments: payments || [], me, people: PEOPLE });

  pairEl.replaceChildren();
  let anyPairDebt = false;
  const mine = [], others = [];
  pairCombos(PEOPLE).forEach(([a, b]) => {
    const account = pairAccount(bills || [], payments || [], a, b);
    if (displayCents(account.net) === 0) return; // Same rule as Inicio: anything shown as $0,01 is owed.
    anyPairDebt = true;
    const debtor = account.net > 0 ? a : b;
    const creditor = account.net > 0 ? b : a;
    const detail = account.net > 0 ? account : pairAccount(bills || [], payments || [], b, a);
    const card = debtCard(debtor, creditor, detail, me);
    (me === debtor || me === creditor ? mine : others).push(card);
  });
  const group = (title, cards) => {
    if (!cards.length) return;
    const heading = document.createElement("h3");
    heading.className = "group-title";
    heading.textContent = title;
    pairEl.append(heading, ...cards);
  };
  group("Tus deudas", mine);
  group("Entre los demás", others);
  if (!anyPairDebt) {
    pairEl.textContent = "Todo saldado entre todos.";
  }

  renderSimplePlan(settlePlan(bills || [], payments || [], PEOPLE));

  // Recorded payments (audit trail, with undo). Legs of one simplified payment
  // are shown and undone together.
  paymentsEl.replaceChildren();
  if (!payments || payments.length === 0) {
    paymentsEl.textContent = "Todavía no se registraron pagos.";
    return;
  }
  const groups = [];
  payments.forEach((s) => {
    const group = s.group_id && groups.find(g => g.id === s.group_id);
    if (group) group.rows.push(s);
    else groups.push({ id: s.group_id || null, rows: [s] });
  });
  groups.forEach((group) => {
    const row = document.createElement("div");
    row.className = "settle-row";
    const text = document.createElement("span");
    text.textContent = describePayment(group.rows);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "assign-btn";
    btn.textContent = "Deshacer";
    const status = document.createElement("p");
    status.className = "hint error-text";
    status.setAttribute("role", "status");
    btn.addEventListener("click", async () => {
      if (!confirm("¿Deshacer este pago?")) return;
      const undo = supabase.from("settlements").update({ deleted_at: new Date().toISOString() });
      await runMutation(btn, status, () => group.id ? undo.eq("group_id", group.id) : undo.eq("id", group.rows[0].id), loadBalances);
    });
    row.append(text, btn, status);
    paymentsEl.appendChild(row);
  });

  makeCollapsible(paymentsEl, {
    itemSelector: ".settle-row",
    visibleCount: 2,
    moreLabel: "Mostrar todos los pagos",
    lessLabel: "Mostrar menos"
  });
}

// One pairwise debt. The device owner reads it in the second person, with
// copy (when they pay) or a WhatsApp reminder (when they are owed).
function debtCard(debtor, creditor, detail, me) {
  const card = document.createElement("div");
  card.className = "debt-card";
  const status = document.createElement("p");
  status.className = "hint error-text"; status.setAttribute("role", "status");
  const head = document.createElement("div");
  head.className = "debt-head";
  const main = document.createElement("div");
  main.className = "row-main";
  const title = document.createElement("strong");
  title.className = "debt-title";
  const purchases = detail.pending.filter((e) => e.kind === "purchase").length;
  const sub = document.createElement("span");
  sub.className = "row-sub";
  sub.textContent = purchases === 0 ? "Por pagos anteriores"
    : purchases === 1 ? "1 compra pendiente" : `${purchases} compras pendientes`;
  main.append(title, sub);
  const actions = document.createElement("div");
  actions.className = "debt-actions";
  if (me === debtor || me === creditor) {
    const owe = me === debtor;
    const other = owe ? creditor : debtor;
    card.classList.add("mine");
    title.textContent = owe ? `Le debés a ${other}` : `${other} te debe`;
    const pill = document.createElement("span");
    pill.className = `pill ${owe ? "neg" : "pos"}`;
    pill.textContent = owe ? "Debés" : "Te deben";
    const big = document.createElement("p");
    big.className = "debt-amount";
    big.textContent = fmt(detail.net);
    head.append(personAvatar(other), main, pill);
    actions.append(owe ? payButton(detail.net, other) : reminderLink(other, detail));
    card.append(head, big);
  } else {
    title.textContent = `${debtor} le debe ${fmt(detail.net)} a ${creditor}`;
    head.append(personAvatar(debtor), main);
    card.append(head);
  }
  actions.append(paymentForm(debtor, creditor, detail.net, status));
  card.append(actions, renderDebtDetail(detail), status);
  return card;
}

function describePayment(rows) {
  if (rows.length === 1) return `${rows[0].from_person} le pagó ${fmt(Number(rows[0].amount))} a ${rows[0].to_person}`;
  const summary = describeSettlementGroup(rows, PEOPLE);
  if (summary.kind === "transfer") return `${summary.from} le pagó ${fmt(summary.amount)} a ${summary.to} (saldo simplificado)`;
  if (summary.kind === "offset") return "Compensación de deudas en círculo";
  return rows.map(r => `${r.from_person} → ${r.to_person} ${fmt(Number(r.amount))}`).join(" · ");
}

// Records a full or partial payment. A full payment stores the unrounded
// balance so that fractional shares clear exactly.
function paymentForm(debtor, creditor, net, status) {
  const form = document.createElement("form");
  form.className = "pay-form";
  form.noValidate = true;
  const label = document.createElement("label");
  label.textContent = "Monto ";
  const input = document.createElement("input");
  input.type = "text"; input.inputMode = "decimal";
  input.value = (displayCents(net) / 100).toFixed(2).replace(".", ",");
  label.append(input);
  const btn = document.createElement("button");
  btn.type = "submit"; btn.className = "assign-btn"; btn.textContent = "Marcar como pagado";
  form.append(label, btn);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const paid = amount(input.value);
    const cents = Math.round(paid * 100);
    if (!Number.isFinite(paid) || cents <= 0) { status.textContent = "Escribí un monto mayor que cero, con hasta dos decimales."; return; }
    if (cents > displayCents(net)) { status.textContent = `El monto no puede superar la deuda (${fmt(net)}).`; return; }
    const value = cents === displayCents(net) ? net : paid;
    runMutation(btn, status, () => supabase.from("settlements").insert({ from_person: debtor, to_person: creditor, amount: value }), loadBalances);
  });
  return form;
}

function renderSimplePlan(plan) {
  const card = document.getElementById("simple-card");
  const list = document.getElementById("simple-list");
  list.replaceChildren();
  card.hidden = !plan.simpler;
  if (!plan.simpler) return;
  const record = (btn, status, legs) => runMutation(btn, status, () => {
    const group_id = crypto.randomUUID();
    return supabase.from("settlements").insert(legs.map(l => ({ from_person: l.from, to_person: l.to, amount: l.amount, group_id })));
  }, loadBalances);
  // Circular debts are cancelled together with the first transfer, or alone if nothing else is owed.
  const rows = plan.transfers.length
    ? plan.transfers.map((t, i) => ({ text: `${t.from} le paga ${fmt(t.amount)} a ${t.to}`, from: t.from, to: t.to, amount: t.amount, legs: i === 0 ? [...plan.cycleLegs, ...t.legs] : t.legs }))
    : [{ text: "Las deudas se compensan en círculo: nadie tiene que transferir.", legs: plan.cycleLegs, button: "Compensar" }];
  rows.forEach(({ text, legs, button, from, to, amount }) => {
    const row = document.createElement("div");
    row.className = "settle-row";
    const label = document.createElement("strong");
    label.textContent = text;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "assign-btn"; btn.textContent = button || "Marcar como pagado";
    const status = document.createElement("p");
    status.className = "hint error-text"; status.setAttribute("role", "status");
    btn.addEventListener("click", () => record(btn, status, legs));
    row.append(label);
    if (from && from === getMe(PEOPLE)) row.append(copyButton(amount, `para ${to}`));
    row.append(btn);
    if (legs.length > 1) {
      const note = document.createElement("p");
      note.className = "hint simple-legs";
      note.textContent = "Cubre: " + legs.map(l => `${l.from} → ${l.to} ${fmt(l.amount)}`).join(" · ");
      row.append(note);
    }
    row.append(status);
    list.appendChild(row);
  });
}

const fmt = formatMoney;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

async function runMutation(button, status, mutation, refresh) {
  if (button.disabled) return;
  button.disabled = true; status.textContent = "";
  try {
    const { error } = await mutation();
    if (error) throw error;
    await refresh();
  } catch (error) { status.textContent = friendlyError(error); }
  finally { button.disabled = false; }
}

function renderDebtDetail(account) {
  const details = document.createElement("details");
  details.className = "debt-detail";
  const summary = document.createElement("summary"); summary.textContent = "Ver detalle";
  details.append(summary);
  account.pending.forEach(entry => {
    const row = document.createElement("div"); row.className = "balance-row";
    const label = entry.title || (entry.date ? entry.date.split("-").reverse().join("-") : "Sin fecha");
    const text = document.createElement("span"); text.textContent = `${label} — `;
    const number = document.createElement("strong"); number.textContent = fmt(entry.amount);
    row.append(text, number); details.append(row);
  });
  return details;
}
