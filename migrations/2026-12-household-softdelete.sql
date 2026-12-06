-- Migración para una instalación existente (la de supabase.sql anterior a dic-2026).
-- Project -> SQL Editor -> New query -> pegar todo -> CAMBIAR EL CÓDIGO de abajo -> Run.
-- Correla ANTES de publicar la versión nueva de la app. Es idempotente: se puede
-- volver a correr sin romper nada.
--
-- Qué cambia:
--   1. Sólo los dispositivos que ingresaron el código del hogar pueden leer o escribir.
--   2. Nadie puede borrar filas desde la app: "eliminar" marca deleted_at (papelera).
--   3. Cada alta o cambio queda copiado en audit_log (sólo visible desde el panel).
--   4. Las tablas emiten cambios en tiempo real.
--   5. settlements.group_id agrupa los pagos de un "saldar simplificado".

-- ---------- 1. Código del hogar ----------
create table if not exists public.household_secret (
  id int primary key default 1 check (id = 1),
  join_code text not null check (length(join_code) >= 12)
);
alter table public.household_secret enable row level security;
-- Sin políticas: la app no puede leer el código, sólo compararlo vía join_household.

-- ⚠️ Reemplazá el texto por un código largo (12+ caracteres) y compartilo sólo con el hogar.
insert into public.household_secret (id, join_code) values (1, 'CAMBIAME-por-un-codigo-largo')
on conflict (id) do update set join_code = excluded.join_code;

create table if not exists public.household_members (
  user_id uuid primary key,
  joined_at timestamptz not null default now()
);
alter table public.household_members enable row level security;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from household_members where user_id = auth.uid());
$$;

create or replace function public.join_household(code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if not exists (select 1 from household_secret where join_code = code) then
    perform pg_sleep(1); -- frena los intentos por fuerza bruta
    return false;
  end if;
  insert into household_members (user_id) values (auth.uid()) on conflict do nothing;
  return true;
end $$;

revoke all on function public.join_household(text) from public, anon;
grant execute on function public.join_household(text) to authenticated;
grant execute on function public.is_member() to authenticated;

-- ---------- 2. Papelera en vez de borrado ----------
alter table public.bills add column if not exists deleted_at timestamptz;
alter table public.settlements add column if not exists deleted_at timestamptz;
alter table public.settlements add column if not exists group_id uuid;

drop policy if exists "Allow all for authenticated users" on public.bills;
drop policy if exists "Allow all for authenticated users" on public.settlements;
drop policy if exists "Household members read" on public.bills;
drop policy if exists "Household members insert" on public.bills;
drop policy if exists "Household members update" on public.bills;
drop policy if exists "Household members read" on public.settlements;
drop policy if exists "Household members insert" on public.settlements;
drop policy if exists "Household members update" on public.settlements;

create policy "Household members read" on public.bills for select to authenticated using (public.is_member());
create policy "Household members insert" on public.bills for insert to authenticated with check (public.is_member());
create policy "Household members update" on public.bills for update to authenticated using (public.is_member()) with check (public.is_member());
create policy "Household members read" on public.settlements for select to authenticated using (public.is_member());
create policy "Household members insert" on public.settlements for insert to authenticated with check (public.is_member());
create policy "Household members update" on public.settlements for update to authenticated using (public.is_member()) with check (public.is_member());
-- No hay política de DELETE: la base rechaza cualquier borrado hecho desde la app.

-- ---------- 3. Registro de cambios ----------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  table_name text not null,
  action text not null,
  row_id uuid,
  old_row jsonb,
  new_row jsonb
);
alter table public.audit_log enable row level security;
-- Sin políticas: sólo se consulta desde el panel de Supabase.

create or replace function public.write_audit_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (user_id, table_name, action, row_id, old_row, new_row)
  values (auth.uid(), tg_table_name, tg_op,
          coalesce(new.id, old.id),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

drop trigger if exists audit_bills on public.bills;
create trigger audit_bills after insert or update or delete on public.bills
for each row execute function public.write_audit_log();
drop trigger if exists audit_settlements on public.settlements;
create trigger audit_settlements after insert or update or delete on public.settlements
for each row execute function public.write_audit_log();

-- ---------- 4. Tiempo real ----------
do $$ begin
  alter publication supabase_realtime add table public.bills;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.settlements;
exception when duplicate_object then null; end $$;

-- ---------- Recuperar una compra desde la papelera a mano ----------
-- update public.bills set deleted_at = null where id = '...';
-- Ver quién cambió qué:
-- select at, user_id, table_name, action, old_row, new_row from public.audit_log order by at desc limit 50;
