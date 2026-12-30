-- =====================================================================
-- Betriebsheft – Datenbank einrichten
-- Geht im bestehenden Stundenheft-Projekt (Konten und Stunden bleiben erhalten)
-- und genauso in einem neuen, leeren Supabase-Projekt.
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

-- Bestehendes Stundenheft: Feld nachrüsten. Kundendaten sieht erst, wen der Chef freischaltet.
alter table public.profiles add column if not exists approved boolean not null default false;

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
-- Es zählt immer die Buchung selbst (sofort, auch ohne Tagesbericht). Eine Berichtszeile zählt nur,
-- wenn es die Buchung dazu nicht mehr gibt. gesendet = steht schon in einem Tagesbericht.
create or replace function public.kunde_stunden(kid uuid)
returns table (user_id uuid, name text, date date, gesendet boolean, r jsonb)
language plpgsql stable security definer set search_path = public as $$
declare ziffern text;
begin
  if not public.is_chef() then raise exception 'Nur für den Chef'; end if;
  select regexp_replace(k.nr, '\D', '', 'g') into ziffern from public.kunden k where k.id = kid;
  if ziffern is null then return; end if;
  return query
    with zeilen as (
      select b.user_id as u, b.date as d, z.r
        from public.reports b
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(b.data->'rows') = 'array' then b.data->'rows' else '[]'::jsonb end) as z(r)
    ), alle as (
      select e.user_id as u, e.date as d, z.r is not null as g,
             jsonb_build_object('live', true, 'id', e.id,
               'aid', coalesce(nullif(e.data->>'aid', ''), z.r->>'aid'), -- Zuordnung durch den Chef steht im Bericht
               'kdnr', e.data->>'kdnr', 'pos', e.data->>'pos', 'art', e.data->>'art',
               'start', e.data->'start', 'end', e.data->'end', 'hours', e.data->'hours', 'tasks', e.data->'tasks', 'note', e.data->'note',
               'pausen', t.data->'pauses',
               'eins', jsonb_build_object('bf', p.settings->'bf', 'bfMin', p.settings->'bfMin', 'mi', p.settings->'mi', 'miMin', p.settings->'miMin')) as r
        from public.entries e
        join public.profiles p on p.id = e.user_id
        left join public.days t on t.user_id = e.user_id and t.date = e.date
        left join lateral (select x.r from zeilen x where x.u = e.user_id and x.d = e.date and x.r->>'id' = e.id limit 1) z on true
       where coalesce(e.data->>'del', 'false') <> 'true'
      union all
      select x.u, x.d, true, x.r from zeilen x
       where not exists (select 1 from public.entries e where e.user_id = x.u
                            and (e.id = x.r->>'id' or (x.r->>'id' is null and e.date = x.d)))
    )
    select a.u, coalesce(nullif(p.name, ''), p.email, ''), a.d, a.g, a.r
      from alle a
      join public.profiles p on p.id = a.u
     where case when coalesce(a.r->>'aid', '') <> ''
             then exists (select 1 from public.auftraege f where f.id::text = a.r->>'aid' and f.kunde_id = kid)
             else regexp_replace(coalesce(a.r->>'kdnr', ''), '\D', '', 'g') = ziffern end;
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

-- ################  Teil 3: Preisliste, Material, Lieferanten  ################

