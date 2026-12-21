# Interfaz estilo banco — diseño

## Intención

La app funciona bien, pero el estilo neo-brutalista (bordes negros gruesos, sombras duras)
no se siente como una app de plata. Se busca el look y el formato de una app de banco
(Mercado Pago, Ualá, Brubank): abrís la app y ves **tu** saldo. Para eso la app tiene que
saber quién la está usando en cada dispositivo. Además, se agrega un botón para copiar lo
que debés y pegarlo en Mercado Pago al transferir.

## Objetivos

- Look moderno de banco en toda la app, en claro y en oscuro.
- Identidad por dispositivo: "¿Quién sos?" (Sammy / Nubi / Gabriel). Se elige una vez y se
  puede cambiar.
- Nueva pantalla **Inicio** con tu saldo, acciones rápidas y tus últimos movimientos.
- Navegación con barra inferior fija: Inicio · Nueva · Movimientos · Saldos.
- Botón **Copiar monto** en cada deuda que te toca pagar.

## No objetivos

- No cambia la base de datos, ni las reglas de plata, ni la forma de cargar compras.
- No hay cuentas ni contraseñas por persona: la identidad es una preferencia local del
  dispositivo, no una medida de seguridad. Cualquiera de la casa sigue viendo y editando todo.
- No hay integración con Mercado Pago: solo se copia al portapapeles.

## Anti-objetivos

- Que algún monto cambie de valor por el rediseño.
- Que se oculten las deudas entre otras personas: lo tuyo va primero, pero el detalle de
  todos sigue disponible.
- Agregar un framework, un bundler o librerías desde un CDN.

## Restricciones

- App sin build (HTML/CSS/JS con módulos ES), servida desde GitHub Pages.
- La lógica de plata se mantiene pura y probada en `js/core.js`.
- `npm test` y `npm run test:ui` tienen que pasar (los tests de interfaz se actualizan a la
  nueva navegación).
- Subir `?v=` en `index.html` y `CACHE_NAME` en `sw.js`.
- Seguir la guía `modern-web-guidance` para HTML, CSS y JS.

## Enfoques considerados

- **A. Inicio + rediseño completo (elegido).** Pantalla Inicio con tu saldo; las secciones
  actuales se restylean y se mueven a una barra inferior. Es la única opción que da la
  experiencia de banco. Su costo: más cambios y actualizar los tests de interfaz.
- **B. Solo restyle, con la tarjeta de saldo dentro de Balances.** Más chico, pero lo primero
  que ves sigue siendo el formulario de compra.
- **C. Reescribir como app de pantallas con rutas y transiciones.** Demasiado riesgo para lo
  que suma.

## Diseño

### Identidad ("¿Quién sos?")

- Se guarda en `localStorage` (`cc-me`), igual que el tema y los colores.
- Si no hay identidad guardada, después de entrar al hogar se muestra una tarjeta con las tres
  personas como botones grandes (avatar + nombre). Hasta que elijas, no se ve Inicio.
- Para cambiarla: tocás tu avatar arriba en Inicio y abre el mismo selector.
- El selector de color por persona que existe hoy sigue funcionando.

### Inicio

```
┌──────────────────────────────┐
│ Hola, Sammy            (S) ☾ │
│ ╭──────────────────────────╮ │
│ │ Tu saldo                 │ │  tarjeta con degradado
│ │ −$12.345,50              │ │  "Debés" / "Te deben" / "Estás al día"
│ │ Debés en total           │ │
│ ╰──────────────────────────╯ │
│  (+) Nueva compra  (⇄) Saldar │  acciones rápidas
│                              │
│ Con cada uno                 │
│ Nubi   le debés  $12.345,50 ⧉│  ⧉ = Copiar monto
│ Gabriel te debe   $3.000,00  │
│                              │
│ Últimos movimientos          │
│ 🛒 Súper Coto     ayer       │
│    pagó Nubi      −$4.200,00 │  tu parte; rojo si la debés,
│ 🍽 Cena           12 dic     │  verde si te la deben
│    pagaste vos    +$6.000,00 │
├──────────────────────────────┤
│ Inicio  Nueva  Movim.  Saldos│  barra inferior fija
└──────────────────────────────┘
```

