//! Zweisprachigkeit (Deutsch/Englisch).
//! Texte stehen paarweise direkt im Code: `tr("deutsch", "english")`, mit Werten `trf!("{n} Geräte", "{n} devices")`.
//! Die Weboberfläche ist auf Deutsch geschrieben und wird über `static/en.txt` übersetzt.
//!
//! Einstellung `language`: `auto` (Sprache des Browsers), `de` oder `en`. Bei `auto` merkt sich `language_auto`
//! die Sprache des zuletzt benutzten Browsers, damit das Ereignisprotokoll auch nach einem Neustart passt.

use crate::db;
use rusqlite::Connection;
use std::sync::atomic::{AtomicBool, Ordering};

static ENGLISCH: AtomicBool = AtomicBool::new(false);

/// Eingestellte Sprache: `auto`, `de` oder `en`.
pub fn einstellung(conn: &Connection) -> String {
    match db::get_setting(conn, "language").ok().flatten().as_deref() {
        Some(v @ ("de" | "en")) => v.into(),
        _ => "auto".into(),
    }
}

/// Aktive Sprache aus der Datenbank übernehmen (ohne Angabe: Deutsch).
pub fn laden(conn: &Connection) {
    let en = match einstellung(conn).as_str() {
        "auto" => db::get_setting(conn, "language_auto").ok().flatten().as_deref() == Some("en"),
        v => v == "en",
    };
    ENGLISCH.store(en, Ordering::Relaxed);
}

/// Sprache des Browsers (`Accept-Language`) übernehmen, falls „automatisch“ eingestellt ist.
pub fn browser(conn: &Connection, accept_language: &str) {
    if einstellung(conn) != "auto" || accept_language.trim().is_empty() {
        return;
    }
    let sprache = if accept_language.trim().to_lowercase().starts_with("de") { "de" } else { "en" };
    if db::get_setting(conn, "language_auto").ok().flatten().as_deref() != Some(sprache) {
        let _ = db::set_setting(conn, "language_auto", sprache);
    }
    laden(conn);
}

/// Ist gerade Englisch aktiv?
pub fn en() -> bool {
    ENGLISCH.load(Ordering::Relaxed)
}

/// Text in der aktiven Sprache.
pub fn tr(de: &'static str, en_text: &'static str) -> &'static str {
    if en() {
        en_text
    } else {
        de
    }
}

/// Name einer mitgelieferten Befehlsvorlage. In der Datenbank stehen die Namen auf Deutsch,
/// weil Regeln und Vorlagen danach suchen (Gegenstück: COMMANDS_EN in app.js).
pub fn befehl(name: &str) -> &str {
    match name {
        _ if !en() => name,
        "STREAM Entladegrenze" => "STREAM discharge limit",
        "STREAM Ladegrenze" => "STREAM charge limit",
        "STREAM Backup-Reserve" => "STREAM backup reserve",
        "STREAM AC-Ausgang 1" => "STREAM AC output 1",
        "STREAM AC-Ausgang 2" => "STREAM AC output 2",
        "STREAM Einspeiselimit" => "STREAM export limit",
        _ => name,
    }
}

/// Wie `format!`, aber mit einem Text je Sprache.
#[macro_export]
macro_rules! trf {
    ($de:literal, $en:literal $(, $($arg:tt)*)?) => {
        if $crate::sprache::en() {
            format!($en $(, $($arg)*)?)
        } else {
            format!($de $(, $($arg)*)?)
        }
    };
}


/// Eingebettete Webseite in der aktiven Sprache. Die Seiten sind auf Deutsch geschrieben;
/// `tabelle` enthält je Zeile `deutsches Stück => englisches Stück` (Leerzeilen und `#` werden übergangen).
/// An jeder Stelle gilt der längste passende Eintrag, Ersetztes wird nicht noch einmal angefasst.
pub fn seite(html: &str, tabelle: &str) -> String {
    if en() {
        uebersetzen(html, tabelle)
    } else {
        html.to_string()
    }
}

fn eintraege(tabelle: &str) -> Vec<(&str, &str)> {
    let mut paare: Vec<_> = tabelle
        .lines()
        .filter(|z| !z.trim().is_empty() && !z.starts_with('#'))
        .filter_map(|z| z.split_once(" => "))
        .collect();
    paare.sort_by_key(|(de, _)| std::cmp::Reverse(de.len()));
    paare
}

fn uebersetzen(html: &str, tabelle: &str) -> String {
    let paare = eintraege(tabelle);
    // Nach dem ersten Byte vorsortiert, damit nicht jede Stelle alle Einträge durchprobiert
    let mut nach_anfang: Vec<Vec<(&str, &str)>> = vec![Vec::new(); 256];
    for (de, en) in paare {
        nach_anfang[de.as_bytes()[0] as usize].push((de, en));
    }
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(c) = rest.chars().next() {
        match nach_anfang[rest.as_bytes()[0] as usize].iter().find(|(de, _)| rest.starts_with(de)) {
            Some((de, en)) => {
                out.push_str(en);
                rest = &rest[de.len()..];
            }
            None => {
                out.push(c);
                rest = &rest[c.len_utf8()..];
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Jeder Eintrag der Tabelle muss noch in der Oberfläche vorkommen.
    #[test]
    fn tabelle_passt_zur_seite() {
        let seiten = concat!(include_str!("../static/index.html"), include_str!("../static/app.js"));
        for (de, _) in eintraege(include_str!("../static/en.txt")) {
            assert!(seiten.contains(de), "kommt nicht mehr vor: {de}");
        }
    }
}
