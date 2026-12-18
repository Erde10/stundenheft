# Stundenheft – Einrichtung

Einmalig, ca. 15 Minuten. Danach braucht niemand Claude: Jeder öffnet den Link,
installiert die App auf dem Handy und legt sich ein Konto an.

## 1. Datenbank bei Supabase anlegen (kostenlos)
1. Auf **supabase.com** gehen → **Start your project** → Konto anlegen (geht auch mit GitHub).
2. **New project**:
   - Name: `Stundenheft`
   - Database Password: auf **Generate** klicken und sicher aufheben (braucht man im Alltag nicht)
   - Region: **Central EU (Frankfurt)**
   - → **Create new project**, 1–2 Minuten warten.
3. Links auf **SQL Editor** → **New query** → den kompletten Inhalt der Datei
   `supabase-einrichten.sql` hineinkopieren → **Run**. Es muss „Success“ erscheinen.
4. Links auf **Authentication** → **Sign In / Providers** (bzw. **Providers**) → **Email**:
   **Confirm email** ausschalten → **Save**.
   (Sonst muss jeder erst einen Link per Mail bestätigen – und Supabase verschickt ohne
   eigenen Mailserver nur sehr wenige Mails.)
5. **Project Settings** → **API** (bzw. **Data API** und **API Keys**):
   - **Project URL** kopieren (sieht aus wie `https://abcdefgh.supabase.co`)
   - den **anon public** bzw. **publishable** Schlüssel kopieren
   Diese beiden kommen in `config.js`. Beide sind dafür gedacht, in der App zu stehen –
   geschützt sind die Daten durch die Zugriffsregeln aus Schritt 3.
   **Niemals** den `service_role`- bzw. `secret`-Schlüssel verwenden.

## 2. App ins Internet stellen (GitHub Pages, kostenlos)
1. Die Dateien liegen im GitHub-Repository.
2. Im Repository: **Settings** → **Pages** → bei **Source**: „Deploy from a branch“,
   Branch **main**, Ordner **/ (root)** → **Save**.
3. Nach ca. 1 Minute steht oben der Link, z. B. `https://DEINNAME.github.io/stundenheft/`.
4. Zurück in Supabase: **Authentication** → **URL Configuration** → **Site URL** auf diesen
   Link setzen → **Save**.

## 3. Loslegen
1. **Der Chef zuerst:** Link öffnen → **Neu hier? Konto anlegen**. Wer sich als Erstes
   registriert, wird automatisch Chef.
2. Danach alle Mitarbeiter: Link öffnen → App installieren → Konto anlegen.
   - **Android (Chrome):** Knopf „App installieren“ oder Menü ⋮ → „App installieren“.
   - **iPhone (Safari):** Teilen-Symbol → „Zum Home-Bildschirm“.
3. Der Chef sieht unten den Reiter **Chef**: Wochenübersicht aller Mitarbeiter,
   Änderungsmeldungen, Excel-Export (CSV) und unter **Team** die Rollen.
   Dort kann er auch weitere Chefs festlegen und vergessene Passwörter neu setzen.

## Gut zu wissen
- Ohne Netz (Werkstatt, Baustelle) arbeitet die App weiter und sendet später.
- Einträge sind nur 7 Tage rückwirkend änderbar – das prüft auch der Server.
- Ein kostenloses Supabase-Projekt wird pausiert, wenn es eine Woche lang **gar nicht**
  benutzt wurde (z. B. Betriebsurlaub). Dann im Supabase-Dashboard auf „Restore“ klicken.
- Zeiterfassung sind personenbezogene Daten: vorher mit Chef/Betriebsrat abstimmen.
