# Betriebsheft – Einrichtung

Das Betriebsheft ist ein eigenständiges Programm mit eigener Datenbank. Es braucht das alte
Stundenheft nicht; die Stundenerfassung ist eingebaut.

Solange in `config.js` nichts eingetragen ist, läuft die App als **Demo** mit Beispieldaten.

## 1. Neuen Server anlegen (Supabase)
1. **supabase.com** → **New project**, Name z. B. `Betriebsheft`, Region **Central EU (Frankfurt)**.
   Nicht das alte Stundenheft-Projekt verwenden.
2. **SQL Editor** → **New query** → kompletten Inhalt von `datenbank-einrichten.sql` einfügen → **Run**.
   Es muss „Success“ erscheinen. Der Speicher für Rechnungen (Bucket `belege`) wird dabei mit angelegt.
3. **Authentication** → **Sign In / Providers** → **Email**: **Confirm email** ausschalten → **Save**.
4. **Project Settings** → **API**: **Project URL** und den **publishable** (bzw. **anon public**) Schlüssel
   in `config.js` eintragen. **Niemals** den `secret`- bzw. `service_role`-Schlüssel verwenden.

## 2. App ins Internet stellen
Der Ordner `betriebsheft` ist komplett und kann auf jeden Webspace mit https oder in ein eigenes
GitHub-Repository (Settings → Pages) gelegt werden. Danach den Link in Supabase unter
**Authentication** → **URL Configuration** → **Site URL** eintragen.

Am besten eine **eigene Adresse** (eigenes Repository) nehmen. Liegt die App als Unterordner unter dem
alten Stundenheft, kann das Handy beide Apps beim Installieren verwechseln.

## 3. Loslegen
1. **Der Chef zuerst:** Link öffnen → Konto anlegen. Wer sich als Erstes registriert, ist Chef.
2. **Optionen → Stundensätze** für Werkstatt und Montage eintragen, dann unter **Optionen → Preise und Lieferanten pflegen**
   die Materialpreise (die Liste ist vorbereitet, die Preise sind leer).
3. Mitarbeiter legen sich selbst ein Konto an. Der Chef schaltet sie unter **Chef → Team** frei
   („Darf Kunden und Aufträge sehen“) – vorher sehen sie keine Kundendaten.
4. Installieren: Android über „App installieren“, iPhone über Teilen → „Zum Home-Bildschirm“.

## So hängt alles zusammen
- **Kunde** → Kundennummer automatisch: Jahr und ab 1000 fortlaufend (2026-1000, 2026-1001 …), jedes Jahr wieder ab 1000.
- **Auftrag** = eine **Position** beim Kunden (2026-1000 / Pos. 1). Ein Kunde kann mehrere haben.
- **Rechnungen** (Foto oder PDF) liegen beim Auftrag oder nur beim Kunden. Ohne Netz werden sie auf dem
  Handy aufgehoben und später hochgeladen.
- **Material aus der Preisliste** (Platten in m², Kante in m, Bänder in Stück …) wird im Auftrag über
  „Material eintragen“ gebucht. Der Preis wird dabei festgehalten; spätere Preisänderungen gelten nur für neue Einträge.
- **Zeiten** zählen minutengenau.
- **Aufmaß & Fotos** (Kamera oder PDF) liegen beim Auftrag oder beim Kunden. Der Kunde zeigt alle zusammen,
  der Auftrag nur seine eigenen. Alle Freigeschalteten sehen sie; ändern und löschen kann nur, wer sie abgelegt hat, und der Chef.
- **Stunden** zählen beim Auftrag, sobald der Mitarbeiter den Tag an den Chef gesendet hat.
  Fehlende Tage zeigt der Abschluss an. Eigene Stunden des Chefs zählen sofort.
- **Auftrag beenden** zeigt Werkstatt- und Montagestunden, Material und Summe – zum Drucken oder Kopieren.

| | Mitarbeiter | Chef |
|---|---|---|
| Kunden und Aufträge anlegen, bearbeiten | ja (freigeschaltet) | ja |
| Rechnungen und Material | eigene (Material ohne Preise) | alle |
| Stundensätze, Kosten, Abschluss, Löschen | nein | ja |

## Gut zu wissen
- Alle Beträge sind **netto**. Der Abschluss ist die Grundlage für die Rechnung, nicht die Rechnung selbst.
- Die abgelegten Fotos ersetzen nicht automatisch das Aufbewahren der Originale – das mit dem Steuerberater klären.
- Kostenlose Supabase-Projekte haben begrenzten Speicher, pausieren bei längerer Nichtnutzung und haben
  keine automatische Sicherung. Für den echten Betrieb besser den bezahlten Tarif nehmen.
- Kunden- und Zeitdaten sind personenbezogen (DSGVO): mit Supabase einen Auftragsverarbeitungsvertrag abschließen.