create table if not exists public.lieferanten (
  id    uuid primary key default gen_random_uuid(),
  name  text not null unique check (btrim(name) <> ''),
  sort  int not null default 0
);
create table if not exists public.artikel (
  id       uuid primary key default gen_random_uuid(),
  name     text not null check (btrim(name) <> ''),
  gruppe   text not null default 'Sonstiges',
  einheit  text not null default 'Stück',
  sort     int not null default 0
);
-- Preise in eigenen Tabellen, damit nur der Chef sie sieht
create table if not exists public.artikel_preise (
  artikel_id  uuid primary key references public.artikel on delete cascade,
  preis       numeric(10,2) check (preis >= 0)
);
create table if not exists public.material (
  id          uuid primary key,
  kunde_id    uuid not null,
  auftrag_id  uuid not null,
  artikel_id  uuid references public.artikel on delete set null,
  name        text not null check (btrim(name) <> ''),
  einheit     text not null,
  menge       numeric(12,3) not null check (menge > 0),
  datum       date not null,
  created_by  uuid references auth.users on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (auftrag_id, kunde_id) references public.auftraege (id, kunde_id) on delete restrict
);
create index if not exists material_kunde on public.material (kunde_id);
create table if not exists public.material_preise (
  material_id  uuid primary key references public.material on delete cascade,
  kunde_id     uuid not null references public.kunden on delete cascade,
  preis        numeric(10,2) check (preis >= 0)
);
create index if not exists material_preise_kunde on public.material_preise (kunde_id);

-- Material buchen: alles oder nichts; der Preis wird aus der Preisliste festgehalten,
-- eigene Preise darf nur der Chef mitgeben. Doppeltes Senden bucht nicht doppelt.
create or replace function public.material_buchen(auftrag uuid, tag date, zeilen jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare a public.auftraege; z jsonb; mid uuid; ar public.artikel; p numeric;
begin
  if not public.is_aktiv() then raise exception 'Konto nicht freigeschaltet' using errcode = '42501'; end if;
  select * into a from public.auftraege where id = auftrag;
  if a.id is null then raise exception 'Nur vorhandene Aufträge können bebucht werden'; end if;
  if a.status <> 'offen' and not public.is_chef() then raise exception 'Nur offene Aufträge können bebucht werden'; end if;
  for z in select * from jsonb_array_elements(zeilen) loop
    ar := null; p := null; mid := null;
    select * into ar from public.artikel where id = nullif(z->>'artikel_id', '')::uuid;
    insert into public.material (id, kunde_id, auftrag_id, artikel_id, name, einheit, menge, datum, created_by)
      values ((z->>'id')::uuid, a.kunde_id, a.id, ar.id, coalesce(ar.name, z->>'name'), coalesce(ar.einheit, z->>'einheit'), (z->>'menge')::numeric, tag, auth.uid())
      on conflict (id) do nothing returning id into mid;
    if mid is null then continue; end if;
    if public.is_chef() and z ? 'preis' then p := (z->>'preis')::numeric;
    elsif ar.id is not null then select preis into p from public.artikel_preise where artikel_id = ar.id;
    end if;
    insert into public.material_preise (material_id, kunde_id, preis) values (mid, a.kunde_id, p);
  end loop;
end $$;
revoke all on function public.material_buchen(uuid, date, jsonb) from public, anon;
grant execute on function public.material_buchen(uuid, date, jsonb) to authenticated;

alter table public.lieferanten     enable row level security;
alter table public.artikel         enable row level security;
alter table public.artikel_preise  enable row level security;
alter table public.material        enable row level security;
alter table public.material_preise enable row level security;

drop policy if exists lieferanten_select on public.lieferanten;
create policy lieferanten_select on public.lieferanten for select to authenticated using (public.is_aktiv());
drop policy if exists lieferanten_chef on public.lieferanten;
create policy lieferanten_chef on public.lieferanten for all to authenticated using (public.is_chef()) with check (public.is_chef());
drop policy if exists artikel_select on public.artikel;
create policy artikel_select on public.artikel for select to authenticated using (public.is_aktiv());
drop policy if exists artikel_chef on public.artikel;
create policy artikel_chef on public.artikel for all to authenticated using (public.is_chef()) with check (public.is_chef());
drop policy if exists artikel_preise_chef on public.artikel_preise;
create policy artikel_preise_chef on public.artikel_preise for all to authenticated using (public.is_chef()) with check (public.is_chef());
drop policy if exists material_preise_chef on public.material_preise;
create policy material_preise_chef on public.material_preise for all to authenticated using (public.is_chef()) with check (public.is_chef());

-- Material: Mitarbeiter nur das eigene und nur bei offenen Aufträgen; angelegt wird nur über material_buchen
drop policy if exists material_select on public.material;
create policy material_select on public.material for select to authenticated
  using (public.is_chef() or (public.is_aktiv() and created_by = auth.uid()));
drop policy if exists material_update on public.material;
create policy material_update on public.material for update to authenticated
  using (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)))
  with check (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)));
