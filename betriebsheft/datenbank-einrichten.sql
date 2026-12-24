-- =====================================================================
-- Betriebsheft – Datenbank einrichten (eigenes, neues Supabase-Projekt)
-- In Supabase: links "SQL Editor" -> "New query" -> alles einfügen -> "Run".
-- Kann gefahrlos mehrmals ausgeführt werden.
-- =====================================================================

-- ################  Teil 1: Konten und Stunden  ################

-- ---------- Tabellen ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  email       text,
  name        text not null default '',
  role        text not null default 'mitarbeiter' check (role in ('mitarbeiter','chef')),
  approved    boolean not null default false,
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

-- ################  Teil 2: Kunden, Aufträge, Rechnungen  ################

-- ---------- Freischaltung ----------
-- Kundendaten sieht nur, wen der Chef in der App unter "Team" freigeschaltet hat.

create or replace function public.protect_approved()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.approved is distinct from old.approved and not public.is_chef() then
    raise exception 'Nur der Chef darf freischalten';
  end if;
  return new;
end $$;
drop trigger if exists profiles_protect_approved on public.profiles;
create trigger profiles_protect_approved
  before update on public.profiles
  for each row execute function public.protect_approved();

create or replace function public.is_aktiv()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and (approved or role = 'chef'));
$$;

