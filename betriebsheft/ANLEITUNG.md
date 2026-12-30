# Betriebsheft – Einrichtung

Das Betriebsheft ist ein eigenständiges Programm, die Stundenerfassung ist eingebaut.
Für den Anfang nutzt es **denselben Server (Supabase) wie das Stundenheft**. Konten, Passwörter und
Stunden sind dadurch schon da. Später kann es auf einen eigenen Server umziehen.

Mit `?demo` hinter der Adresse startet eine Demo mit Beispieldaten.

## 1. Datenbank erweitern (einmalig)
1. In **supabase.com** das vorhandene Stundenheft-Projekt öffnen.
2. **SQL Editor** → **New query** → kompletten Inhalt von `datenbank-einrichten.sql` einfügen → **Run**.
   Es muss „Success“ erscheinen. Vorhandene Konten und Stunden bleiben erhalten.

## 2. App öffnen
Sobald der Ordner im Branch **main** liegt, läuft die App unter der Stundenheft-Adresse mit `/betriebsheft/` dahinter.

- Ab dann nur noch **eine** der beiden Apps zum Stundenbuchen verwenden: Das alte Stundenheft rechnet
  in Viertelstunden, das Betriebsheft minutengenau, und beide greifen auf dieselben Stunden zu.
- Lässt sich das Betriebsheft auf Android nicht installieren, weil sich das alte Stundenheft öffnet:
  im Stundenheft unter Optionen prüfen, dass „Alles gespeichert“ steht, dann die alte App deinstallieren.

## 3. Loslegen
1. Mit dem **Stundenheft-Konto** anmelden. Wer dort Chef ist, ist es auch hier.
   (Auf einem neuen, leeren Server: Wer sich als Erstes registriert, ist Chef.)
2. **Optionen → Stundensätze** für Werkstatt und Montage eintragen, dann unter **Optionen → Preise und Lieferanten pflegen**
   die Materialpreise (die Liste ist vorbereitet, die Preise sind leer).
3. Mitarbeiter nehmen ihr Stundenheft-Konto oder legen sich eins an. Der Chef schaltet sie unter **Chef → Team** frei
   („Darf Kunden und Aufträge sehen“) – vorher sehen sie keine Kundendaten.
   Neue Anmeldungen stehen beim Chef auch auf der Startseite und lassen sich dort direkt freigeben.
4. Installieren: Android über „App installieren“, iPhone über Teilen → „Zum Home-Bildschirm“.

## So hängt alles zusammen
- **Kunde** → Kundennummer automatisch: Jahr und ab 1000 fortlaufend (2026-1000, 2026-1001 …), jedes Jahr wieder ab 1000.
- **Auftrag** = eine **Position** beim Kunden (2026-1000 / Pos. 1). Ein Kunde kann mehrere haben.
- **Rechnungen** (Foto oder PDF) liegen beim Auftrag oder nur beim Kunden. Ohne Netz werden sie auf dem
  Handy aufgehoben und später hochgeladen.
- **Material aus der Preisliste** (Platten in m², Kante in m, Bänder in Stück …) wird im Auftrag über
  „Material eintragen“ gebucht. Der Preis wird dabei festgehalten; spätere Preisänderungen gelten nur für neue Einträge.
- **Zeiten** zählen minutengenau.
- **Aufmaß & Fotos** (Kamera oder PDF) liegen immer bei einer Position (Auftrag), so hat jede ihre eigenen.
  Alle Freigeschalteten sehen sie; ändern und löschen kann nur, wer sie abgelegt hat, und der Chef.
- **Stunden** zählen sofort beim Auftrag; wer wann wie lange gearbeitet hat, sehen dort nur Chefs.
  Den **Tagesbericht** schickt jeder am Ende des Tages unter **Stunden → Tag** an den Chef.
  Fehlende Tage zeigt der Abschluss an. Eigene Stunden des Chefs zählen sofort.
- **Alles live:** Was einer ändert, erscheint bei den anderen nach wenigen Sekunden von selbst, solange die App offen ist und Netz hat.
- **Kosten ansehen und beenden** zeigt Werkstatt- und Montagestunden, Material und Summe – zum Drucken oder Kopieren.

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

- Welche **App-Version** läuft, steht unter **Optionen** ganz unten. Gibt es eine neuere, erscheint dort „Jetzt aktualisieren“.

## Später auf einen eigenen Server umziehen
- **Einfachster Weg:** dasselbe Supabase-Projekt auf den bezahlten Tarif umstellen. Dann muss nichts umziehen.
- **Anderes Supabase-Projekt oder eigener Server mit Supabase:** Datenbank (mit Konten) und die Dateien aus
  dem Speicher `belege` kopieren, dann in `config.js` Adresse und Schlüssel ändern. Während des Umzugs darf
  niemand buchen; vorher auf allen Handys prüfen, dass unter Optionen „Alles gespeichert“ steht und nichts
  mehr auf das Hochladen wartet. Danach müssen sich alle einmal neu anmelden.
- Ein einfacher Webspace reicht für die Datenbank nicht aus.