drop policy if exists material_delete on public.material;
create policy material_delete on public.material for delete to authenticated
  using (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)));

revoke all on public.lieferanten, public.artikel, public.artikel_preise, public.material, public.material_preise from anon, authenticated;
grant select, insert, update, delete on public.lieferanten, public.artikel, public.artikel_preise, public.material_preise to authenticated;
grant select, delete on public.material to authenticated;
grant update (menge) on public.material to authenticated;

-- Startwerte nur, solange die Listen leer sind. Preise trägt der Chef in der App ein.
insert into public.lieferanten (name, sort)
select v.name, v.sort from (values
  ('Stadelbauer', 1),
  ('ZTG', 2),
  ('Häfele', 3),
  ('OPO', 4),
  ('ASAL', 5),
  ('Speedmaster', 6),
  ('Maier + Kaufmann', 7),
  ('Carl Götz', 8),
  ('Habisreutinger', 9),
  ('Würth', 10)
) as v(name, sort) where not exists (select 1 from public.lieferanten);
insert into public.artikel (name, gruppe, einheit, sort)
select v.name, v.gruppe, v.einheit, v.sort from (values
  ('Spanplatte weiß 19 mm', 'Platten', 'm²', 1),
  ('Spanplatte weiß 16 mm', 'Platten', 'm²', 2),
  ('Spanplatte weiß 25 mm', 'Platten', 'm²', 3),
  ('Spanplatte Dekor 19 mm', 'Platten', 'm²', 4),
  ('Rückwand weiß 8 mm', 'Platten', 'm²', 5),
  ('MDF roh 19 mm', 'Platten', 'm²', 6),
  ('Multiplex Birke 18 mm', 'Platten', 'm²', 7),
  ('Kante weiß ABS 1 mm', 'Kanten', 'm', 8),
  ('Kante weiß ABS 2 mm', 'Kanten', 'm', 9),
  ('Kante Dekor ABS 1 mm', 'Kanten', 'm', 10),
  ('Topfband mit Dämpfung', 'Beschläge', 'Stück', 11),
  ('Schubkastenauszug mit Dämpfung', 'Beschläge', 'Paar', 12),
  ('Möbelgriff', 'Beschläge', 'Stück', 13),
  ('Bodenträger', 'Beschläge', 'Stück', 14),
  ('Sockelfuß verstellbar', 'Beschläge', 'Stück', 15),
  ('Kleiderstange', 'Beschläge', 'm', 16),
  ('Lack / Öl', 'Oberfläche', 'Liter', 17),
  ('Kleinmaterial (Schrauben, Dübel, Leim)', 'Sonstiges', 'Stück', 18)
) as v(name, gruppe, einheit, sort) where not exists (select 1 from public.artikel);

-- ################  Teil 4: Aufmaß, Fotos und Pläne  ################

create table if not exists public.unterlagen (
  id          uuid primary key,
  kunde_id    uuid not null references public.kunden on delete restrict,
  auftrag_id  uuid not null,
  art         text not null default 'foto' check (art in ('aufmass','foto','plan')),
  bemerkung   text not null default '',
  dateien     jsonb not null check (jsonb_typeof(dateien) = 'array' and jsonb_array_length(dateien) > 0),
  created_by  uuid references auth.users on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (auftrag_id, kunde_id) references public.auftraege (id, kunde_id) on delete restrict
);
create index if not exists unterlagen_kunde on public.unterlagen (kunde_id);

