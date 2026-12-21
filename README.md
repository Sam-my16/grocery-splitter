# Cuentas Claras — shared grocery bill splitter

A mobile-first web app (installable as a PWA) that a three-person household uses to split
shared purchases item by item and keep a running, explainable balance of who owes whom.

**Live:** <https://sam-my16.github.io/grocery-splitter/> · **UI language:** Spanish ·
**Stack:** vanilla HTML/CSS/JS, Supabase (Postgres + anonymous auth), GitHub Pages

> Built with AI-assisted development: I defined the product, wrote the specs, made the design
> decisions and reviewed/tested each iteration; [Claude Code](https://claude.com/claude-code)
> wrote most of the implementation. See [How it was built](#how-it-was-built).

---

## The problem

Splitting a supermarket receipt evenly is unfair when not everyone uses every item, and
splitting it by hand is tedious. Existing apps split *totals*, not *items*, and their
balances become opaque after a few months of purchases and partial payments.

## What it does

- **Your balance, like a bank app.** Each phone is told once who is using it; *Inicio*
  then shows that person's net balance, what they owe or are owed by each housemate, and
  their latest purchases. Movements and balances use the same personal view.
- **Copy the amount, remind by WhatsApp.** *Copiar monto* puts a debt on the clipboard as a
  bare number (`12345,50`) ready to paste into a transfer app; *Recordale* opens WhatsApp
  with a ready-made reminder listing the pending purchases. Nothing is sent automatically.
- **Item-level splitting.** Import a receipt as CSV, set the default participants for the
  whole purchase, then mark exceptions per item. Shares are computed per item and summed.
- **Receipt → CSV via an LLM.** The app doesn't do OCR itself; a *Copy prompt* button gives a
  ready-made prompt for any multimodal model to turn a receipt photo into the expected CSV.
  The parser is tolerant of what models actually output (fenced code blocks, Spanish/English
  headers, missing header row, quoted names, decimal comma).
- **Quick expenses** for one-off costs that don't need an item list.
- **Explainable balances.** For each pair of people, *Ver detalle* lists the specific
  purchases that make up the outstanding debt, after netting purchases in both directions
  and recorded payments.
- **Settlements without losing history.** *Mark as paid* records a full or partial transfer
  instead of deleting bills; it can be undone.
- **Simplest way to settle.** When pairwise debts form a chain or a cycle, the app proposes
  fewer transfers (A pays C on behalf of B). Each one is stored as the pairwise payments it
  covers, so every pairwise explanation stays valid, and it is undone as a unit.
- **Live updates** across phones, without wiping an edit in progress.
- **Nothing is hard-deleted.** Deleted purchases go to a trash and can be restored; the
  database refuses deletes and logs every change.
- **History** grouped by month, editable after the fact, exportable to CSV; monthly spend by
  category.
- **Draft recovery**: unfinished entries survive reloads (local only).
- Follows the system light/dark preference, with a toggle that pins the opposite scheme; works
  offline as an installed app (data operations still need a connection).

## Technical highlights

**Money correctness.** All validation goes through one pure module
([`js/core.js`](js/core.js)) shared by new purchases, history edits and tests:

- Amounts accept at most two decimals; a purchase is rejected unless the item prices sum
  to the receipt total **in integer cents**, avoiding floating-point false mismatches.
- Equal shares are stored unrounded (for backward compatibility with existing data) and only
  rounded at display time.

**Explaining a net balance.** A pairwise balance is a single number, but users want to know
*which purchases* it corresponds to. `pairAccount` attributes the net debt to the newest
purchases, treating payments and reverse purchases as offsetting the oldest ones first
(FIFO). Two details mattered:

- *Rounding reconciliation:* each row's displayed amount is the difference between rounded
  running totals, so the rows always add up exactly to the displayed balance, even with
  shares like $1000/3.
- *No invented attributions:* if an overpayment creates debt that no purchase explains, it's
  shown as a separate "Saldo por pagos" line instead of being pinned on a bill.

Ties on the same date are broken by ID, so the breakdown doesn't depend on database
response order.

**Modern platform features over custom code.** Guided by
[Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance): `color-scheme` and
`light-dark()` drive the theme (with a `prefers-color-scheme` fallback), tabs use `focusgroup`
for arrow-key navigation (polyfilled where missing) and `hidden="until-found"` so find-in-page
reaches inactive tabs, and third-party scripts are self-hosted in `vendor/` (`npm run vendor`).

**Zero-build architecture.** No framework, no bundler: ES modules served statically by GitHub
Pages, a service worker for installability, cache-busted asset URLs to avoid stale mobile
caches. Supabase provides shared state across devices with anonymous sign-in, so housemates
don't need accounts.

**Access control.** A device joins the household once with a shared code, checked by a
`security definer` function so the code itself is never readable. Row Level Security only
lets household members read, insert and update; there is no delete policy, and a trigger
copies every change into an audit log that only the database owner can read.

**Testing.** 17 unit tests (`node:test`) cover the money and balance rules — malformed CSVs,
fractional shares, half-cent ties, both debt directions, excess payments, corrupted drafts,
and the settle-up plan (chains, cycles, exact clearing of fractional balances).
12 Playwright end-to-end tests run on desktop and mobile viewports against a **mocked
Supabase**, covering failed and repeated saves, keyboard-only assignment, unavailable
`localStorage`, safe rendering of user-provided titles, the join code, trash and restore,
partial and simplified payments, and live refresh. Both suites run on every push in GitHub
Actions.

## How it was built

The project was developed over ~2 months (Sep–Oct 2026) iteratively with Claude Code, driven by
real usage feedback from the household. My role was product owner and reviewer:

- **Specifying behavior.** Each larger change started as a written spec with scope, decisions
  and acceptance checks — e.g. [`docs/ease-of-use-plan.md`](docs/ease-of-use-plan.md) and the
  [debt-detail design](docs/superpowers/specs/2026-10-30-debt-detail-design.md), which works
  through alternatives (showing original shares vs. linking payments to bills vs. FIFO
  offsetting) before committing to one.
- **Making the calls.** e.g. migrating from Firebase to Supabase early on; keeping
  settlements as records instead of deleting history; preserving the existing data schema
  instead of migrating it; no backend or AI service in the app itself.
- **Catching bugs from real use** and turning them into fixes and regression tests —
  inflated debts when a query failed, payments not collapsing in the balance view, clock skew
  on phones breaking anonymous auth (now surfaced as a friendly message).
- **Design.** The visual redesign was prototyped with Claude Design and then applied to the app.

What I took away: the leverage of AI coding comes from precise specs and acceptance criteria,
and the bugs that matter only show up with real users and real data — so tests around the
core invariants (totals match, balances reconcile) were the most valuable part.

## Known limitations

- **One household per database.** Access is a single shared join code; there is no
  per-person login, so the audit log records anonymous device IDs, not names. The code is
  only as strong as its length (attempts are slowed, not rate-limited).
- Splits are equal among the people sharing an item (no weights).
- Drafts are stored per device and not synced.
- "Who am I" is a per-device preference, not authentication: anyone with the household code
  can pick any name and still sees everything.

## Running it

No build step — serve the repository root with any static server.

```bash
npm install
npm test          # unit tests
npm run test:ui   # Playwright E2E (local server on :4173, mocked Supabase)
```

<details>
<summary><b>Deploying your own instance</b></summary>

1. Create a [Supabase](https://supabase.com/) project (free tier is enough) and enable
   **Authentication → Anonymous Sign-Ins**.
2. In the SQL editor, run [`supabase.sql`](supabase.sql) (tables), then
   [`migrations/2026-12-household-softdelete.sql`](migrations/2026-12-household-softdelete.sql)
   after replacing the household code in it (access rules, trash, audit log, realtime).
   Existing installs only need the migration — run it **before** deploying this version.
3. Put the project URL and anon key in [`js/supabase-config.js`](js/supabase-config.js)
   (the anon key is public by design; access is governed by RLS). Edit the `PEOPLE` array
   there to set the household members.
4. Enable GitHub Pages (**Settings → Pages → Deploy from branch `main` / root**).
5. On a phone, use *Add to Home Screen* (iOS) or *Install app* (Android), and enter the
   household code once.

If the app reports a connection or date error, check that the device clock is set
automatically — Supabase's anonymous auth tokens are time-sensitive.

**CSV format:** two columns, item name and final price (discounts applied, no currency
symbol or thousands separator). Header names are flexible (`item`/`producto`,
`price`/`precio`); the header row is optional.

</details>
