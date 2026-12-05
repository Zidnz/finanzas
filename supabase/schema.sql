-- =====================================================================
-- Finanzas personales - esquema para Supabase (PostgreSQL 15+)
-- Ejecutar completo en: Supabase > SQL Editor > New query > Run
-- =====================================================================

-- ---------- Cuentas (debito, credito, efectivo, ahorro, inversion) ----------
create table public.cuentas (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre        text not null check (length(trim(nombre)) > 0),
  tipo          text not null check (tipo in ('debito','credito','efectivo','ahorro','inversion')),
  -- En tarjetas de credito usa un saldo inicial NEGATIVO (lo que debes).
  saldo_inicial numeric(12,2) not null default 0,
  -- Rendimiento anual (%) antes de impuestos, con capitalizacion diaria. Ej. Cajita Turbo 13.
  tasa_anual       numeric(6,3) not null default 0 check (tasa_anual between 0 and 100),
  -- Monto maximo que gana esa tasa (Cajita Turbo: 25,000). NULL = sin tope.
  tope_rendimiento numeric(12,2) check (tope_rendimiento is null or tope_rendimiento > 0),
  activa        boolean not null default true,
  creado_en     timestamptz not null default now(),
  unique (user_id, nombre),
  unique (id, user_id)            -- permite FKs compuestas (misma persona)
);

-- ---------- Categorias ----------
create table public.categorias (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre    text not null check (length(trim(nombre)) > 0),
  tipo      text not null check (tipo in ('gasto','ingreso')),
  fija      boolean not null default false,   -- gasto fijo (renta, suscripciones) vs variable
  creado_en timestamptz not null default now(),
  unique (user_id, nombre, tipo),
  unique (id, user_id)
);

-- ---------- Metas de ahorro (PC, viaje, fondo de emergencia...) ----------
create table public.metas (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre           text not null check (length(trim(nombre)) > 0),
  monto_objetivo   numeric(12,2) not null check (monto_objetivo > 0),
  fecha_objetivo   date,
  ahorrado_inicial numeric(12,2) not null default 0 check (ahorrado_inicial >= 0),
  cuenta_id        uuid,                 -- donde vive el dinero (define la tasa de rendimiento)
  completada       boolean not null default false,
  creado_en        timestamptz not null default now(),
  unique (id, user_id),
  constraint metas_cuenta_fk foreign key (cuenta_id, user_id)
    references public.cuentas (id, user_id) on delete set null (cuenta_id)
);

-- ---------- Movimientos ----------
create table public.movimientos (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cuenta_id         uuid not null,
  categoria_id      uuid,
  cuenta_destino_id uuid,
  meta_id           uuid,                                       -- aporte (o retiro) asociado a una meta
  fecha             date not null default current_date,
  monto             numeric(12,2) not null check (monto > 0),   -- siempre positivo; el tipo da el signo
  tipo              text not null check (tipo in ('gasto','ingreso','transferencia')),
  descripcion       text,
  origen            text not null default 'manual' check (origen in ('manual','csv')),
  hash_import       text,                                       -- evita duplicados al reimportar un CSV
  creado_en         timestamptz not null default now(),

  -- Las FKs compuestas garantizan que la cuenta/categoria sea del mismo usuario.
  constraint movimientos_cuenta_fk    foreign key (cuenta_id, user_id)
    references public.cuentas (id, user_id) on delete restrict,
  constraint movimientos_destino_fk   foreign key (cuenta_destino_id, user_id)
    references public.cuentas (id, user_id) on delete restrict,
  constraint movimientos_categoria_fk foreign key (categoria_id, user_id)
    references public.categorias (id, user_id) on delete set null (categoria_id),
  constraint movimientos_meta_fk foreign key (meta_id, user_id)
    references public.metas (id, user_id) on delete set null (meta_id),
  constraint meta_solo_en_transferencias check (meta_id is null or tipo = 'transferencia'),

  -- Transferencia <=> tiene cuenta destino, y no puede ser la misma cuenta
  constraint transferencia_coherente check ((tipo = 'transferencia') = (cuenta_destino_id is not null)),
  constraint destino_distinto check (cuenta_destino_id is distinct from cuenta_id),
  constraint transferencia_sin_categoria check (tipo <> 'transferencia' or categoria_id is null),
  constraint import_unico unique (user_id, hash_import)        -- NULLs (capturas manuales) no chocan
);

create index movimientos_user_fecha_idx on public.movimientos (user_id, fecha desc);
create index movimientos_cuenta_idx     on public.movimientos (cuenta_id);
create index movimientos_destino_idx    on public.movimientos (cuenta_destino_id);
create index movimientos_categoria_idx  on public.movimientos (categoria_id);
create index movimientos_meta_idx       on public.movimientos (meta_id) where meta_id is not null;

