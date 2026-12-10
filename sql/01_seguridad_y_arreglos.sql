-- ============================================================
--  Yarby · Control de pagos
--  01_seguridad_y_arreglos.sql   ·   10 de diciembre de 2026
--
--  Escrito DESPUÉS de mirar tu base, no a ciegas:
--    · v_pagos NO duplica filas hoy (15 pagos = 15 filas), así que
--      NO se recrea la vista. Solo se le cierra la puerta.
--    · Todas tus políticas de lectura son para usuarios con sesión
--      y con condición "true", así que cerrar la vista no deja a
--      nadie sin ver sus pagos.
--    · borrar_persona y borrar_simulados ya existen: no se tocan.
--
--  Es idempotente: se puede correr más de una vez.
-- ============================================================


-- ============================================================
--  1. LA BRECHA CRÍTICA
--     Hoy cualquiera con la clave pública lee todos los pagos sin
--     iniciar sesión, porque una vista corre con los permisos de
--     su dueño y no hereda el RLS de sus tablas.
--     security_invoker = on la obliga a respetar el RLS de quien
--     consulta. La definición de la vista NO cambia.
-- ============================================================
alter view public.v_pagos set (security_invoker = on);

revoke all on public.v_pagos       from anon;
revoke all on public.pagos         from anon;
revoke all on public.verificaciones from anon;
revoke all on public.perfiles      from anon;
revoke all on public.actividad     from anon;
revoke all on public.canales       from anon;

grant select on public.v_pagos to authenticated;


-- ============================================================
--  2. QUIÉN SOY, PARA USARLO EN LAS REGLAS
-- ============================================================
create or replace function public.mi_rol()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select rol from public.perfiles where id = auth.uid() and activo
$$;

revoke all on function public.mi_rol() from public, anon;
grant execute on function public.mi_rol() to authenticated;


-- ============================================================
--  3. NADIE SE ASCIENDE SOLO
--     Tu política perfiles_propio_editar deja que cada quien edite
--     su propia fila. Eso está bien para la foto y el tema, pero
--     hoy también le deja cambiarse el ROL a FIX desde la consola
--     del navegador. Este trigger lo impide sin quitarte la política.
-- ============================================================
create or replace function public.proteger_rol_y_estado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  quien text := public.mi_rol();
begin
  if new.rol is distinct from old.rol or new.activo is distinct from old.activo then
    if quien = 'FIX' then
      return new;                                     -- FIX manda sobre todos
    end if;
    if quien = 'MAIN' and old.rol <> 'FIX' and new.rol <> 'FIX' then
      return new;                                     -- MAIN no toca ni crea FIX
    end if;
    raise exception 'SIN_PERMISO: solo Sistemas (FIX) o el Dueño (MAIN) cambian el rol o el estado.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_proteger_rol_y_estado on public.perfiles;
create trigger trg_proteger_rol_y_estado
  before update on public.perfiles
  for each row execute function public.proteger_rol_y_estado();


-- ============================================================
--  4. LA NOTIFICACIÓN ORIGINAL (botón naranja "Noti")
--     Vive en la tabla pagos, no en la vista, para no tener que
--     recrear v_pagos. La aplicación la pide solo cuando alguien
--     abre el botón.
-- ============================================================
alter table public.pagos add column if not exists texto_crudo       text;
alter table public.pagos add column if not exists hash_notificacion text;

comment on column public.pagos.texto_crudo is
  'Texto exacto de la notificación que leyó el celular. Solo para mostrar.';
comment on column public.pagos.hash_notificacion is
  'Huella de la notificación. Impide que el mismo Yape entre dos veces.';


-- ============================================================
--  5. NO MÁS TARJETAS DOBLES
--     Hoy no hay repetidos (se comprobó: 0 grupos), así que los
--     índices se crean sin pelea. De aquí en adelante, si Automate
--     reintenta o Yape reemite la notificación, la base rechaza la
--     segunda en vez de aceptarla.
-- ============================================================
create unique index if not exists pagos_hash_notificacion_uniq
  on public.pagos (hash_notificacion)
  where hash_notificacion is not null;

create unique index if not exists pagos_sin_hash_uniq
  on public.pagos (canal, monto, coalesce(nombre_remitente,''), date_trunc('minute', ocurrido_en))
  where hash_notificacion is null;


-- ============================================================
--  6. LO QUE NO ES UN PAGO, NO ENTRA
--     Aquí caen los avisos de crédito, promociones y cashback.
--     No se descartan en silencio: quedan guardados para que
--     Sistemas vea qué se está rechazando y por qué.
-- ============================================================
create table if not exists public.notificaciones_descartadas (
  id           uuid primary key default gen_random_uuid(),
  texto_crudo  text not null,
  motivo       text not null,
  recibido_en  timestamptz not null default now()
);

alter table public.notificaciones_descartadas enable row level security;

drop policy if exists "descartadas_leer_fix" on public.notificaciones_descartadas;
create policy "descartadas_leer_fix" on public.notificaciones_descartadas
  for select to authenticated using (public.mi_rol() = 'FIX');

revoke all on public.notificaciones_descartadas from anon;


-- ============================================================
--  7. LA PUERTA DE ENTRADA DEL LECTOR (Automate)
--     El celular deja de escribir en la tabla pagos y llama a esto.
--     Así el filtro vive en el servidor y no depende de que el
--     flujo del celular esté bien configurado.
-- ============================================================
create extension if not exists pgcrypto;

