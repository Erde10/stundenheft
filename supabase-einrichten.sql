-- =====================================================================
-- Stundenheft – Datenbank einrichten
-- In Supabase: links "SQL Editor" -> "New query" -> alles einfügen -> "Run".
-- Kann gefahrlos mehrmals ausgeführt werden.
-- =====================================================================

-- ---------- Tabellen ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  email       text,
  name        text not null default '',
  role        text not null default 'mitarbeiter' check (role in ('mitarbeiter','chef')),
  settings    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.entries (
  id          text primary key,
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  date        date not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create index if not exists entries_user_date on public.entries (user_id, date);

create table if not exists public.days (
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  date        date not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, date)
);

create table if not exists public.reports (
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  date        date not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, date)
);
create index if not exists reports_date on public.reports (date);

-- ---------- Hilfsfunktionen ----------
create or replace function public.is_chef()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'chef');
$$;

-- "Heute" in deutscher Zeit; ändern geht nur bis 7 Tage rückwirkend
create or replace function public.edit_from()
returns date language sql stable as $$
  select ((now() at time zone 'Europe/Berlin')::date - 7);
$$;

-- Neues Konto -> Profil anlegen. Wer sich als ERSTES registriert, wird Chef.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', ''),
    case when exists (select 1 from public.profiles where role = 'chef') then 'mitarbeiter' else 'chef' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Rolle darf nur ein Chef ändern, und der letzte Chef kann nicht entfernt werden
create or replace function public.protect_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role then
    if not public.is_chef() then
      raise exception 'Nur der Chef darf Rollen ändern';
    end if;
    if old.role = 'chef' and new.role <> 'chef'
       and (select count(*) from public.profiles where role = 'chef') <= 1 then
      raise exception 'Es muss mindestens einen Chef geben';
    end if;
  end if;
  new.id := old.id;
  new.email := old.email;
  return new;
end $$;

drop trigger if exists profiles_protect_role on public.profiles;
create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.protect_role();

-- updated_at automatisch setzen
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists entries_touch on public.entries;
create trigger entries_touch before update on public.entries for each row execute function public.touch_updated_at();
drop trigger if exists days_touch on public.days;
create trigger days_touch before update on public.days for each row execute function public.touch_updated_at();
drop trigger if exists reports_touch on public.reports;
create trigger reports_touch before update on public.reports for each row execute function public.touch_updated_at();

-- ---------- Zugriffsregeln (Row Level Security) ----------
alter table public.profiles enable row level security;
alter table public.entries  enable row level security;
alter table public.days     enable row level security;
alter table public.reports  enable row level security;

-- Profile: jeder sieht/ändert sein eigenes, der Chef alle
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_chef());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_chef())
  with check (id = auth.uid() or public.is_chef());

-- Einträge und Tage: nur die eigenen, ändern nur bis 7 Tage zurück
drop policy if exists entries_select on public.entries;
create policy entries_select on public.entries for select to authenticated
  using (user_id = auth.uid());
drop policy if exists entries_insert on public.entries;
create policy entries_insert on public.entries for insert to authenticated
  with check (user_id = auth.uid() and date >= public.edit_from());
drop policy if exists entries_update on public.entries;
create policy entries_update on public.entries for update to authenticated
  using (user_id = auth.uid() and date >= public.edit_from())
  with check (user_id = auth.uid() and date >= public.edit_from());
drop policy if exists entries_delete on public.entries;
create policy entries_delete on public.entries for delete to authenticated
  using (user_id = auth.uid() and date >= public.edit_from());

drop policy if exists days_select on public.days;
create policy days_select on public.days for select to authenticated
  using (user_id = auth.uid());
drop policy if exists days_insert on public.days;
create policy days_insert on public.days for insert to authenticated
  with check (user_id = auth.uid() and date >= public.edit_from());
drop policy if exists days_update on public.days;
create policy days_update on public.days for update to authenticated
  using (user_id = auth.uid() and date >= public.edit_from())
  with check (user_id = auth.uid() and date >= public.edit_from());

-- Berichte: Mitarbeiter senden ihre eigenen (bis 7 Tage zurück), der Chef sieht alle und hakt ab
drop policy if exists reports_select on public.reports;
create policy reports_select on public.reports for select to authenticated
  using (user_id = auth.uid() or public.is_chef());
drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports for insert to authenticated
  with check (user_id = auth.uid() and date >= public.edit_from());
drop policy if exists reports_update on public.reports;
create policy reports_update on public.reports for update to authenticated
  using ((user_id = auth.uid() and date >= public.edit_from()) or public.is_chef())
  with check ((user_id = auth.uid() and date >= public.edit_from()) or public.is_chef());

grant select, insert, update, delete on public.entries, public.days, public.reports to authenticated;
grant select, update on public.profiles to authenticated;
grant execute on function public.is_chef(), public.edit_from() to authenticated;

-- Live-Aktualisierung der Chef-Ansicht
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'reports') then
    alter publication supabase_realtime add table public.reports;
  end if;
end $$;

-- Chef kann einem Mitarbeiter ein neues Passwort setzen (falls vergessen)
create extension if not exists pgcrypto with schema extensions;
create or replace function public.chef_set_password(target uuid, new_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_chef() then raise exception 'Nur der Chef darf Passwörter setzen'; end if;
  if length(coalesce(new_password,'')) < 6 then raise exception 'Passwort muss mindestens 6 Zeichen haben'; end if;
  update auth.users set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf')) where id = target;
end $$;
revoke all on function public.chef_set_password(uuid, text) from public, anon;
grant execute on function public.chef_set_password(uuid, text) to authenticated;
