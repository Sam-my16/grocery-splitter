-- Instalación nueva, en dos pasos (Project -> SQL Editor -> New query):
--   1. Pegá y corré este archivo (crea las tablas).
--   2. Pegá migrations/2026-12-household-softdelete.sql, cambiá el código del
--      hogar y corrélo (permisos, papelera, registro de cambios, tiempo real).
-- Sin el paso 2 las tablas quedan con RLS activado y sin políticas: la app no
-- puede leer ni escribir nada.

create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  payer text not null,
  total numeric not null,
  items jsonb not null,
  shares jsonb not null,
  title text,
  category text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table public.bills enable row level security;

-- Pagos registrados ("Marcar como pagado"): descuentan deudas sin borrar compras.
-- group_id une los tramos de un pago simplificado (A le paga a C en nombre de B).
create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  from_person text not null,
  to_person text not null,
  amount numeric not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  group_id uuid
);
alter table public.settlements enable row level security;

-- Si cambiás el nombre de alguna persona en js/supabase-config.js (el
-- array PEOPLE), corré esto UNA VEZ para que las compras y pagos ya
-- guardados usen el nombre nuevo (si no, quedan "huérfanos" y no suman
-- en los balances). Reemplazá 'Nahobe' y 'Nubi' por los nombres que
-- corresponda.
-- update public.bills
-- set payer = replace(payer, 'Nahobe', 'Nubi'),
--     shares = replace(shares::text, 'Nahobe', 'Nubi')::jsonb,
--     items = replace(items::text, 'Nahobe', 'Nubi')::jsonb
-- where payer = 'Nahobe' or shares::text like '%Nahobe%' or items::text like '%Nahobe%';
--
-- update public.settlements
-- set from_person = replace(from_person, 'Nahobe', 'Nubi'),
--     to_person = replace(to_person, 'Nahobe', 'Nubi')
-- where from_person = 'Nahobe' or to_person = 'Nahobe';