create or replace function public.registrar_pago_noti(
  p_canal         text,
  p_monto         numeric,
  p_nombre        text        default null,
  p_cod_seguridad text        default null,
  p_cod_operacion text        default null,
  p_ocurrido_en   timestamptz default null,
  p_texto_crudo   text        default null
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  nuevo_id uuid;
  huella   text;
  cuando   timestamptz := coalesce(p_ocurrido_en, now());
begin
  if p_monto is null or p_monto <= 0 then
    insert into public.notificaciones_descartadas(texto_crudo, motivo)
    values (coalesce(p_texto_crudo,''), 'MONTO_INVALIDO');
    raise exception 'MONTO_INVALIDO';
  end if;

  -- Un Yape recibido SIEMPRE trae remitente. Un aviso de crédito no.
  if p_canal = 'yape' and coalesce(btrim(p_nombre), '') = '' then
    insert into public.notificaciones_descartadas(texto_crudo, motivo)
    values (coalesce(p_texto_crudo,''), 'SIN_REMITENTE');
    raise exception 'SIN_REMITENTE';
  end if;

  -- Lista negra de respaldo: créditos, préstamos, promociones, y los
  -- yapes que TÚ envías (esos no son plata que entra).
  if coalesce(p_texto_crudo,'') ~*
     '(cr[ée]dito|pr[ée]stamo|cuota|tarjeta|aprobad|disponible|promoci|cashback|sorteo|seguro|yapeaste)'
  then
    insert into public.notificaciones_descartadas(texto_crudo, motivo)
    values (p_texto_crudo, 'NO_ES_PAGO');
    raise exception 'NO_ES_PAGO';
  end if;

  huella := encode(digest(
      coalesce(p_texto_crudo, p_canal || p_monto::text || coalesce(p_nombre,'') ||
               to_char(cuando, 'YYYY-MM-DD HH24:MI')), 'sha256'), 'hex');

  insert into public.pagos
    (canal, monto, nombre_remitente, cod_seguridad, cod_operacion,
     ocurrido_en, fuente, confianza, texto_crudo, hash_notificacion)
  values
    (p_canal, p_monto, nullif(btrim(p_nombre),''), nullif(btrim(p_cod_seguridad),''),
     nullif(btrim(p_cod_operacion),''), cuando, 'notificacion', 'baja',
     p_texto_crudo, huella)
  on conflict do nothing
  returning id into nuevo_id;

  -- Si ya estaba, devolvemos el que ya existe: una sola tarjeta.
  if nuevo_id is null then
    select id into nuevo_id from public.pagos where hash_notificacion = huella;
  end if;

  return nuevo_id;
end;
$$;


-- ============================================================
--  8. RESTABLECER CONTRASEÑA
--     Reemplaza la columna "Contraseña" del diseño. Las contraseñas
--     se guardan cifradas y NO se pueden leer: lo que sí se puede es
--     generar una nueva y mostrarla UNA vez.
-- ============================================================
create or replace function public.restablecer_contrasena(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  quien   text := public.mi_rol();
  destino text;
  nueva   text;
begin
  select rol into destino from public.perfiles where id = p_id;
  if destino is null then raise exception 'NO_EXISTE'; end if;

  if quien not in ('FIX','MAIN') then
    raise exception 'SIN_PERMISO';
  end if;
  if quien = 'MAIN' and destino = 'FIX' then
    raise exception 'SIN_PERMISO: el Dueño no puede tocar una cuenta de Sistemas.';
  end if;

  -- 10 caracteres legibles, sin letras que se confundan (O/0, l/1).
  nueva := translate(
    substr(encode(gen_random_bytes(12), 'base64'), 1, 10),
    '+/=Ol01I', 'xyzABCDE');

  update auth.users
     set encrypted_password = crypt(nueva, gen_salt('bf')),
         updated_at = now()
   where id = p_id;

  insert into public.actividad(perfil_id, rol, entidad, entidad_id, accion, detalle)
  values (auth.uid(), quien, 'perfiles', p_id::text, 'editar',
          'restableció la contraseña');

  return nueva;   -- se muestra UNA vez en pantalla y no se guarda en ningún lado
end;
$$;

revoke all on function public.restablecer_contrasena(uuid) from public, anon;
grant execute on function public.restablecer_contrasena(uuid) to authenticated;


-- ============================================================
--  9. COMPROBACIÓN
--     Debe decir {security_invoker=on}
-- ============================================================
select relname, reloptions
from pg_class
where relname = 'v_pagos';


-- ============================================================
--  10. CAMBIAR LA CONTRASEÑA A UNA ELEGIDA
--      Complementa a restablecer_contrasena: aquí el administrador
--      escribe la que quiere. Igual de imposible LEER la anterior:
--      auth.users guarda un hash, no la contraseña.
-- ============================================================
create or replace function public.cambiar_contrasena(p_id uuid, p_nueva text)
returns void
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  quien   text := public.mi_rol();
  destino text;
begin
  select rol into destino from public.perfiles where id = p_id;
  if destino is null then raise exception 'NO_EXISTE'; end if;

  if quien not in ('FIX','MAIN') then raise exception 'SIN_PERMISO'; end if;
  if quien = 'MAIN' and destino = 'FIX' then
    raise exception 'SIN_PERMISO: el Dueno no puede tocar una cuenta de Sistemas.';
  end if;
  if length(coalesce(p_nueva,'')) < 6 then raise exception 'CORTA'; end if;

  update auth.users
     set encrypted_password = crypt(p_nueva, gen_salt('bf')),
         updated_at = now()
   where id = p_id;

  insert into public.actividad(perfil_id, rol, entidad, entidad_id, accion, detalle)
  values (auth.uid(), quien, 'perfiles', p_id::text, 'editar', 'cambio la contrasena');
end;
$$;

revoke all on function public.cambiar_contrasena(uuid, text) from public, anon;
grant execute on function public.cambiar_contrasena(uuid, text) to authenticated;
