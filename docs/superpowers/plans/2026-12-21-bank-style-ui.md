# Interfaz estilo banco — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rediseñar Cuentas Claras con look y formato de app de banco: identidad por
dispositivo, pantalla Inicio con tu saldo, barra inferior, Copiar monto y Recordale por WhatsApp.

**Architecture:** La lógica nueva de plata y de textos va como funciones puras en `js/core.js`
(con tests en `tests/core.test.js`). La identidad vive en un módulo nuevo `js/identity.js` y la
pantalla Inicio en `js/home.js`. `js/app.js` sigue cargando los datos y pasa `bills`/`payments`
a Inicio. El CSS se reescribe sobre los mismos tokens claro/oscuro que ya existen.

**Tech Stack:** HTML/CSS/JS con módulos ES sin build, Supabase, Playwright, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-21-bank-style-ui-design.md`. El boceto aprobado
(Inicio, Movimientos y Saldos, en claro y en oscuro) es la referencia visual. Si no tenés el
archivo del boceto, usá la sección "Inicio" del spec.

## Global Constraints

- Antes de tocar HTML, CSS o JS del cliente, usá la skill `modern-web-guidance`
  (`.claude/skills/modern-web-guidance/`) y seguí sus alternativas para lo que no sea Baseline
  Widely available.
- No cambian la base de datos ni las reglas de plata. No hay migraciones.
- Nunca se borra nada de la base: los borrados siguen siendo `deleted_at`.
- Nada se carga desde un CDN nuevo. La fuente Inter se sirve desde `vendor/`.
- `npm test` y `npm run test:ui` pasan al final de cada tarea.
- Al cambiar un archivo cacheado, subí `?v=` en `index.html` y `CACHE_NAME` en `sw.js`
  (desde `cuentas-claras-v8`), y agregá cada archivo nuevo a `APP_SHELL`.
- Textos de la interfaz en español rioplatense, como los actuales.
- Monto copiado: sin `$` ni punto de miles, con coma decimal (`12345,50`); redondo → `12345`.
- Mensaje de WhatsApp: `Holis, me debes {monto} de {compras}, no te olvides`.
- Verde y rojo siempre van acompañados de texto ("Debés", "Te deben", "Estás al día").
  Tamaño táctil mínimo de 44 px. La barra inferior respeta `env(safe-area-inset-bottom)`.

## Review Focus

- `cc-me` guardado con un nombre que ya no está en `PEOPLE` → se ignora y aparece "¿Quién sos?" (test en Tarea 3).
- `localStorage` no disponible → la elección vale para esa sesión y la app funciona igual (test en Tarea 3).
- Saldo de menos de medio centavo → "Estás al día", sin `−$0,00` (test en Tarea 1).
- El portapapeles falla o no existe → el botón dice "No se pudo copiar" y no tira error (test en Tarea 5).
- Títulos con `&`, `?` o emojis → el enlace de WhatsApp los codifica y el texto llega entero (test en Tarea 1 y Tarea 5).

---

### Tarea 1: Funciones puras de saldo, copia y recordatorio

**Files:**
- Modify: `js/core.js`
- Test: `tests/core.test.js`

**Interfaces:**
- Produces:
  - `personBalance(bills, payments, me, people) -> { net: number, others: [{ person: string, net: number, account }] }`.
    `net > 0` = `me` debe. `others` tiene una entrada por persona distinta de `me`, en el orden
    de `people`. `account` es el `pairAccount` desde el lado del deudor (como hoy en
    `loadBalances`), así el detalle y el recordatorio usan `pending`.
  - `balanceState(net) -> "owe" | "owed" | "even"`: `"even"` cuando `displayCents(net) === 0`.
  - `copyAmount(value: number) -> string`: con `Math.abs`, redondeado con `displayCents`.
  - `billImpact(bill, me) -> number | null`: si pagó `me`, suma de `shares` de los demás (positivo);
    si no, `-shares[me]`; `null` si `me` no pagó y no tiene parte (> 0,009).
  - `reminderText(amountText: string, pending) -> string`, donde `pending` es el de `pairAccount`.
  - `whatsappUrl(text) -> string`: `"https://wa.me/?text=" + encodeURIComponent(text)`.

- [ ] **Paso 1: Escribir los tests que fallan** (en `tests/core.test.js`)

```js
test('personal balance sums pairwise nets and keeps each pair', () => {
  const bills = [
    { id: 'a', date: '2026-12-01', title: 'Súper', payer: 'Nubi', shares: { Sammy: 100, Nubi: 100 } },
    { id: 'b', date: '2026-12-02', title: 'Cine', payer: 'Sammy', shares: { Sammy: 30, Gabriel: 30 } }
  ];
  const result = personBalance(bills, [], 'Sammy', people);
  assert.equal(result.net, 70);
  assert.deepEqual(result.others.map(o => [o.person, o.net]), [['Nubi', 100], ['Gabriel', -30]]);
  assert.equal(result.others[0].account.pending[0].title, 'Súper');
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
```

- [ ] **Paso 2:** `npm test`. Resultado esperado: FAIL (`personBalance` no está exportada).
- [ ] **Paso 3: Implementar las seis funciones en `js/core.js`**, exportadas. `personBalance`
  reusa `pairAccount`. `reminderText` arma la lista con `Intl.ListFormat('es', { type: 'conjunction' })`.
  Una entrada sin título usa `la compra del DD/MM`.
- [ ] **Paso 4:** `npm test`. Resultado esperado: todo en verde.
- [ ] **Paso 5: Commit** `Add personal balance, copy and reminder helpers`.

### Tarea 2: Fuente Inter en `vendor/`

**Files:**
- Modify: `package.json` (devDependency `@fontsource-variable/inter@5.3.2` y su copia en el script `vendor`), `index.html`, `sw.js`, `css/style.css`, `vendor/README.md`
- Create: `vendor/inter-latin-wght-normal.woff2`

- [ ] **Paso 1:** `npm install`. Agregá al script `vendor` la copia de
  `node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2` a `vendor/`, y corré `npm run vendor`.
- [ ] **Paso 2:** En `css/style.css`: `@font-face { font-family: "Inter"; src: url("../vendor/inter-latin-wght-normal.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }`
  y `body { font-family: Inter, system-ui, …; font-variant-numeric: tabular-nums; }`. Sacá
  Bricolage Grotesque y Work Sans de todo el CSS.
- [ ] **Paso 3:** Sacá de `index.html` el `preconnect` y el `<link>` de Google Fonts, y
  agregá `<link rel="preload" as="font" type="font/woff2" crossorigin>` para la fuente. Agregá
  la fuente a `APP_SHELL`, subí `CACHE_NAME` y el `?v=` del CSS. En `vendor/README.md`, una
  línea con la licencia (OFL) y el origen.
- [ ] **Paso 4:** `npm test && npm run test:ui`. Resultado esperado: todo en verde. La ruta
  de Google Fonts de los tests ya no se usa; sacala de `openApp`.
- [ ] **Paso 5: Commit** `Self-host Inter`.

### Tarea 3: Identidad por dispositivo ("¿Quién sos?")

**Files:**
- Create: `js/identity.js`
- Modify: `index.html`, `js/app.js`, `sw.js`
- Test: `tests/ui/identity.spec.js` (nuevo); el helper `openApp` pasa a `tests/ui/helpers.js`
  y lo importan los dos specs.

**Interfaces:**
- Produces (en `js/identity.js`):
  - `getMe(people) -> string | null`: lee `localStorage["cc-me"]`. Devuelve `null` si no hay
    valor, si no está en `people` o si el almacenamiento falla.
  - `setMe(name)`: lo guarda en memoria y en `localStorage`, ignorando errores de almacenamiento.
  - `askWho(people) -> Promise<string>`: muestra `#who-card`, resuelve con la persona elegida y
    la oculta.
- `openApp(page, fixtures, { member = true, me = 'Sammy' })`: siembra `cc-me` con
  `addInitScript`; con `me: null` no siembra nada.

- [ ] **Paso 1: Escribir los tests que fallan** en `tests/ui/identity.spec.js`:
  - `a device without an identity asks who you are before showing Inicio`: con `me: null`,
    `#who-card` visible, con un botón por persona. Al tocar "Nubi" se oculta el cuadro, el
    saludo dice "Nubi" y `localStorage["cc-me"] === "Nubi"`.
  - `an identity not in the household is ignored`: con `cc-me = "Pedro"`, aparece `#who-card`.
  - `tapping your avatar lets you switch person`: el botón con nombre "Cambiar de persona"
    abre `#who-card`. Al elegir "Gabriel", el saludo cambia.
  - `without storage the choice lasts for the session`: `localStorage.setItem` tira error;
    elegir "Sammy" muestra Inicio sin errores de página.
- [ ] **Paso 2:** `npx playwright test tests/ui/identity.spec.js --trace off`. Resultado
  esperado: FAIL (`#who-card` no existe).
- [ ] **Paso 3:** Agregar `<section id="who-card">` (oculto) a `index.html`, implementar
  `js/identity.js` y llamarlo desde `start()` en `app.js`. Si `getMe` devuelve `null`, se
  espera `askWho` antes de mostrar Inicio. Agregar `identity.js` a `APP_SHELL`.
- [ ] **Paso 4:** `npm run test:ui -- --trace off`. Resultado esperado: todo en verde.
- [ ] **Paso 5: Commit** `Ask which household member is using the device`.

### Tarea 4: Navegación inferior, pantalla Inicio y base visual

**Files:**
- Create: `js/home.js`
- Modify: `index.html`, `js/app.js`, `css/style.css`, `sw.js`
- Test: `tests/ui/home.spec.js` (nuevo), `tests/ui/purchases.spec.js`

**Interfaces:**
- Consumes: `personBalance`, `balanceState`, `billImpact`, `copyAmount`, `reminderText`,
  `whatsappUrl` (Tarea 1); `getMe` (Tarea 3); `fmt` de `app.js` (exportalo desde `core.js`
  como `formatMoney(n)`, y que `app.js` lo use).
- Produces: `renderHome({ bills, payments, me, people, onNavigate(tabId) })` en `js/home.js`.
  `app.js` lo llama desde `refreshAll()` con los mismos datos que ya trae para Saldos. Unificá
  la carga en una función `loadData()` para no pedir lo mismo dos veces.
- Pestañas (`role="tab"`, siguen en un `tablist` con `focusgroup`, ahora en `<nav>` fijo
  abajo): `Inicio` (`#home`), `Nueva` (`#new-bill`), `Movimientos` (`#history`),
  `Saldos` (`#balances`). La seleccionada al abrir es `Inicio`.

- [ ] **Paso 1: Escribir los tests que fallan** en `tests/ui/home.spec.js`, con las compras de
  la Tarea 1 como datos de prueba y `me = 'Sammy'`:
  - `home shows the personal balance with words, not only colour`: la tarjeta de saldo dice
    `−$70,00` y "Debés en total". Sin datos: "Estás al día".
  - `home lists each person with copy and reminder actions`: el renglón de Nubi tiene
    "Le debés", `$100,00` y el botón "Copiar". El de Gabriel tiene "Te debe" y el enlace
    "Recordale", cuyo `href` decodificado es
    `Holis, me debes $30,00 de Cine, no te olvides`.
  - `recent movements show my side of the last five purchases I am in`: con 7 compras en las
    que participa Sammy, se ven 5, la más nueva primero y con signo. Una compra sin Sammy
    no aparece.
  - `quick actions open Nueva and Saldos`: "Nueva compra" selecciona la pestaña `Nueva`;
    "Saldar" selecciona `Saldos`.
- [ ] **Paso 2:** En `purchases.spec.js`, renombrar las pestañas en los tests
  (`Nueva compra`→`Nueva`, `Historial`→`Movimientos`, `Balances`→`Saldos`). Los tests que
  cargan compras empiezan tocando `Nueva`. El test de flechas recorre
  `Inicio → Nueva → Movimientos → Saldos`.
- [ ] **Paso 3:** `npm run test:ui -- --trace off`. Resultado esperado: FAIL en los tests nuevos.
- [ ] **Paso 4:** Implementarlo: marcado de Inicio y `<nav>` en `index.html`, `js/home.js`,
  y la base visual de `css/style.css`. La base son tokens claro/oscuro con superficies
  blancas, sombras suaves sin bordes, radios de 16–20 px, tarjeta de saldo con degradado
  verde, botones e inputs nuevos, y barra inferior con íconos SVG en línea. Se sacan los bordes
  de 2,5 px y las sombras duras. El selector de tema se mueve al encabezado de Inicio y el
  selector de colores por persona sigue funcionando. Agregar `home.js` a `APP_SHELL` y subir
  versiones.
- [ ] **Paso 5:** `npm test && npm run test:ui -- --trace off`. Resultado esperado: todo en verde.
- [ ] **Paso 6:** Capturas de Inicio en 390×844, en claro y en oscuro; compararlas con el
  boceto aprobado.
- [ ] **Paso 7: Commit** `Add Inicio screen and bottom navigation`.

### Tarea 5: Saldos — lo tuyo primero, Copiar monto y Recordale

**Files:**
- Modify: `js/app.js` (`loadBalances`, `renderSimplePlan`), `css/style.css`
- Test: `tests/ui/purchases.spec.js` (o `tests/ui/balances.spec.js` nuevo)

**Interfaces:**
- Consumes: `copyAmount`, `reminderText`, `whatsappUrl`, `formatMoney`, `getMe`.
- Produces: `copyButton(value: number) -> HTMLButtonElement` en `app.js`, exportado o
  compartido con `home.js` (ponelo en `js/home.js` y que `app.js` lo importe). Escribe
  `copyAmount(value)` con `navigator.clipboard.writeText`, muestra "Copiado ✓" durante
  2000 ms y, si falla, "No se pudo copiar".

- [ ] **Paso 1: Escribir los tests que fallan:**
  - `my debts come first, then the others`: con deudas Sammy→Nubi y Gabriel→Nubi, la primera
    tarjeta bajo "Tus deudas" es la de Nubi y la de Gabriel→Nubi está bajo "Entre los demás".
  - `copy writes the bare amount`: con permisos `clipboard-read`/`clipboard-write` (en el
    proyecto mobile, saltear si no los da), tocar "Copiar monto" deja `12345,5`→`"12345,50"`
    en el portapapeles y el botón dice "Copiado ✓".
  - `copy failure is reported, not thrown`: si `navigator.clipboard.writeText` rechaza, el
    botón dice "No se pudo copiar" y no hay `pageerror`.
  - `reminder only appears where someone owes you`: "Recordale" aparece en "Gabriel te debe"
    y no en "Le debés a Nubi". Su `href` codifica títulos con `&`.
  - `simplified transfer you pay has a copy button`: en "Forma más simple", el traspaso
    `Sammy → …` tiene "Copiar". Los que no son tuyos, no.
- [ ] **Paso 2:** Correr los tests. Resultado esperado: FAIL.
- [ ] **Paso 3:** Implementarlo como en el boceto: tarjetas con avatar, etiqueta
  "Debés"/"Te deben", monto grande y acciones. Sin cambios en `paymentForm`, salvo el estilo.
  El detalle ("Ver detalle") y "Pagos registrados" se mantienen.
- [ ] **Paso 4:** `npm run test:ui -- --trace off`. Resultado esperado: todo en verde.
- [ ] **Paso 5: Commit** `Show my debts first with copy and WhatsApp reminder`.

### Tarea 6: Movimientos — filas de transacción y filtros

**Files:**
- Modify: `index.html` (sección `#history`), `js/app.js` (`loadHistory`), `css/style.css`
- Test: `tests/ui/purchases.spec.js`

**Interfaces:**
- Consumes: `billImpact`, `getMe`, `formatMoney`.
- Filtros (botones con `aria-pressed`): `Todos` · `Donde estoy` (`billImpact !== null`) ·
  `Pagué yo` (`payer === me`) · `Papelera` (muestra la papelera actual en lugar de la lista).
  Se filtra en el cliente, sin volver a pedir datos.

- [ ] **Paso 1: Escribir los tests que fallan:**
  - `movements show total and my side`: cada fila muestra el título, "pagó X" o "pagaste vos"
    y el total. Debajo, "tu parte −$X", "te deben +$X" o "no participaste".
  - `filters narrow the list and the trash is one of them`: "Pagué yo" deja solo las compras de
    Sammy, y "Papelera" muestra `#trash-list` con el botón de restaurar.
  - Los tests que ya existen de editar, borrar, restaurar y exportar CSV siguen pasando. La
    edición se abre tocando la fila, que sigue siendo un `<details>`.
- [ ] **Paso 2:** Correr los tests. Resultado esperado: FAIL.
- [ ] **Paso 3:** Implementarlo como en el boceto: tarjeta "Gastado este mes" con barras por
  categoría, chips de filtro, encabezados por mes y fila con ícono de categoría. Exportar CSV
  pasa a un botón con ícono y nombre accesible "Exportar CSV".
- [ ] **Paso 4:** `npm test && npm run test:ui -- --trace off`. Resultado esperado: todo en verde.
- [ ] **Paso 5: Commit** `Restyle movements as transactions with filters`.

### Tarea 7: Nueva compra, pulido y cierre

**Files:**
- Modify: `css/style.css`, `index.html`, `sw.js`, `README.md` (captura y descripción)

- [ ] **Paso 1:** Pasar el formulario de Nueva compra, el ingreso al hogar, el cartel de
  cambios y los estados vacíos al estilo nuevo, sin cambiar campos ni flujo.
- [ ] **Paso 2:** Revisar contraste (AA) en claro y en oscuro sobre la tarjeta de saldo, los
  chips y los montos verdes y rojos. Revisar el área segura de la barra inferior y que ningún
  contenido quede tapado por ella (`padding-bottom` de `main`).
- [ ] **Paso 3:** Subir el `?v=` final y `CACHE_NAME`. Correr `npm test && npm run test:ui -- --trace off`.
  Resultado esperado: todo en verde en desktop y en mobile.
- [ ] **Paso 4:** Capturas de las cuatro pantallas en 390×844, en claro y en oscuro, para el usuario.
- [ ] **Paso 5: Commit** `Polish bank-style UI`.