-- ---------- Tabellen ----------
create table if not exists public.kunden (
  id          uuid primary key default gen_random_uuid(),
  nr          text not null unique,
  name        text not null check (btrim(name) <> ''),
  strasse     text not null default '',
  plz         text not null default '',
  ort         text not null default '',
  email       text not null default '',
  telefon     text not null default '',
  bemerkung   text not null default '',
  created_by  uuid references auth.users on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Ein Auftrag = eine Position beim Kunden, z. B. 2026-1000 / Pos. 1
create table if not exists public.auftraege (
  id            uuid primary key default gen_random_uuid(),
  kunde_id      uuid not null references public.kunden on delete restrict,
  pos           text not null check (btrim(pos) <> ''),
  titel         text not null default '',
  beschreibung  text not null default '',
  status        text not null default 'offen' check (status in ('offen','fertig','abgerechnet')),
  fertig_am     date,
  created_by    uuid references auth.users on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (kunde_id, pos),
  unique (id, kunde_id)
);

-- Stand beim Beenden (Stunden, Material, Stundensätze) – nur für den Chef
create table if not exists public.abschluesse (
  auftrag_id  uuid primary key references public.auftraege on delete cascade,
  data        jsonb not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.belege (
  id           uuid primary key,
  kunde_id     uuid not null references public.kunden on delete restrict,
  auftrag_id   uuid,
  lieferant    text not null default '',
  nr           text not null default '',
  datum        date not null,
  betrag       numeric(12,2),
  bemerkung    text not null default '',
  dateien      jsonb not null default '[]'::jsonb check (jsonb_typeof(dateien) = 'array'),
  created_by   uuid references auth.users on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (auftrag_id, kunde_id) references public.auftraege (id, kunde_id) on delete restrict
);
create index if not exists belege_kunde on public.belege (kunde_id);
create index if not exists belege_auftrag on public.belege (auftrag_id);

create table if not exists public.betrieb (
  id              int primary key default 1 check (id = 1),
  satz_werkstatt  numeric(8,2),
  satz_montage    numeric(8,2)
);
insert into public.betrieb (id) values (1) on conflict do nothing;

-- Zähler für Kundennummern (nur intern)
create table if not exists public.nummern (
  jahr    int primary key,
  letzte  int not null
);

-- ---------- Kundennummer: Jahr-1000, Jahr-1001, … ; jedes Jahr wieder ab 1000 ----------
create or replace function public.kunde_vorbereiten()
returns trigger language plpgsql security definer set search_path = public as $$
declare j int; n int;
begin
  if tg_op = 'INSERT' then
    j := extract(year from now() at time zone 'Europe/Berlin');
    insert into public.nummern as z (jahr, letzte) values (j, 1000)
      on conflict (jahr) do update set letzte = z.letzte + 1
      returning letzte into n;
    new.nr := j || '-' || n;
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.id := old.id; new.nr := old.nr; new.created_at := old.created_at;
    -- "on delete set null" beim Löschen eines Kontos zulassen, sonst unveränderlich
    if new.created_by is not null then new.created_by := old.created_by; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists kunden_vorbereiten on public.kunden;
create trigger kunden_vorbereiten before insert or update on public.kunden
  for each row execute function public.kunde_vorbereiten();

create or replace function public.auftrag_vorbereiten()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'offen'; new.fertig_am := null;
    new.created_by := auth.uid(); new.created_at := now();
  else
    new.id := old.id; new.kunde_id := old.kunde_id; new.created_at := old.created_at;
    if new.created_by is not null then new.created_by := old.created_by; end if;
    if (new.status is distinct from old.status or new.fertig_am is distinct from old.fertig_am)
       and not public.is_chef() then
      raise exception 'Nur der Chef darf Aufträge beenden';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists auftraege_vorbereiten on public.auftraege;
create trigger auftraege_vorbereiten before insert or update on public.auftraege
  for each row execute function public.auftrag_vorbereiten();

create or replace function public.beleg_vorbereiten()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
  else
    new.id := old.id; new.created_at := old.created_at;
    if new.created_by is not null then new.created_by := old.created_by; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists belege_vorbereiten on public.belege;
create trigger belege_vorbereiten before insert or update on public.belege
  for each row execute function public.beleg_vorbereiten();

-- An beendeten Aufträgen dürfen Mitarbeiter keine Belege mehr ändern
create or replace function public.auftrag_offen(a uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select a is null or exists (select 1 from public.auftraege where id = a and status = 'offen');
$$;

-- ---------- Zugriffsregeln ----------
alter table public.kunden      enable row level security;
alter table public.auftraege   enable row level security;
alter table public.abschluesse enable row level security;
alter table public.belege      enable row level security;
alter table public.betrieb     enable row level security;
alter table public.nummern     enable row level security;  -- keine Regel = kein direkter Zugriff

-- Kunden und Aufträge: alle Freigeschalteten sehen, anlegen, ändern; löschen nur der Chef
drop policy if exists kunden_select on public.kunden;
create policy kunden_select on public.kunden for select to authenticated using (public.is_aktiv());
drop policy if exists kunden_insert on public.kunden;
create policy kunden_insert on public.kunden for insert to authenticated with check (public.is_aktiv());
drop policy if exists kunden_update on public.kunden;
create policy kunden_update on public.kunden for update to authenticated using (public.is_aktiv()) with check (public.is_aktiv());
drop policy if exists kunden_delete on public.kunden;
create policy kunden_delete on public.kunden for delete to authenticated using (public.is_chef());

drop policy if exists auftraege_select on public.auftraege;
create policy auftraege_select on public.auftraege for select to authenticated using (public.is_aktiv());
drop policy if exists auftraege_insert on public.auftraege;
create policy auftraege_insert on public.auftraege for insert to authenticated with check (public.is_aktiv());
drop policy if exists auftraege_update on public.auftraege;
create policy auftraege_update on public.auftraege for update to authenticated using (public.is_aktiv()) with check (public.is_aktiv());
drop policy if exists auftraege_delete on public.auftraege;
create policy auftraege_delete on public.auftraege for delete to authenticated using (public.is_chef());

-- Abschluss und Stundensätze: nur Chef
drop policy if exists abschluesse_chef on public.abschluesse;
create policy abschluesse_chef on public.abschluesse for all to authenticated using (public.is_chef()) with check (public.is_chef());
drop policy if exists betrieb_chef on public.betrieb;
create policy betrieb_chef on public.betrieb for all to authenticated using (public.is_chef()) with check (public.is_chef());

-- Belege: Mitarbeiter nur die eigenen, der Chef alle
drop policy if exists belege_select on public.belege;
create policy belege_select on public.belege for select to authenticated
  using (public.is_chef() or (public.is_aktiv() and created_by = auth.uid()));
drop policy if exists belege_insert on public.belege;
create policy belege_insert on public.belege for insert to authenticated
  with check (public.is_chef() or (public.is_aktiv() and public.auftrag_offen(auftrag_id)));
drop policy if exists belege_update on public.belege;
create policy belege_update on public.belege for update to authenticated
  using (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)))
  with check (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)));