-- ---------- Reglas de categorizacion (texto contenido en la descripcion -> categoria) ----------
create table public.reglas_categoria (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  patron       text not null check (length(trim(patron)) > 0),
  categoria_id uuid not null,
  creado_en    timestamptz not null default now(),
  constraint reglas_categoria_fk foreign key (categoria_id, user_id)
    references public.categorias (id, user_id) on delete cascade,
  unique (user_id, patron)
);

-- ---------- Ajustes del usuario (nombre para el saludo, meta de ahorro) ----------
create table public.ajustes (
  user_id             uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nombre              text,
  meta_ahorro_mensual numeric(12,2) not null default 0 check (meta_ahorro_mensual >= 0),
  actualizado_en      timestamptz not null default now()
);

-- =====================================================================
-- Row Level Security: cada usuario solo ve y modifica sus propias filas.
-- Esto es lo que protege tus datos; la "anon/publishable key" es publica.
-- =====================================================================
alter table public.cuentas          enable row level security;
alter table public.categorias       enable row level security;
alter table public.movimientos      enable row level security;
alter table public.reglas_categoria enable row level security;
alter table public.ajustes          enable row level security;
alter table public.metas            enable row level security;

create policy metas_propias on public.metas
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy ajustes_propios on public.ajustes
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy cuentas_propias on public.cuentas
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy categorias_propias on public.categorias
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy movimientos_propios on public.movimientos
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy reglas_propias on public.reglas_categoria
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- =====================================================================
-- Vistas (security_invoker = respetan el RLS de quien consulta)
-- =====================================================================

-- Saldo actual por cuenta
create view public.v_saldos with (security_invoker = true) as
select
  c.id,
  c.user_id,
  c.nombre,
  c.tipo,
  c.activa,
  c.tasa_anual,
  c.tope_rendimiento,
  c.saldo_inicial + coalesce(sum(
    case
      when m.tipo = 'ingreso'       and m.cuenta_id         = c.id then  m.monto
      when m.tipo = 'gasto'         and m.cuenta_id         = c.id then -m.monto
      when m.tipo = 'transferencia' and m.cuenta_id         = c.id then -m.monto
      when m.tipo = 'transferencia' and m.cuenta_destino_id = c.id then  m.monto
    end), 0) as saldo
from public.cuentas c
left join public.movimientos m
  on m.cuenta_id = c.id or m.cuenta_destino_id = c.id
group by c.id;

-- Resumen mensual por categoria (util para analizar desde Python/SQL)
create view public.v_resumen_mensual with (security_invoker = true) as
select
  m.user_id,
  date_trunc('month', m.fecha)::date        as mes,
  m.tipo,
  coalesce(cat.nombre, 'Sin categoria')     as categoria,
  sum(m.monto)                              as total,
  count(*)                                  as n_movimientos
from public.movimientos m
left join public.categorias cat on cat.id = m.categoria_id
where m.tipo in ('gasto','ingreso')
group by m.user_id, date_trunc('month', m.fecha), m.tipo, coalesce(cat.nombre, 'Sin categoria');

-- =====================================================================
-- Datos iniciales al crear tu usuario
-- =====================================================================
create or replace function public.crear_datos_iniciales()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.categorias (user_id, nombre, tipo, fija) values
    (new.id, 'Comida',               'gasto',   false),
    (new.id, 'Transporte',           'gasto',   false),
    (new.id, 'Vivienda y servicios', 'gasto',   true),
    (new.id, 'Escuela',              'gasto',   true),
    (new.id, 'Suscripciones',        'gasto',   true),
    (new.id, 'Salud',                'gasto',   false),
    (new.id, 'Entretenimiento',      'gasto',   false),
    (new.id, 'Ropa',                 'gasto',   false),
    (new.id, 'Otros gastos',         'gasto',   false),
    (new.id, 'Sueldo',               'ingreso', false),
    (new.id, 'Rendimientos',         'ingreso', false),
    (new.id, 'Otros ingresos',       'ingreso', false);

  insert into public.cuentas (user_id, nombre, tipo) values
    (new.id, 'Efectivo', 'efectivo');

  insert into public.ajustes (user_id) values (new.id);

  return new;
end;
$$;

create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_datos_iniciales();

-- =====================================================================
-- Permisos de la API (Data API). Los proyectos nuevos de Supabase ya no
-- los conceden solos: solo usuarios con sesion iniciada pueden usar las
-- tablas, y el RLS de arriba limita cada fila a su dueño.
-- =====================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.cuentas, public.categorias, public.movimientos,
  public.metas, public.reglas_categoria, public.ajustes
  to authenticated;
grant select on public.v_saldos, public.v_resumen_mensual to authenticated;