create or replace function public.unterlage_vorbereiten()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now();
    -- Nur eigene Dateien verknüpfen, sonst könnte man sich fremde Rechnungen freischalten
    if exists (select 1 from jsonb_array_elements(new.dateien) d
                where split_part(coalesce(d->>'pfad', ''), '/', 1) is distinct from auth.uid()::text
                   or public.beleg_datei(d->>'pfad')) then
      raise exception 'Nur eigene Dateien können abgelegt werden' using errcode = '42501';
    end if;
  else
    new.id := old.id; new.kunde_id := old.kunde_id; new.dateien := old.dateien; new.created_at := old.created_at;
    if new.created_by is not null then new.created_by := old.created_by; end if;
  end if;
  return new;
end $$;
create or replace function public.beleg_datei(pfad text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.belege where dateien @> jsonb_build_array(jsonb_build_object('pfad', pfad)));
$$;
create or replace function public.unterlage_datei(pfad text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.unterlagen where dateien @> jsonb_build_array(jsonb_build_object('pfad', pfad)));
$$;
create or replace function public.datei_benutzt(pfad text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.beleg_datei(pfad) or public.unterlage_datei(pfad);
$$;
revoke all on function public.beleg_datei(text) from public, anon;
grant execute on function public.unterlage_datei(text), public.datei_benutzt(text) to authenticated;
drop trigger if exists unterlagen_vorbereiten on public.unterlagen;
create trigger unterlagen_vorbereiten before insert or update on public.unterlagen
  for each row execute function public.unterlage_vorbereiten();

-- Sehen: alle Freigeschalteten (Aufmaße braucht auch die Werkstatt). Ändern/löschen: wer es abgelegt hat, und der Chef.
alter table public.unterlagen enable row level security;
drop policy if exists unterlagen_select on public.unterlagen;
create policy unterlagen_select on public.unterlagen for select to authenticated using (public.is_aktiv());
drop policy if exists unterlagen_insert on public.unterlagen;
create policy unterlagen_insert on public.unterlagen for insert to authenticated
  with check (public.is_chef() or (public.is_aktiv() and public.auftrag_offen(auftrag_id)));
drop policy if exists unterlagen_update on public.unterlagen;
create policy unterlagen_update on public.unterlagen for update to authenticated
  using (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)))
  with check (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)));
drop policy if exists unterlagen_delete on public.unterlagen;
create policy unterlagen_delete on public.unterlagen for delete to authenticated
  using (public.is_chef() or (public.is_aktiv() and created_by = auth.uid() and public.auftrag_offen(auftrag_id)));
revoke all on public.unterlagen from anon;
grant select, insert, update, delete on public.unterlagen to authenticated;

drop policy if exists belege_datei_select on storage.objects;
create policy belege_datei_select on storage.objects for select to authenticated
  using (bucket_id = 'belege' and (public.is_chef()
         or (public.is_aktiv() and (split_part(name, '/', 1) = auth.uid()::text or public.unterlage_datei(name)))));

-- ################  Teil 5: Live-Aktualisierung  ################
-- Merkt sich nur, welcher Bereich sich zuletzt geändert hat (keine Inhalte). Die App lädt dann mit den eigenen Rechten neu.

create table if not exists public.aenderungen (
  bereich  text primary key,
  zeit     timestamptz not null default now()
);
alter table public.aenderungen enable row level security;
drop policy if exists aenderungen_select on public.aenderungen;
create policy aenderungen_select on public.aenderungen for select to authenticated using (true);
revoke all on public.aenderungen from anon, authenticated;
grant select on public.aenderungen to authenticated;

create or replace function public.aenderung_melden()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.aenderungen as a (bereich, zeit) values (tg_table_name, clock_timestamp())
    on conflict (bereich) do update set zeit = excluded.zeit;
  return null;
end $$;
revoke all on function public.aenderung_melden() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['kunden','auftraege','abschluesse','belege','unterlagen','material','material_preise','artikel','artikel_preise','lieferanten','betrieb','entries','days','reports','profiles'] loop
    execute format('drop trigger if exists zz_melden on public.%I', t);
    execute format('create trigger zz_melden after insert or update or delete on public.%I for each statement execute function public.aenderung_melden()', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'aenderungen') then
    alter publication supabase_realtime add table public.aenderungen;
  end if;
end $$;
