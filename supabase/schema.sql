-- WhiteBoard: tablas, permisos y tiempo real para Supabase.
-- Ejecutalo una sola vez en tu proyecto: Supabase → SQL Editor → New query → pegar → Run.
-- Se puede volver a ejecutar sin problema (no borra datos).

-- ---------------------------------------------------------------- tablas
create table if not exists public.boards (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  owner_email text,
  title       text not null default 'Sin título',
  data        jsonb not null default '{"items": []}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists boards_owner_idx on public.boards (owner_id);

-- Papelera: un tablero eliminado guarda la fecha y se puede restaurar durante
-- 30 días (ver trash_expired); después se borra del todo (ver purge_trash).
alter table public.boards add column if not exists deleted_at timestamptz;
create index if not exists boards_deleted_idx on public.boards (deleted_at) where deleted_at is not null;

-- Personas invitadas a un tablero, por email: pueden registrarse después de la invitación.
create table if not exists public.board_members (
  board_id  uuid not null references public.boards (id) on delete cascade,
  email     text not null check (email = lower(email)),
  role      text not null default 'editor' check (role in ('editor')),
  added_at  timestamptz not null default now(),
  primary key (board_id, email)
);
create index if not exists board_members_email_idx on public.board_members (email);

grant select, insert, update, delete on public.boards, public.board_members to authenticated;

-- ---------------------------------------------------------------- funciones auxiliares
-- Email de la sesión actual, en minúsculas.
create or replace function public.current_email() returns text
language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

-- «security definer»: leen las tablas sin pasar por las políticas, así las
-- políticas de una tabla pueden consultar la otra sin recursión.
create or replace function public.is_board_owner(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.boards where id = b and owner_id = auth.uid())
$$;

create or replace function public.is_board_member(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.board_members where board_id = b and email = public.current_email())
$$;

-- ¿Pasaron los 30 días de la papelera? Entonces el tablero ya no se puede restaurar.
create or replace function public.trash_expired(deleted timestamptz) returns boolean
language sql stable as $$
  select deleted is not null and deleted <= now() - interval '30 days'
$$;

-- Dueño, fechas y protecciones: nadie puede cambiar el dueño de un tablero, y
-- solo el dueño lo manda a la papelera o lo restaura (con la hora del servidor).
create or replace function public.boards_before_write() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := coalesce(auth.uid(), new.owner_id);
    new.owner_email := coalesce(nullif(public.current_email(), ''), new.owner_email);
    new.created_at := now();
    new.deleted_at := null;
    new.updated_at := now();
    return new;
  end if;
  new.owner_id := old.owner_id;
  new.owner_email := old.owner_email;
  new.created_at := old.created_at;
  if auth.uid() is null then
    null; -- administración (SQL Editor, service role): se respeta lo que venga
  elsif auth.uid() <> old.owner_id then
    new.deleted_at := old.deleted_at;
  elsif new.deleted_at is not null and old.deleted_at is null then
    new.deleted_at := now();
  elsif new.deleted_at is not null then
    new.deleted_at := old.deleted_at;
  end if;
  -- Mandarlo a la papelera o restaurarlo no cuenta como una edición.
  if new.title is distinct from old.title or new.data is distinct from old.data then
    new.updated_at := now();
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end
$$;

-- Borra del todo los tableros que pasaron 30 días en la papelera (de todas las
-- cuentas). La app la llama al abrir la lista de tableros; si tenés pg_cron, también
-- podés programarla:  select cron.schedule('vaciar-papelera', '0 4 * * *', 'select public.purge_trash()');
create or replace function public.purge_trash() returns integer
language sql volatile security definer set search_path = public as $$
  with gone as (delete from public.boards where public.trash_expired(deleted_at) returning 1)
  select count(*)::integer from gone
$$;
revoke all on function public.purge_trash() from public;
grant execute on function public.purge_trash() to authenticated;

drop trigger if exists boards_before_write on public.boards;
create trigger boards_before_write before insert or update on public.boards
for each row execute function public.boards_before_write();

-- ---------------------------------------------------------------- permisos (RLS)
-- Un tablero en la papelera solo lo ve su dueño (para restaurarlo o borrarlo), y
-- nadie lo ve una vez vencido el plazo, aunque todavía no se haya borrado.
alter table public.boards enable row level security;
alter table public.board_members enable row level security;

drop policy if exists "boards: leer" on public.boards;
create policy "boards: leer" on public.boards for select to authenticated
  using (not public.trash_expired(deleted_at)
         and (owner_id = auth.uid() or (deleted_at is null and public.is_board_member(id))));

drop policy if exists "boards: crear" on public.boards;
create policy "boards: crear" on public.boards for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "boards: editar" on public.boards;
create policy "boards: editar" on public.boards for update to authenticated
  using (not public.trash_expired(deleted_at)
         and (owner_id = auth.uid() or (deleted_at is null and public.is_board_member(id))))
  with check (owner_id = auth.uid() or (deleted_at is null and public.is_board_member(id)));

drop policy if exists "boards: borrar" on public.boards;
create policy "boards: borrar" on public.boards for delete to authenticated
  using (owner_id = auth.uid());

drop policy if exists "miembros: leer" on public.board_members;
create policy "miembros: leer" on public.board_members for select to authenticated
  using (public.is_board_owner(board_id) or public.is_board_member(board_id));

drop policy if exists "miembros: invitar" on public.board_members;
create policy "miembros: invitar" on public.board_members for insert to authenticated
  with check (public.is_board_owner(board_id) and email <> public.current_email());

drop policy if exists "miembros: quitar" on public.board_members;
create policy "miembros: quitar" on public.board_members for delete to authenticated
  using (public.is_board_owner(board_id) or email = public.current_email());

-- ---------------------------------------------------------------- tiempo real
-- Canales privados «board:<id>»: solo entran el dueño y las personas invitadas,
-- y nadie mientras el tablero está en la papelera.
create or replace function public.can_join_board_topic(topic text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  b uuid;
begin
  if topic is null or topic not like 'board:%' then
    return false;
  end if;
  begin
    b := substr(topic, 7)::uuid;
  exception when others then
    return false;
  end;
  if exists (select 1 from public.boards where id = b and deleted_at is not null) then
    return false;
  end if;
  return public.is_board_owner(b) or public.is_board_member(b);
end
$$;

drop policy if exists "whiteboard: recibir" on realtime.messages;
create policy "whiteboard: recibir" on realtime.messages for select to authenticated
  using (public.can_join_board_topic(realtime.topic()));

drop policy if exists "whiteboard: enviar" on realtime.messages;
create policy "whiteboard: enviar" on realtime.messages for insert to authenticated
  with check (public.can_join_board_topic(realtime.topic()));
