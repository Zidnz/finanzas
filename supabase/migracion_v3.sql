-- Solo si YA ejecutaste schema.sql (o migracion_v2.sql) antes del 4 de diciembre de 2026, tarde.
-- Si empiezas de cero, ejecuta solo schema.sql.

alter table public.cuentas add column if not exists tasa_anual numeric(6,3) not null default 0
  check (tasa_anual between 0 and 100);
alter table public.cuentas add column if not exists tope_rendimiento numeric(12,2)
  check (tope_rendimiento is null or tope_rendimiento > 0);

create table if not exists public.metas (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre           text not null check (length(trim(nombre)) > 0),
  monto_objetivo   numeric(12,2) not null check (monto_objetivo > 0),
  fecha_objetivo   date,
  ahorrado_inicial numeric(12,2) not null default 0 check (ahorrado_inicial >= 0),
  cuenta_id        uuid,
  completada       boolean not null default false,
  creado_en        timestamptz not null default now(),
  unique (id, user_id),
  constraint metas_cuenta_fk foreign key (cuenta_id, user_id)
    references public.cuentas (id, user_id) on delete set null (cuenta_id)
);
alter table public.metas enable row level security;
create policy metas_propias on public.metas
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter table public.movimientos add column if not exists meta_id uuid;
alter table public.movimientos add constraint movimientos_meta_fk foreign key (meta_id, user_id)
  references public.metas (id, user_id) on delete set null (meta_id);
alter table public.movimientos add constraint meta_solo_en_transferencias
  check (meta_id is null or tipo = 'transferencia');
create index if not exists movimientos_meta_idx on public.movimientos (meta_id) where meta_id is not null;

-- La vista agrega columnas nuevas: se recrea
drop view if exists public.v_saldos;
create view public.v_saldos with (security_invoker = true) as
select
  c.id, c.user_id, c.nombre, c.tipo, c.activa, c.tasa_anual, c.tope_rendimiento,
  c.saldo_inicial + coalesce(sum(
    case
      when m.tipo = 'ingreso'       and m.cuenta_id         = c.id then  m.monto
      when m.tipo = 'gasto'         and m.cuenta_id         = c.id then -m.monto
      when m.tipo = 'transferencia' and m.cuenta_id         = c.id then -m.monto
      when m.tipo = 'transferencia' and m.cuenta_destino_id = c.id then  m.monto
    end), 0) as saldo
from public.cuentas c
left join public.movimientos m on m.cuenta_id = c.id or m.cuenta_destino_id = c.id
group by c.id;

insert into public.categorias (user_id, nombre, tipo)
select id, 'Rendimientos', 'ingreso' from auth.users
on conflict do nothing;
