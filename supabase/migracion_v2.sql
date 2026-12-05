-- Solo si YA ejecutaste la version anterior de schema.sql.
-- Si vas a empezar de cero, ejecuta schema.sql y no este archivo.

alter table public.categorias add column if not exists fija boolean not null default false;
update public.categorias
   set fija = true
 where tipo = 'gasto' and nombre in ('Vivienda y servicios', 'Escuela', 'Suscripciones');

create table if not exists public.ajustes (
  user_id             uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nombre              text,
  meta_ahorro_mensual numeric(12,2) not null default 0 check (meta_ahorro_mensual >= 0),
  actualizado_en      timestamptz not null default now()
);
alter table public.ajustes enable row level security;
create policy ajustes_propios on public.ajustes
  for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

insert into public.ajustes (user_id) select id from auth.users on conflict do nothing;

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
    (new.id, 'Otros ingresos',       'ingreso', false);
  insert into public.cuentas (user_id, nombre, tipo) values (new.id, 'Efectivo', 'efectivo');
  insert into public.ajustes (user_id) values (new.id);
  return new;
end;
$$;