drop policy if exists belege_delete on public.belege;
create policy belege_delete on public.belege for delete to authenticated
  using (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)));

grant select, insert, update, delete on public.kunden, public.auftraege, public.abschluesse, public.belege to authenticated;
grant select, update on public.betrieb to authenticated;
revoke all on public.nummern from anon, authenticated;
revoke all on public.kunden, public.auftraege, public.abschluesse, public.belege, public.betrieb from anon;
grant execute on function public.is_aktiv(), public.auftrag_offen(uuid) to authenticated;

-- ---------- Stunden eines Kunden für die Auswertung (nur Chef) ----------
-- gesendet = true:  Zeile aus einem Tagesbericht
-- gesendet = false: gebucht, aber der Tag wurde noch nicht an den Chef gesendet
create or replace function public.kunde_stunden(kid uuid)
returns table (user_id uuid, name text, date date, gesendet boolean, r jsonb)
language plpgsql stable security definer set search_path = public as $$
declare ziffern text;
begin
  if not public.is_chef() then raise exception 'Nur für den Chef'; end if;
  select regexp_replace(k.nr, '\D', '', 'g') into ziffern from public.kunden k where k.id = kid;
  if ziffern is null then return; end if;
  return query
    select b.user_id, coalesce(nullif(p.name, ''), p.email, ''), b.date, true, z.r
      from public.reports b
      join public.profiles p on p.id = b.user_id
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(b.data->'rows') = 'array' then b.data->'rows' else '[]'::jsonb end) as z(r)
     where case when coalesce(z.r->>'aid', '') <> ''
             then exists (select 1 from public.auftraege a where a.id::text = z.r->>'aid' and a.kunde_id = kid)
             else regexp_replace(coalesce(z.r->>'kdnr', ''), '\D', '', 'g') = ziffern end
    union all
    select e.user_id, coalesce(nullif(p.name, ''), p.email, ''), e.date, false,
           jsonb_build_object('id', e.id, 'aid', e.data->>'aid', 'kdnr', e.data->>'kdnr', 'pos', e.data->>'pos', 'art', e.data->>'art')
      from public.entries e
      join public.profiles p on p.id = e.user_id
     where coalesce(e.data->>'del', 'false') <> 'true'
       and not exists (select 1 from public.reports b where b.user_id = e.user_id and b.date = e.date)
       and case when coalesce(e.data->>'aid', '') <> ''
             then exists (select 1 from public.auftraege a where a.id::text = e.data->>'aid' and a.kunde_id = kid)
             else regexp_replace(coalesce(e.data->>'kdnr', ''), '\D', '', 'g') = ziffern end;
end $$;
revoke all on function public.kunde_stunden(uuid) from public, anon;
grant execute on function public.kunde_stunden(uuid) to authenticated;

-- ---------- Dateiablage für Rechnungen (Fotos und PDF, nicht öffentlich) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('belege', 'belege', false, 15728640, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Pfad: <Benutzer-ID>/<Beleg-ID>-<Seite>.jpg|pdf
drop policy if exists belege_datei_select on storage.objects;
create policy belege_datei_select on storage.objects for select to authenticated
  using (bucket_id = 'belege' and (public.is_chef() or (public.is_aktiv() and split_part(name, '/', 1) = auth.uid()::text)));
drop policy if exists belege_datei_insert on storage.objects;
create policy belege_datei_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'belege' and public.is_aktiv() and split_part(name, '/', 1) = auth.uid()::text);
-- Löschen erst, wenn kein Beleg mehr auf die Datei zeigt
create or replace function public.datei_benutzt(pfad text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.belege where dateien @> jsonb_build_array(jsonb_build_object('pfad', pfad)));
$$;
grant execute on function public.datei_benutzt(text) to authenticated;
drop policy if exists belege_datei_delete on storage.objects;
create policy belege_datei_delete on storage.objects for delete to authenticated
  using (bucket_id = 'belege' and not public.datei_benutzt(name)
         and (public.is_chef() or (public.is_aktiv() and split_part(name, '/', 1) = auth.uid()::text)));