- **Tu saldo** = suma de `pairAccount(bills, payments, yo, otro).net` sobre las otras
  personas (positivo = debés). Es una función nueva y pura en `js/core.js`, con tests.
- **Con cada uno:** un renglón por persona con el neto entre ustedes dos. Las deudas que te
  toca pagar llevan el botón Copiar monto.
- **Últimos movimientos:** las 5 compras más recientes en las que participás (como pagador o
  con parte), con tu impacto en el saldo. Un enlace "Ver todos" lleva a Movimientos.
- "Saldar" lleva a la pantalla Saldos.

### Movimientos (antes Historial) y Saldos (antes Balances)

- Mismo contenido y funciones que hoy (categorías del mes, lista por mes, edición, exportar,
  papelera, pagos registrados, forma más simple, deshacer), restyleados.
- En la lista, cada compra se ve como una transacción: ícono de categoría, título, fecha y
  quién pagó, y a la derecha el total. Debajo, en chico, tu parte.
- **Saldos** muestra primero las deudas en las que estás vos, después las del resto. Cada
  deuda tuya y cada transferencia de "Forma más simple" que te toca pagar lleva Copiar monto.

### Copiar monto

- Copia el número solo: sin `$`, sin punto de miles, con coma decimal (`12345,50`), y sin
  decimales cuando es redondo (`12345`). Es una función pura en `core.js`, con tests.
- El botón muestra "Copiado ✓" por 2 s. Si el portapapeles falla, dice "No se pudo copiar".
- Formato elegido para Mercado Pago sin haberlo probado ahí; si no funciona al pegar, se
  cambia en esa función.

### Recordar por WhatsApp

- Botón **Recordale** al lado de cada "Te debe" (en Inicio y en Saldos). Solo a demanda: no
  hay avisos automáticos ni push.
- Abre `https://wa.me/?text=…` con el mensaje ya escrito; elegís el chat en WhatsApp.
- Texto (pedido por el usuario): `Holis, me debes {monto} de {compras}, no te olvides`.
  - `{monto}` con el formato de la app (`$3.000,00`).
  - `{compras}`: las compras pendientes de esa deuda (`pending` de `pairAccount`), unidas
    con comas e "y"; hasta 3 por título, más de 3 → "5 compras"; sin título → "la compra
    del 12/12".
- Función pura en `core.js`, con tests.
- Se descartó la notificación push: necesita servidor de envío, permisos y en iPhone la app
  instalada, para algo que el usuario quiere disparar a mano.

### Look

- Fondo gris muy claro, tarjetas blancas sin borde, con sombra suave y esquinas de 16–20 px.
- Tarjeta de saldo con degradado en el verde actual de la app, texto blanco.
- Tipografía Inter (cifras tabulares para los montos). La fuente se sirve desde `vendor/`,
  como pide CLAUDE.md, en lugar de Google Fonts.
- Verde/rojo solo para montos a favor/en contra, siempre acompañados del texto
  ("Debés" / "Te deben"), no solo del color.
- Modo oscuro con la misma estructura, sobre la base de colores que ya existe.
- Botones de al menos 44 px; la barra inferior respeta el área segura del iPhone.

## Boceto aprobado

El look quedó aprobado sobre un boceto estático (Inicio, Movimientos y Saldos, en claro y
en oscuro). Sumó:

- Saldo de la tarjeta con signo (`−$9.345,50`) y además el texto ("Debés en total").
- Filtros en Movimientos: Todos · Donde estoy · Pagué yo · Papelera (la papelera actual).
- Exportar CSV como ícono en el encabezado de Movimientos.
- Sin campanita de avisos: estaba en el boceto como decoración, pero la app no tiene avisos.

## Qué queda a criterio de quien lo construye

- Íconos (SVG en línea, sin librería) y valores exactos de colores y espaciados.
- Cómo se ve "Nueva compra" por dentro, mientras mantenga los mismos campos y flujo.
- Si la navegación sigue siendo `role="tablist"` o pasa a ser `<nav>` con botones, según
  lo que indique la guía de accesibilidad.
