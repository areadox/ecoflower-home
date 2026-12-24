// ecoflower-home – Weboberfläche (ohne Build-Schritt, reines JavaScript)
"use strict";

const $app = document.getElementById("app");
let cache = { devices: [], commands: [], status: {} };

// ---------- Hilfsfunktionen ----------

async function api(path, opts = {}) {
  const res = await fetch("/api" + path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function toast(msg, isErr = false) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = isErr ? "err" : "";
  t.style.display = "block";
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.style.display = "none"), 4500);
}

const fmtTime = ts => (ts ? new Date(ts * 1000).toLocaleString("de-DE") : "–");
const fmtNum = (v, unit = "") => (v === null || v === undefined ? "–" : `${Math.round(v * 10) / 10}${unit}`);
const devName = d => d.alias || d.name || d.sn;

// ---------- Hinweise ----------

/** Kurzer Hinweis unter einem Feld. */
const hint = text => `<div class="hint">${text}</div>`;

/** Aufklappbare Erklärung „So funktioniert …“ oben auf einer Seite. Merkt sich, ob sie zugeklappt wurde. */
function explain(id, title, body, openByDefault = true) {
  const saved = localStorage.getItem("explain-" + id);
  const closed = saved === null ? !openByDefault : saved === "0";
  return `<details class="explain" data-explain="${id}" ${closed ? "" : "open"}><summary>💡 ${title}</summary><div>${body}</div></details>`;
}
document.addEventListener("toggle", e => {
  const d = e.target;
  if (d.dataset && d.dataset.explain) localStorage.setItem("explain-" + d.dataset.explain, d.open ? "1" : "0");
}, true);

/** Hinweis, dass der Testmodus an ist (für Seiten, die etwas steuern). */
const dryRunNotice = what => cache.status.dry_run
  ? `<div class="notice"><b>Testmodus ist an.</b> ${what} schreibt nur ins <a href="#/events">Ereignisprotokoll</a>, was passieren würde, und sendet nichts an die Geräte.
     Wenn alles passt, schalten Sie den Testmodus unter <a href="#/settings">Menü → Einstellungen</a> aus.</div>`
  : "";

// Die Befehlsnamen stehen auf Deutsch in der Datenbank (Regeln und Vorlagen suchen danach) und werden nur für die Anzeige übersetzt.
const EN = document.documentElement.lang === "en";
const COMMANDS_EN = {
  "STREAM Entladegrenze": "STREAM discharge limit",
  "Untere Entladegrenze in % (Quota: cmsMinDsgSoc)": "Lower discharge limit in % (quota: cmsMinDsgSoc)",
  "STREAM Ladegrenze": "STREAM charge limit",
  "Obere Ladegrenze in % (Quota: cmsMaxChgSoc)": "Upper charge limit in % (quota: cmsMaxChgSoc)",
  "STREAM Backup-Reserve": "STREAM backup reserve",
  "Backup-Reserve in %, muss 3 % über der Entladegrenze liegen (Quota: backupReverseSoc)": "Backup reserve in %, must be 3 % above the discharge limit (quota: backupReverseSoc)",
  "STREAM AC-Ausgang 1": "STREAM AC output 1",
  "true = an, false = aus (Quota: relay2Onoff)": "true = on, false = off (quota: relay2Onoff)",
  "STREAM AC-Ausgang 2": "STREAM AC output 2",
  "true = an, false = aus (Quota: relay3Onoff)": "true = on, false = off (quota: relay3Onoff)",
  "STREAM Einspeiselimit": "STREAM export limit",
  "Maximale Abgabeleistung ins Hausnetz in W – ungetestet (Quota: feedGridModePowLimit)": "Maximum output power into the house grid in W – untested (quota: feedGridModePowLimit)",
};
const cmdText = s => (EN && COMMANDS_EN[s]) || s || "";

const cmdByName = name => cache.commands.find(c => c.name === name);

async function guarded(fn) {
  try { await fn(); } catch (e) { toast(e.message, true); }
}

async function loadBase() {
  [cache.status, cache.devices, cache.commands, cache.systems] = await Promise.all([api("/status"), api("/devices"), api("/commands"), api("/systems")]);
  document.getElementById("version").textContent = "v" + cache.status.version;
  const m = cache.status.mqtt || {};
  const mqttBadge = !cache.status.configured ? "" : m.connected
    ? `<span class="badge ok" title="Live-Daten pro Gerät, ${m.messages} Nachrichten">MQTT verbunden</span>`
    : `<span class="badge err" title="${esc(m.error || "")}">MQTT getrennt</span>`;
  const u = cache.status.update || {};
  const updBadge = u.available ? `<a href="#/settings" class="badge warn" style="text-decoration:none">Update ${esc(u.latest)} verfügbar</a> ` : "";
  document.getElementById("mode-badge").innerHTML = updBadge + mqttBadge + " " + (cache.status.dry_run
    ? '<a href="#/settings" class="badge warn" style="text-decoration:none" title="Regeln und Regler senden keine Befehle, sie schreiben nur ins Ereignisprotokoll. Klicken zum Umschalten.">Testmodus</a>'
    : '<span class="badge ok" title="Regeln und Regler senden Befehle an die Geräte">Regeln aktiv</span>');
}

// ---------- Routing ----------

const routes = {
  "": renderOverview,
  device: renderDevice,
  charts: renderCharts,
  regulator: renderRegulator,
  rules: renderRules,
  commands: renderCommands,
  events: renderEvents,
  settings: renderSettings,
};

async function route() {
  const [name, arg] = location.hash.replace(/^#\/?/, "").split("/");
  document.querySelectorAll("nav a").forEach(a => {
    const tab = a.dataset.tab;
    a.classList.toggle("active", (tab === "overview" && (name === "" || name === "device")) || tab === name);
  });
  const menu = document.getElementById("menu");
  menu.open = false;
  menu.classList.toggle("active", !!menu.querySelector("a.active"));
  clearInterval(route._timer);
  clearInterval(route._meterTimer);
  await guarded(async () => {
    await loadBase();
    await (routes[name] || renderOverview)(decodeURIComponent(arg || ""));
  });
}
window.addEventListener("hashchange", route);
// Menü schließen, wenn daneben geklickt wird
document.addEventListener("click", e => {
  const menu = document.getElementById("menu");
  if (menu.open && !menu.contains(e.target)) menu.open = false;
});

// ---------- Übersicht ----------

async function renderOverview() {
  const devs = cache.devices;
  let html = `<div class="toolbar"><h1>Übersicht</h1><span class="spacer"></span>
    <button class="secondary" id="new-system">Neues System</button>
    <button class="secondary" id="sync">Geräte von EcoFlow abrufen</button></div>`;
  html += setupSteps();
  if (devs.length) {
    html += explain("uebersicht", "So lesen Sie die Übersicht", `
      <ul>
        <li><b>Systemwerte</b> zeigen, was das ganze EcoFlow-System meldet. Der gelbe Strich im Balken ist die Entladegrenze.</li>
        <li>Jede <b>Gerätekarte</b> zeigt einen einzelnen Speicher: <span class="act act-charge">▲ lädt</span> <span class="act act-discharge">▼ entlädt</span> <span class="act act-idle">● Standby</span>. Fahren Sie mit der Maus darüber, um die Quelle zu sehen.</li>
        <li>Mit den <b>Schaltern</b> unten auf der Karte schalten Sie die Steckdosen (AC-Ausgänge) eines Speichers direkt ein und aus.</li>
        <li>Ein Klick auf eine Karte öffnet das Gerät mit Verlauf, Messwerten und „Einstellung ändern“.</li>
        <li>Eigene Grenzen pro Speicher legen Sie unter <a href="#/rules">Menü → Regeln</a> fest, die automatische Abgabe nach Zähler unter <a href="#/regulator">Menü → Regler</a>.</li>
      </ul>`, false);
  }
  html += `<div id="meter">${meterCard(cache.status.meter)}</div>`;
  html += `<div id="systems">${systemsHtml()}</div>`;
  $app.innerHTML = html;
  bindSystemControls();
  // Zähler im Sekundentakt aktualisieren
  route._meterTimer = setInterval(async () => {
    try {
      const m = await api("/meter");
      const el = document.getElementById("meter");
      if (el) el.innerHTML = meterCard(m); else clearInterval(route._meterTimer);
    } catch { /* nächster Versuch */ }
  }, 3000);

  document.getElementById("sync").onclick = () => guarded(async () => {
    const r = await api("/devices/sync", { method: "POST" });
    toast(`${r.found} Geräte gefunden, ${r.added} neu`);
    setTimeout(route, 1500);
  });
  document.getElementById("new-system").onclick = () => guarded(async () => {
    const name = prompt("Name des neuen Systems (z. B. „Bad“):");
    if (!name) return;
    await api("/systems", { method: "POST", body: { name } });
    route();
  });
  route._timer = setInterval(() => guarded(async () => {
    // Nicht neu zeichnen, während eine Auswahlliste offen ist
    if (document.activeElement && ["SELECT", "INPUT"].includes(document.activeElement.tagName)) return;
    [cache.devices, cache.systems] = await Promise.all([api("/devices"), api("/systems")]);
    const el = document.getElementById("systems");
    if (el) { el.innerHTML = systemsHtml(); bindSystemControls(); }
  }), 15000);
}

/** Checkliste „Erste Schritte“, solange die Einrichtung nicht fertig ist. */
function setupSteps() {
  const st = cache.status;
  const steps = [
    [st.configured, `API-Zugangsdaten eintragen`, `unter <a href="#/settings">Menü → Einstellungen</a> (Access Key und Secret Key von developer-eu.ecoflow.com)`],
    [cache.devices.length > 0, `Geräte abrufen`, `oben rechts auf „Geräte von EcoFlow abrufen“ klicken`],
    [!!st.mqtt?.connected, `Live-Daten (MQTT) verbinden`, `kommt automatisch nach den Zugangsdaten. Ohne MQTT fehlt der Ladestand der einzelnen Speicher.`],
    [!!st.meter?.configured, `Stromzähler eintragen <span class="muted">(optional)</span>`, `Shelly-IP unter <a href="#/settings">Menü → Einstellungen</a>, nötig für den Regler`],
    [!st.dry_run, `Testmodus ausschalten`, `erst wenn Regeln und Regler im <a href="#/events">Ereignisprotokoll</a> das Richtige tun`],
  ];
  if (steps.every(x => x[0])) return "";
  // Nach dem ersten Abruf von Geräten nur noch zeigen, wenn wirklich etwas fehlt, und nicht wegen des Testmodus allein
  if (cache.devices.length && st.configured && st.mqtt?.connected) return "";
  return `<div class="card setup"><h3>Erste Schritte</h3><ol>${steps.map(([done, t, h]) =>
    `<li class="${done ? "done" : ""}"><b>${done ? "✓ " : ""}${t}</b>${done ? "" : ` – ${h}`}</li>`).join("")}</ol></div>`;
}

function meterCard(m) {
  if (!m || !m.configured) return "";
  if (!m.ok && m.power_w == null) {
    return `<div class="card meter"><h3><span>Stromzähler</span><span class="badge err">nicht erreichbar</span></h3>
      <div class="muted">${esc(m.error || "")} · <a href="#/settings" style="color:var(--accent)">Einstellungen</a></div></div>`;
  }
  const p = m.power_w ?? 0;
  const dir = p > 20 ? { cls: "act-discharge", text: "Bezug aus dem Netz" } : p < -20 ? { cls: "act-charge", text: "Einspeisung ins Netz" } : { cls: "act-idle", text: "ausgeglichen" };
  const phases = (m.phases || []).map((v, i) => `<dt>L${i + 1}</dt><dd>${fmtNum(v, " W")}</dd>`).join("");
  return `<div class="card meter">
    <h3><span>Stromzähler ${m.model ? `<span class="muted">${esc(m.model)}</span>` : ""}</span>
      <span>${m.ok ? "" : `<span class="badge err" title="${esc(m.error || "")}">veraltet</span> `}<span class="muted">${fmtTime(m.ts)}</span></span></h3>
    <div class="row" style="align-items:center">
      <div><div class="soc">${fmtNum(Math.abs(p), " W")}</div><span class="act ${dir.cls}">${dir.text}</span></div>
      <dl class="kv">${phases}</dl>
    </div></div>`;
}

// Haupt- vor Nebengeräten, dann nach Name
const byRole = (a, b) => (a.role === "MASTER" ? 0 : 1) - (b.role === "MASTER" ? 0 : 1) || devName(a).localeCompare(devName(b));

function systemsHtml() {
  let html = "";
  const count = id => cache.devices.filter(d => d.system_id === id).length;
  const systems = [...cache.systems].sort((a, b) => count(b.id) - count(a.id) || a.name.localeCompare(b.name));
  for (const sys of systems) {
    const devs = cache.devices.filter(d => d.system_id === sys.id).sort(byRole);
    html += `<section class="system-section">
      <div class="toolbar system-head">
        <h2>${esc(sys.name)}</h2>
        <span class="muted">${devs.length} ${devs.length === 1 ? "Gerät" : "Geräte"}${sys.group_key ? " · von EcoFlow erkannt" : " · von Hand angelegt"}</span>
        <span class="spacer"></span>
        <button class="secondary small" data-rename="${sys.id}">Umbenennen</button>
        <button class="secondary small" data-delsys="${sys.id}" title="System entfernen (Geräte bleiben erhalten)">✕</button>
      </div>
      ${devs.length ? systemCard(devs) : `<p class="muted">Noch keine Geräte in diesem System. Ordnen Sie unten auf einer Gerätekarte ein Gerät zu.</p>`}
      <div class="grid">${devs.map(deviceCard).join("")}</div>
    </section>`;
  }
  const loose = cache.devices.filter(d => !cache.systems.some(s => s.id === d.system_id)).sort(byRole);
  if (loose.length) {
    html += `<section class="system-section">
      <div class="toolbar system-head"><h2>Ohne System</h2><span class="muted">${loose.length} ${loose.length === 1 ? "Gerät" : "Geräte"}</span></div>
      ${cache.systems.length ? "" : `<div class="notice">Die Zuordnung zu Systemen kommt automatisch über die MQTT-Live-Daten (<span class="mono">systemGroupId</span>). Alternativ legen Sie mit „Neues System“ ein System an und ordnen die Geräte unten auf den Karten zu.</div>`}
      ${systemCard(loose)}
      <div class="grid">${loose.map(deviceCard).join("")}</div>
    </section>`;
  }
  return html;
}

function systemSelect(d) {
  const opts = cache.systems.map(s => `<option value="${s.id}" ${s.id === d.system_id ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  return `<select data-sysfor="${esc(d.sn)}" title="System, zu dem das Gerät gehört">
    <option value="auto">automatisch${d.system_manual ? "" : " ✓"}</option>
    <option value="0" ${d.system_manual && d.system_id == null ? "selected" : ""}>kein System</option>
    ${d.system_manual ? opts : opts.replace(/ selected/g, "")}</select>`;
}

function bindSystemControls() {
  $app.querySelectorAll("[data-outlet]").forEach(cb => {
    cb.onchange = () => guarded(async () => {
      const on = cb.checked, n = cb.dataset.outlet, d = cache.devices.find(x => x.sn === cb.dataset.sn);
      if (!on && !confirm(`AC-Ausgang ${n} an „${devName(d)}“ ausschalten? Angeschlossene Geräte verlieren den Strom.`)) {
        cb.checked = true;
        return;
      }
      cb.disabled = true;
      try {
        await api(`/devices/${encodeURIComponent(cb.dataset.sn)}/outlet`, { method: "POST", body: { outlet: Number(n), on } });
        toast(`AC-Ausgang ${n} ${on ? "eingeschaltet" : "ausgeschaltet"}`);
        cache.devices = await api("/devices");
        const el = document.getElementById("systems");
        if (el) { el.innerHTML = systemsHtml(); bindSystemControls(); }
      } catch (e) {
        cb.checked = !on;
        throw e;
      } finally {
        cb.disabled = false;
      }
    });
  });
  $app.querySelectorAll("[data-sysfor]").forEach(sel => {
    const d = cache.devices.find(x => x.sn === sel.dataset.sysfor);
    if (d && !d.system_manual) sel.value = "auto";
    sel.onchange = () => guarded(async () => {
      const body = sel.value === "auto" ? { system_auto: true } : { system_id: Number(sel.value) };
      await api(`/devices/${encodeURIComponent(sel.dataset.sysfor)}`, { method: "PUT", body });
      toast("Zuordnung gespeichert");
      route();
    });
  });
  $app.querySelectorAll("[data-rename]").forEach(b => b.onclick = () => guarded(async () => {
    const sys = cache.systems.find(x => x.id == b.dataset.rename);
    const name = prompt("Neuer Name:", sys.name);
    if (!name) return;
    await api("/systems", { method: "POST", body: { id: sys.id, name } });
    route();
  }));
  $app.querySelectorAll("[data-delsys]").forEach(b => b.onclick = () => guarded(async () => {
    if (!confirm("System entfernen? Die Geräte bleiben erhalten und werden ggf. automatisch neu zugeordnet.")) return;
    await api("/systems/" + b.dataset.delsys, { method: "DELETE" });
    route();
  }));
}

function systemCard(devs) {
  const m = devs.find(d => d.role === "MASTER") || devs.find(d => (d.sys_soc ?? 0) > 0);
  if (!m) return "";
  const soc = m.sys_soc ?? 0;
  return `<div class="card system">
    <h3><span>Systemwerte${m.mode ? ` <span class="badge">${esc(m.mode)}</span>` : ""}</span><span class="muted">vom Hauptgerät ${esc(devName(m))}</span></h3>
    <div class="row" style="align-items:center">
      <div><div class="soc">${fmtNum(m.sys_soc, " %")}</div>
        <div class="bar"><div style="width:${soc}%"></div>${m.min_dsg != null ? `<div class="mark" style="left:${m.min_dsg}%"></div>` : ""}</div></div>
      <dl class="kv">
        <dt>Solar</dt><dd>${fmtNum(m.pv_w, " W")}</dd>
        <dt>Netz</dt><dd>${fmtNum(m.grid_w, " W")}</dd>
        <dt>Hausverbrauch</dt><dd>${fmtNum(m.load_w, " W")}</dd>
        <dt>Batterien gesamt</dt><dd>${fmtNum(m.battery_w, " W")}</dd>
      </dl>
      <dl class="kv">
        <dt>Entladegrenze</dt><dd>${fmtNum(m.min_dsg, " %")}</dd>
        <dt>Ladegrenze</dt><dd>${fmtNum(m.max_chg, " %")}</dd>
        <dt>Backup-Reserve</dt><dd>${fmtNum(m.backup, " %")}</dd>
      </dl>
    </div></div>`;
}

const ACT = {
  charging: { icon: "▲", text: "lädt", cls: "act-charge" },
  discharging: { icon: "▼", text: "entlädt", cls: "act-discharge" },
  idle: { icon: "●", text: "Standby", cls: "act-idle" },
};

function activityBadge(a) {
  if (!a) return `<span class="act act-unknown" title="Zustand erst mit MQTT-Live-Daten bekannt">? unbekannt</span>`;
  const x = ACT[a.state] || ACT.idle;
  const p = a.power_w != null && a.state !== "idle" ? ` · ${Math.round(a.power_w)} W` : "";
  return `<span class="act ${x.cls}" title="Quelle: ${esc(a.source)}">${x.icon} ${x.text}${p}</span>`;
}

function outletRow(d, n, on, w) {
  if (on == null && w == null) return "";
  return `<div class="outlet">
    <span>AC-Ausgang ${n}</span>
    <span class="outlet-w">${on === false ? "aus" : fmtNum(w, " W")}</span>
    <label class="switch" title="AC-Ausgang ${n} ${on ? "ausschalten" : "einschalten"}">
      <input type="checkbox" data-outlet="${n}" data-sn="${esc(d.sn)}" ${on ? "checked" : ""}><span></span>
    </label></div>`;
}

const onOff = v => (v === null || v === undefined ? "–" : v ? "an" : "aus");

function deviceCard(d) {
  const soc = d.soc ?? 0;
  const role = d.role ? `<span class="badge">${esc(d.role === "MASTER" ? "Haupt" : d.role === "SLAVE" ? "Neben" : d.role)}</span>` : "";
  const state = !d.enabled ? '<span class="badge">pausiert</span>'
    : d.last_error ? '<span class="badge err" title="' + esc(d.last_error) + '">Fehler</span>'
    : '<span class="badge ok">ok</span>';
  const socHint = d.soc == null ? `<div class="muted">Ladestand kommt nur über MQTT</div>` : "";
  return `<div class="card"><a href="#/device/${encodeURIComponent(d.sn)}">
    <h3><span>${esc(devName(d))}</span><span>${role} ${state}</span></h3>
    <div class="muted">${esc(d.product)} · ${esc(d.sn)}</div>
    <div class="soc-row"><div class="soc">${fmtNum(d.soc, " %")}</div>${activityBadge(d.activity)}</div>
    <div class="bar"><div style="width:${soc}%"></div></div>${socHint}
    <dl class="kv">
      <dt>AC-Leistung (Gerät)</dt><dd>${fmtNum(d.ac_w, " W")}</dd>
      <dt>Live-Daten (MQTT)</dt><dd>${fmtTime(d.mqtt_ts)}</dd>
      <dt>Letzte Abfrage</dt><dd>${fmtTime(d.last_poll)}</dd>
    </dl></a>
    ${outletRow(d, 1, d.ac1_on, d.ac1_w)}${outletRow(d, 2, d.ac2_on, d.ac2_w)}
    <div class="card-foot"><span class="muted" title="Zu welchem EcoFlow-System das Gerät gehört. „automatisch“ übernimmt die Zuordnung aus der EcoFlow-App.">System</span>${systemSelect(d)}</div></div>`;
}

// ---------- Gerät ----------

async function renderDevice(sn) {
  const d = cache.devices.find(x => x.sn === sn);
  if (!d) { $app.innerHTML = "<p>Gerät nicht gefunden.</p>"; return; }
  const [quotas, history, events] = await Promise.all([
    api(`/devices/${encodeURIComponent(sn)}/quotas`),
    api(`/devices/${encodeURIComponent(sn)}/history?hours=24`),
    api(`/events?limit=30&sn=${encodeURIComponent(sn)}`),
  ]);
  const cmdOptions = cache.commands.map(c => `<option value="${c.id}">${esc(cmdText(c.name))}</option>`).join("");
  $app.innerHTML = `
    <div class="toolbar"><a href="#/" class="muted">← Übersicht</a></div>
    <h1>${esc(devName(d))} <span class="muted">${esc(d.product)} · ${esc(d.sn)} ${d.role ? "· " + esc(d.role) : ""}</span></h1>

    <div class="grid">
      <div class="card">
        <h3>Gerät</h3>
        <label>Anzeigename</label><input id="alias" value="${esc(d.alias)}" placeholder="${esc(d.name)}">
        <label>Quota für den Ladestand <span class="muted">(leer = automatisch)</span></label>
        <input id="soc_key" value="${esc(d.soc_key)}" placeholder="bmsBattSoc, soc, f32ShowSoc …">
        ${hint("Nur ausfüllen, wenn der Ladestand falsch oder gar nicht angezeigt wird.")}
        <label>System</label>${systemSelect(d)}
        <label class="checkbox"><input type="checkbox" id="enabled" ${d.enabled ? "checked" : ""}> regelmäßig abfragen</label>
        ${hint("Ausgeschaltet wird das Gerät nicht mehr abgefragt, und seine Regeln ruhen.")}
        <div class="row" style="margin-top:12px"><button id="save-dev">Speichern</button>
          <button class="secondary" id="refresh">Jetzt abfragen</button></div>
      </div>
      <div class="card">
        <h3>Einstellung ändern</h3>
        ${hint("Der Befehl geht <b>sofort</b> an das Gerät – auch im Testmodus. Für dauerhafte Werte besser eine <a href=\"#/rules\">Regel</a> anlegen, die den Wert hält.")}
        <label for="cmd">Was möchten Sie ändern?</label><select id="cmd">${cmdOptions}</select>
        <div class="hint" id="cmd-hint"></div>
        <label for="cmd-value">Neuer Wert</label><div id="cmd-value-box"></div>
        <div class="row" style="margin-top:12px"><button id="send">Senden</button></div>
        <div class="hint" id="send-next" style="display:none">Gesendet. Das Gerät meldet den neuen Wert meist nach einigen Sekunden zurück. Klicken Sie dann links auf „Jetzt abfragen“ und prüfen Sie unten bei den Messwerten, ob er übernommen wurde.</div>
        <details class="advanced">
          <summary>Rohbefehl senden <span class="muted">– für Fortgeschrittene</span></summary>
          <label>Befehl als JSON („sn“ wird ergänzt)</label>
          <textarea id="raw" placeholder='{"cmdId":17,"cmdFunc":254,"dirDest":1,"dirSrc":1,"dest":2,"needAck":true,"params":{"cfgMinDsgSoc":20}}'></textarea>
          <div class="row" style="margin-top:8px"><button class="secondary" id="send-raw">Rohbefehl senden</button></div>
          <pre id="send-result" style="display:none"></pre>
        </details>
      </div>
    </div>

    <h2>Ladestand der letzten 24 Stunden</h2>
    ${chart(history)}

    <h2>Letzte Ereignisse</h2>
    ${eventsTable(events)}

    <h2>Alle Messwerte (Quotas) <span class="muted">${Object.keys(quotas).length} Werte</span></h2>
    <input id="filter" placeholder="Filtern, z. B. Soc oder relay">
    <table id="quotas"></table>
  `;

  const drawQuotas = () => {
    const f = document.getElementById("filter").value.toLowerCase();
    const rows = Object.keys(quotas).sort().filter(k => !f || k.toLowerCase().includes(f) || String(quotas[k]).toLowerCase().includes(f));
    document.getElementById("quotas").innerHTML = "<tr><th>Schlüssel</th><th>Wert</th></tr>" +
      rows.map(k => `<tr><td class="mono">${esc(k)}</td><td class="mono">${esc(typeof quotas[k] === "object" ? JSON.stringify(quotas[k]) : quotas[k])}</td></tr>`).join("");
  };
  document.getElementById("filter").oninput = drawQuotas;
  drawQuotas();
  bindSystemControls();

  document.getElementById("save-dev").onclick = () => guarded(async () => {
    await api(`/devices/${encodeURIComponent(sn)}`, { method: "PUT", body: {
      alias: document.getElementById("alias").value,
      soc_key: document.getElementById("soc_key").value,
      enabled: document.getElementById("enabled").checked,
    }});
    toast("Gespeichert");
    route();
  });
  document.getElementById("refresh").onclick = () => guarded(async () => {
    await api(`/devices/${encodeURIComponent(sn)}/refresh`, { method: "POST" });
    toast("Aktualisiert");
    route();
  });
  const showResult = r => {
    const pre = document.getElementById("send-result");
    pre.style.display = "block";
    pre.textContent = JSON.stringify(r, null, 2);
  };
  // Eingabefeld passend zum Befehl: an/aus-Auswahl oder Zahl mit Einheit
  const cmdKind = c => /AC-Ausgang|true = an/.test(c.name + c.description) ? "onoff" : /in %|grenze|Reserve/i.test(c.name + c.description) ? "pct" : /Einspeise|in W/.test(c.name + c.description) ? "watt" : "text";
  const drawValue = () => {
    const c = cache.commands.find(x => x.id == document.getElementById("cmd").value);
    if (!c) return;
    const k = cmdKind(c);
    document.getElementById("cmd-hint").textContent = cmdText(c.description);
    document.getElementById("cmd-value-box").innerHTML = k === "onoff"
      ? `<select id="cmd-value"><option value="true">an</option><option value="false">aus</option></select>`
      : k === "pct" ? `<div class="unit-input"><input id="cmd-value" type="number" min="0" max="100" placeholder="z. B. 20"><span>%</span></div>`
      : k === "watt" ? `<div class="unit-input"><input id="cmd-value" type="number" min="0" placeholder="z. B. 600"><span>W</span></div>`
      : `<input id="cmd-value" placeholder="Zahl, true oder false">`;
  };
  document.getElementById("cmd").onchange = drawValue;
  drawValue();
  document.getElementById("send").onclick = () => guarded(async () => {
    const c = cache.commands.find(x => x.id == document.getElementById("cmd").value);
    const val = document.getElementById("cmd-value").value;
    if (val === "") throw new Error("Bitte einen Wert eintragen");
    if (c && cmdKind(c) === "pct" && (Number(val) < 0 || Number(val) > 100)) throw new Error("Bitte einen Wert zwischen 0 und 100 % eintragen");
    if (c && cmdKind(c) === "onoff" && val === "false" && !confirm(`„${cmdText(c.name)}“ an „${devName(d)}“ ausschalten? Angeschlossene Geräte verlieren den Strom.`)) return;
    const r = await api(`/devices/${encodeURIComponent(sn)}/send`, { method: "POST", body: { command_id: Number(c.id), value: val } });
    showResult(r);
    document.getElementById("send-next").style.display = "block";
    toast("Gesendet");
  });
  document.getElementById("send-raw").onclick = () => guarded(async () => {
    let raw;
    try { raw = JSON.parse(document.getElementById("raw").value); } catch { throw new Error("Rohbefehl ist kein gültiges JSON"); }
    showResult(await api(`/devices/${encodeURIComponent(sn)}/send`, { method: "POST", body: { raw } }));
    toast("Gesendet");
  });
}

function chart(samples) {
  const pts = samples.filter(s => s.soc != null);
  if (pts.length < 2) return `<div class="card muted">Noch nicht genug Messwerte.</div>`;
  const W = 1000, H = 200, pad = 30;
  const t0 = pts[0].ts, t1 = pts[pts.length - 1].ts || t0 + 1;
  const x = t => pad + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * pad);
  const y = v => H - pad + 10 - (v / 100) * (H - 2 * pad);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.ts).toFixed(1)},${y(p.soc).toFixed(1)}`).join(" ");
  const lim = samples.filter(s => s.min_dsg != null);
  const limLine = lim.length > 1 ? `<path d="${lim.map((p, i) => `${i ? "L" : "M"}${x(p.ts).toFixed(1)},${y(p.min_dsg).toFixed(1)}`).join(" ")}" stroke="var(--warn)" stroke-dasharray="4 4" fill="none"/>` : "";
  const grid = [0, 25, 50, 75, 100].map(v => `<line x1="${pad}" x2="${W - pad}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="4" y="${y(v) + 4}" fill="var(--muted)" font-size="11">${v}%</text>`).join("");
  const lbl = ts => new Date(ts * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}${limLine}
    <path d="${line}" stroke="var(--accent)" stroke-width="2" fill="none"/>
    <text x="${pad}" y="${H - 4}" fill="var(--muted)" font-size="11">${lbl(t0)}</text>
    <text x="${W - pad}" y="${H - 4}" fill="var(--muted)" font-size="11" text-anchor="end">${lbl(t1)}</text></svg>
    <div class="muted">Türkis: Ladestand · gestrichelt: vom Gerät gemeldete Entladegrenze</div>`;
}

function eventsTable(events) {
  if (!events.length) return `<p class="muted">Keine Ereignisse.</p>`;
  const name = sn => { const d = cache.devices.find(x => x.sn === sn); return d ? devName(d) : sn; };
  return `<table><tr><th>Zeit</th><th>Gerät</th><th>Meldung</th></tr>` +
    events.map(e => `<tr class="level-${esc(e.level)}"><td style="white-space:nowrap">${fmtTime(e.ts)}</td><td>${esc(name(e.sn))}</td><td>${esc(e.message)}</td></tr>`).join("") + `</table>`;
}

// ---------- Grafiken ----------

// Kategoriale Farben (dunkler Hintergrund, geprüft: CVD-Abstand, Kontrast ≥ 3:1).
// Die Farbe hängt am Gerät (feste Reihenfolge nach Seriennummer), nicht an der Auswahl.
const SERIES = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#0ca30c", "#9085e9", "#e66767"];
const chartState = { hours: 24, hidden: new Set() };

function deviceColor(sn) {
  const order = [...cache.devices].map(d => d.sn).sort();
  const i = order.indexOf(sn);
  return SERIES[i % SERIES.length];
}

async function renderCharts() {
  const data = await api(`/charts?hours=${chartState.hours}`);
  const ranges = [[6, "6 Std."], [24, "24 Std."], [72, "3 Tage"], [168, "7 Tage"], [720, "30 Tage"]];
  const devs = data.devices.filter(d => d.points.length);
  const fmtKwh = v => `${(Math.round(v * 100) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2 })} kWh`;
  const hasMeter = data.meter.length > 0;

  $app.innerHTML = `
    <div class="toolbar"><h1>Grafiken</h1><span class="spacer"></span>
      <div class="seg">${ranges.map(([h, l]) => `<button data-hours="${h}" class="${h === chartState.hours ? "on" : ""}">${l}</button>`).join("")}</div>
    </div>
    ${devs.length ? `<div class="chips">${devs.map(d => `<button class="chip ${chartState.hidden.has(d.sn) ? "off" : ""}" data-chip="${esc(d.sn)}">
        <i style="background:${deviceColor(d.sn)}"></i>${esc(d.name)}</button>`).join("")}</div>` : ""}

    <div class="card">
      <h3>Energie im Zeitraum</h3>
      <table class="energy">
        <tr><th>Speicher</th><th>geladen</th><th>entladen</th></tr>
        ${data.devices.map(d => `<tr><td><i class="dot" style="background:${deviceColor(d.sn)}"></i>${esc(d.name)}</td>
          <td>${d.has_power ? fmtKwh(d.charged_kwh) : "–"}</td><td>${d.has_power ? fmtKwh(d.discharged_kwh) : "–"}</td></tr>`).join("")}
        ${hasMeter ? `<tr class="sum"><td>Stromzähler</td><td>Bezug ${fmtKwh(data.meter_import_kwh)}</td><td>Einspeisung ${fmtKwh(data.meter_export_kwh)}</td></tr>` : ""}
      </table>
      <div class="muted" style="margin-top:8px">Berechnet aus den Aufzeichnungen (Akkuleistung pro Speicher ab Version 0.0.11). Lücken über 10 Minuten werden nicht mitgezählt.</div>
    </div>

    <div class="card chart-card"><h3>Ladestand <span class="muted">in %</span></h3><div id="ch-soc" class="chart-box"></div></div>
    <div class="card chart-card"><h3>Akkuleistung je Speicher <span class="muted">in W · über 0 = lädt, unter 0 = entlädt</span></h3><div id="ch-pow" class="chart-box"></div></div>
    ${hasMeter ? `<div class="card chart-card"><h3>Stromzähler <span class="muted">in W · über 0 = Bezug, unter 0 = Einspeisung</span></h3><div id="ch-meter" class="chart-box"></div></div>` : ""}
  `;

  const visible = devs.filter(d => !chartState.hidden.has(d.sn));
  const draw = () => {
    lineChart(document.getElementById("ch-soc"), {
      from: data.from, to: data.to, bucket: data.bucket, unit: " %", yMin: 0, yMax: 100,
      series: visible.map(d => ({ name: d.name, color: deviceColor(d.sn), points: d.points.map(p => [p[0], p[1]]) })),
    });
    lineChart(document.getElementById("ch-pow"), {
      from: data.from, to: data.to, bucket: data.bucket, unit: " W", zero: true,
      series: visible.map(d => ({ name: d.name, color: deviceColor(d.sn), points: d.points.map(p => [p[0], p[2]]) })),
      empty: "Noch keine Aufzeichnung der Akkuleistung – sie wird ab Version 0.0.11 mitgeschrieben.",
    });
    if (hasMeter) lineChart(document.getElementById("ch-meter"), {
      from: data.from, to: data.to, bucket: Math.max(data.bucket, 30), unit: " W", zero: true,
      series: [{ name: "Zähler", color: SERIES[0], points: data.meter.map(p => [p[0], p[1]]) }],
    });
  };
  draw();

  $app.querySelectorAll("[data-hours]").forEach(b => b.onclick = () => { chartState.hours = Number(b.dataset.hours); route(); });
  $app.querySelectorAll("[data-chip]").forEach(b => b.onclick = () => {
    const sn = b.dataset.chip;
    chartState.hidden.has(sn) ? chartState.hidden.delete(sn) : chartState.hidden.add(sn);
    route();
  });
  clearTimeout(renderCharts._rs);
  window.onresize = () => { clearTimeout(renderCharts._rs); renderCharts._rs = setTimeout(() => document.getElementById("ch-soc") && draw(), 150); };
  // Alle 60 s neu laden
  route._timer = setInterval(() => { if (!document.querySelector(".chart-box:hover")) route(); }, 60000);
}

/** Liniendiagramm als SVG mit Fadenkreuz und Tooltip. points: [[ts, wert|null], …] */
function lineChart(el, o) {
  if (!el) return;
  const series = o.series.map(s => ({ ...s, points: s.points.filter(p => p[1] != null) })).filter(s => s.points.length);
  if (!series.length) { el.innerHTML = `<div class="muted chart-empty">${esc(o.empty || "Keine Daten im gewählten Zeitraum.")}</div>`; return; }
  const W = Math.max(320, el.clientWidth), H = 240, m = { l: 58, r: 14, t: 10, b: 26 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  let lo = o.yMin ?? Infinity, hi = o.yMax ?? -Infinity;
  if (o.yMin == null || o.yMax == null) {
    for (const s of series) for (const [, v] of s.points) { if (o.yMin == null) lo = Math.min(lo, v); if (o.yMax == null) hi = Math.max(hi, v); }
    if (o.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (lo === hi) { lo -= 1; hi += 1; }
  }
  // „Schöne“ Achsenschritte
  const span = hi - lo, raw = span / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= raw);
  if (o.yMin == null) lo = Math.floor(lo / step) * step;
  if (o.yMax == null) hi = Math.ceil(hi / step) * step;
  const x = t => m.l + ((t - o.from) / (o.to - o.from)) * iw;
  const y = v => m.t + (1 - (v - lo) / (hi - lo)) * ih;
  const fmtV = v => `${Math.round(v).toLocaleString("de-DE")}${o.unit}`;

  let grid = "";
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const isZero = o.zero && Math.abs(v) < 1e-9;
    grid += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="${isZero ? "axis-zero" : "grid"}"/>
      <text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end" class="tick">${Math.round(v).toLocaleString("de-DE")}</text>`;
  }
  const spanH = (o.to - o.from) / 3600;
  const tStep = [1, 2, 3, 6, 12, 24, 48, 72, 168].map(h => h * 3600).find(s => (o.to - o.from) / s <= Math.max(3, Math.floor(iw / 110))) || 168 * 3600;
  const tz = new Date().getTimezoneOffset() * 60;
  let xt = "";
  for (let t = Math.ceil((o.from - tz) / tStep) * tStep + tz; t <= o.to; t += tStep) {
    const d = new Date(t * 1000);
    const lbl = spanH <= 24 ? d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }) + (tStep < 86400 ? " " + d.getHours() + " Uhr" : "");
    xt += `<line x1="${x(t)}" x2="${x(t)}" y1="${m.t}" y2="${m.t + ih}" class="grid"/>
      <text x="${x(t)}" y="${H - 6}" text-anchor="middle" class="tick">${lbl}</text>`;
  }
  // Linien mit Unterbrechung bei Datenlücken
  const gap = (o.bucket || 60) * 3;
  const paths = series.map(s => {
    let d = "", prev = null;
    for (const [t, v] of s.points) {
      d += `${prev === null || t - prev > gap ? "M" : "L"}${x(t).toFixed(1)},${y(v).toFixed(1)}`;
      prev = t;
    }
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  }).join("");

  el.innerHTML = `<svg width="${W}" height="${H}" class="chart-svg">${grid}${xt}${paths}
      <line class="cross" y1="${m.t}" y2="${m.t + ih}" style="display:none"/>
      <g class="dots"></g>
      <rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent" class="hit"/></svg>
    <div class="tip" style="display:none"></div>`;

  const svg = el.querySelector("svg"), cross = el.querySelector(".cross"), dots = el.querySelector(".dots"), tip = el.querySelector(".tip");
  const hit = el.querySelector(".hit");
  hit.onmousemove = ev => {
    const r = svg.getBoundingClientRect();
    const t = o.from + ((ev.clientX - r.left - m.l) / iw) * (o.to - o.from);
    const rows = [];
    let dotHtml = "";
    for (const s of series) {
      let best = null;
      for (const p of s.points) if (!best || Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
      if (best && Math.abs(best[0] - t) <= gap) {
        rows.push(`<div><i style="background:${s.color}"></i>${esc(s.name)}<b>${fmtV(best[1])}</b></div>`);
        dotHtml += `<circle cx="${x(best[0])}" cy="${y(best[1])}" r="4.5" fill="${s.color}" stroke="var(--panel)" stroke-width="2"/>`;
      }
    }
    if (!rows.length) { hit.onmouseleave(); return; }
    const cx = Math.min(Math.max(ev.clientX - r.left, m.l), m.l + iw);
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.style.display = "";
    dots.innerHTML = dotHtml;
    tip.innerHTML = `<div class="tip-time">${new Date(t * 1000).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</div>${rows.join("")}`;
    tip.style.display = "";
    const left = cx + 14 + tip.offsetWidth > W ? cx - 14 - tip.offsetWidth : cx + 14;
    tip.style.left = `${left}px`;
    tip.style.top = `${m.t + 4}px`;
  };
  hit.onmouseleave = () => { cross.style.display = "none"; dots.innerHTML = ""; tip.style.display = "none"; };
}

// ---------- Regler ----------

const REG_DEFAULTS = { reserve: 60, charge_until: 95, max_out: 600, target_grid: 20, start_export: 800, stop_import: 150, delay_secs: 60, interval_secs: 10 };

async function renderRegulator() {
  const { config: c } = await api("/regulator");
  const devOpts = (sel, empty, skip) => `<option value="">${empty}</option>` + cache.devices.filter(d => d.sn !== skip || d.sn === sel).map(d =>
    `<option value="${esc(d.sn)}" ${d.sn === sel ? "selected" : ""}>${esc(devName(d))}${d.role === "MASTER" ? " (Haupt)" : ""}</option>`).join("");
  const field = (id, label, val, unit, help) =>
    `<div><label for="${id}">${label}</label>
      <div class="unit-input"><input id="${id}" type="number" value="${val}"><span>${unit}</span></div>${hint(help)}</div>`;
  const meterOk = cache.status.meter?.configured;

  $app.innerHTML = `
    <h1>Regler <span class="muted">für einen einzelnen Speicher</span></h1>
    ${explain("regler", "So funktioniert der Regler", `
      <p>Der Regler ist für einen Speicher gedacht, der in der EcoFlow-App in einem <b>eigenen System ohne Zähler</b> steckt (z. B. AC Pro Bad).
      Er liest alle paar Sekunden den Shelly-Zähler und macht dann genau eines von zwei Dingen:</p>
      <ul>
        <li><b>Abgeben:</b> Solange der Ladestand über der <i>Mindestreserve</i> liegt, gibt der Speicher so viel ans Haus ab, wie gerade gebraucht wird – höchstens die <i>maximale Abgabe</i>.</li>
        <li><b>Laden:</b> Nur wenn genug Solarstrom ins Netz fließt (<i>Laden ab Einspeisung</i>), lädt er. Sobald dafür Netzstrom oder Strom aus dem Hauptsystem nötig wäre, hört er wieder auf.</li>
      </ul>
      <p>Aus dem Netz lädt der Regler nie. In den meisten Fällen reichen die drei Werte unter „Grundeinstellungen“. Die Feinabstimmung brauchen Sie nur, wenn etwas nicht rund läuft.</p>`)}
    ${dryRunNotice("Der Regler")}
    ${meterOk ? "" : `<div class="notice"><b>Kein Stromzähler eingerichtet.</b> Ohne Zähler weiß der Regler nicht, was das Haus braucht. Tragen Sie zuerst unter <a href="#/settings">Menü → Einstellungen</a> den Shelly ein.</div>`}

    <div class="grid" style="grid-template-columns: 1fr 1fr">
      <div class="card">
        <h3>1. Speicher auswählen</h3>
        <label for="r-sn">Welcher Speicher soll geregelt werden?</label><select id="r-sn">${devOpts(c.sn, "– bitte wählen –")}</select>
        ${hint("Der Speicher, der im eigenen EcoFlow-System ohne Zähler steckt.")}
        <label for="r-main">Hauptgerät des anderen Systems <span class="muted">(optional)</span></label>
        <select id="r-main">${devOpts(c.main_sn, "– keins –")}</select>
        ${hint("Wenn Sie hier Ihr großes System wählen, hört der Regler auf zu laden, sobald das große System dafür seinen Akku leert. So wird kein Strom zwischen den Speichern hin- und hergeschoben.")}

        <h3 style="margin-top:20px">2. Grundeinstellungen</h3>
        <div class="row">
          ${field("r-res", "Mindestreserve", c.reserve, "%", "Unter diesem Ladestand gibt der Speicher nichts mehr ab. Der Rest bleibt für Stromausfälle.")}
          ${field("r-until", "Laden bis", c.charge_until, "%", "Bis zu diesem Ladestand wird aus Überschuss geladen.")}
        </div>
        ${field("r-max", "Höchstens abgeben", c.max_out, "W", "Mehr gibt der Speicher nie ans Haus ab, auch wenn das Haus mehr braucht. Beim AC Pro sind 600–800 W üblich.")}

        <details class="advanced" id="r-adv">
          <summary>Feinabstimmung <span class="muted">– nur ändern, wenn etwas nicht rund läuft</span></summary>
          <div class="row">
            ${field("r-target", "Ziel am Zähler", c.target_grid, "W", "Der Regler versucht, den Zähler auf diesem Wert zu halten. Ein kleiner Bezug (z. B. 20 W) verhindert, dass Akkustrom ins Netz fließt.")}
            ${field("r-start", "Laden ab Einspeisung", c.start_export, "W", "So viel Solarstrom muss ins Netz fließen, bevor das Laden startet. Der AC Pro lädt immer mit ca. 1050 W, darum lohnt es sich erst ab etwa 800 W.")}
          </div>
          <div class="row">
            ${field("r-stop", "Laden stoppen ab Bezug", c.stop_import, "W", "Zieht das Haus beim Laden mehr als diesen Wert aus dem Netz (oder leert das Hauptsystem dafür seinen Akku), hört das Laden auf.")}
            ${field("r-delay", "Wartezeit", c.delay_secs, "s", "So lange muss ein Zustand anhalten, bevor das Laden startet oder stoppt. Verhindert ständiges Ein- und Ausschalten bei Wolken.")}
          </div>
          ${field("r-int", "Regeltakt", c.interval_secs, "s", "Wie oft der Regler nachstellt. Schwanken Ihre beiden Systeme gegeneinander, erhöhen Sie auf 20–30 s.")}
          <div style="margin-top:12px"><button class="secondary small" id="r-defaults">Empfohlene Werte eintragen</button></div>
        </details>

        <h3 style="margin-top:20px">3. Einschalten</h3>
        <label class="checkbox"><input type="checkbox" id="r-en" ${c.enabled ? "checked" : ""}> Regler eingeschaltet</label>
        ${hint("Ausgeschaltet verändert der Regler nichts am Gerät. Die Werte bleiben gespeichert.")}
        <div id="r-check"></div>
        <div class="row" style="margin-top:14px"><button id="r-save">Speichern</button></div>
      </div>
      <div class="card">
        <h3>Was macht der Regler gerade?</h3>
        <div id="reg-status" class="muted">Wird geladen …</div>
      </div>
    </div>`;

  const v = id => document.getElementById(id).value;
  const form = () => ({
    enabled: document.getElementById("r-en").checked, sn: v("r-sn"), main_sn: v("r-main"),
    reserve: Number(v("r-res")), charge_until: Number(v("r-until")), max_out: Number(v("r-max")),
    target_grid: Number(v("r-target")), start_export: Number(v("r-start")), stop_import: Number(v("r-stop")),
    delay_secs: Number(v("r-delay")), interval_secs: Number(v("r-int")),
  });
  // Eingaben prüfen und verständlich erklären, was nicht passt
  const problems = f => {
    const p = [];
    if (f.enabled && !f.sn) p.push("Bitte zuerst einen Speicher auswählen.");
    if (f.sn && f.sn === f.main_sn) p.push("Geregelter Speicher und Hauptgerät dürfen nicht dasselbe Gerät sein.");
    if (f.reserve < 0 || f.reserve > 100 || f.charge_until < 0 || f.charge_until > 100) p.push("Ladestände müssen zwischen 0 und 100 % liegen.");
    if (f.charge_until <= f.reserve) p.push(`„Laden bis“ (${f.charge_until} %) muss über der Mindestreserve (${f.reserve} %) liegen, sonst gibt es nichts zum Abgeben.`);
    if (f.max_out <= 0) p.push("„Höchstens abgeben“ muss größer als 0 W sein.");
    if (f.interval_secs < 5) p.push("Der Regeltakt sollte mindestens 5 Sekunden betragen.");
    return p;
  };
  const showCheck = () => {
    const p = problems(form());
    document.getElementById("r-check").innerHTML = p.length ? `<div class="notice warn-box">${p.map(esc).join("<br>")}</div>` : "";
    return p;
  };
  $app.querySelectorAll(".card input, .card select").forEach(el => el.addEventListener("input", showCheck));
  showCheck();

  document.getElementById("r-defaults").onclick = () => {
    const map = { "r-res": "reserve", "r-until": "charge_until", "r-max": "max_out", "r-target": "target_grid", "r-start": "start_export", "r-stop": "stop_import", "r-delay": "delay_secs", "r-int": "interval_secs" };
    for (const [id, k] of Object.entries(map)) document.getElementById(id).value = REG_DEFAULTS[k];
    showCheck();
    toast("Empfohlene Werte eingetragen – zum Übernehmen „Speichern“ klicken");
  };
  document.getElementById("r-save").onclick = () => guarded(async () => {
    const p = showCheck();
    if (p.length) throw new Error(p[0]);
    await api("/regulator", { method: "POST", body: form() });
    toast("Regler gespeichert");
    setTimeout(drawStatus, 1500);
  });

  const drawStatus = async () => {
    const el = document.getElementById("reg-status");
    if (!el) { clearInterval(route._timer); return; }
    const { status: s, config: cfg } = await api("/regulator");
    const i = s.inputs || {};
    const mode = !s.running ? `<span class="act act-unknown">aus</span>`
      : s.waiting ? `<span class="act act-unknown">wartet</span>`
      : s.mode === "charge" ? `<span class="act act-charge">▲ lädt aus Überschuss</span>`
      : (i.batt_w ?? 0) < -10 ? `<span class="act act-discharge">▼ versorgt das Haus</span>`
      : `<span class="act act-idle">● bereit</span>`;
    el.innerHTML = `<div style="margin-bottom:8px">${mode}</div>
      <p class="say">${regulatorSentence(s, cfg)}</p>
      ${s.inputs ? `<dl class="kv">
        <dt>Ladestand</dt><dd>${fmtNum(i.soc, " %")}</dd>
        <dt title="positiv = lädt, negativ = gibt ab">Akku <span class="muted">(+ lädt / − gibt ab)</span></dt><dd>${fmtNum(i.batt_w, " W")}</dd>
        <dt title="positiv = Bezug aus dem Netz, negativ = Einspeisung">Zähler <span class="muted">(+ Bezug / − Einspeisung)</span></dt><dd>${fmtNum(i.grid_w, " W")}</dd>
        <dt title="So viel darf das Gerät gerade höchstens abgeben">Abgabe-Limit am Gerät</dt><dd>${fmtNum(i.limit_now, " W")}</dd>
        <dt title="Liegt die Reserve über dem Ladestand, lädt das Gerät">Backup-Reserve am Gerät</dt><dd>${fmtNum(i.reserve_now, " %")}</dd>
        <dt>Akku Hauptsystem</dt><dd>${fmtNum(i.main_batt_w, " W")}</dd>
        <dt>Zuletzt nachgestellt</dt><dd>${fmtTime(s.last_tick)}</dd></dl>` : ""}
      <h2 style="font-size:14px">Letzte Aktionen</h2>
      ${(s.history || []).length ? `<table>${s.history.map(([ts, t]) => `<tr><td style="white-space:nowrap">${fmtTime(ts)}</td><td>${esc(t)}</td></tr>`).join("")}</table>` : `<p class="muted">noch keine</p>`}`;
  };
  await drawStatus();
  route._timer = setInterval(() => guarded(drawStatus), 3000);
}

/** Zustand des Reglers als ganzer Satz. */
function regulatorSentence(s, c) {
  if (!c.enabled) return "Der Regler ist ausgeschaltet und verändert nichts am Gerät. Zum Starten unten „Regler eingeschaltet“ anhaken und speichern.";
  if (!c.sn) return "Es ist noch kein Speicher ausgewählt.";
  if (!s.running) return "Der Regler startet gleich …";
  if (s.waiting) return `Der Regler wartet: ${esc(s.waiting)}`;
  const i = s.inputs || {};
  const dry = cache.status.dry_run ? " (Testmodus: es wird nur protokolliert)" : "";
  if (s.mode === "charge") {
    return `Es fließt genug Solarstrom ins Netz, deshalb lädt der Speicher bis ${c.charge_until} %. Kommt ${c.delay_secs} s lang mehr als ${c.stop_import} W Bezug auf, hört er auf${dry}.`;
  }
  if (i.soc != null && i.soc <= c.reserve) {
    return `Der Ladestand (${fmtNum(i.soc, " %")}) hat die Mindestreserve von ${c.reserve} % erreicht. Der Speicher gibt nichts mehr ab und wartet, bis mindestens ${c.start_export} W Solarstrom ins Netz fließen${dry}.`;
  }
  return `Der Speicher gibt so viel ab, dass der Zähler etwa ${c.target_grid} W zeigt, höchstens ${c.max_out} W. Er lädt, sobald ${c.delay_secs} s lang mindestens ${c.start_export} W ins Netz fließen${dry}.`;
}

// ---------- Regeln ----------

// Einfache Regel-Vorlagen: Was möchte der Benutzer erreichen?
const RULE_PRESETS = {
  outlet: {
    title: "Steckdose bei niedrigem Ladestand ausschalten",
    text: "Schaltet einen AC-Ausgang ab, wenn der Akku leer wird, und wieder an, wenn er sich erholt hat. Gut für Verbraucher, die den Speicher nicht ganz leeren sollen.",
  },
  min: {
    title: "Entladegrenze für ein Gerät festhalten",
    text: "Der Speicher gibt unterhalb dieses Ladestands nichts mehr ab. Die Regel sendet den Wert so lange, bis das Gerät ihn übernommen hat.",
    cmd: "STREAM Entladegrenze", key: "cmsMinDsgSoc",
  },
  max: {
    title: "Ladegrenze für ein Gerät festhalten",
    text: "Der Speicher lädt höchstens bis zu diesem Ladestand. Schont den Akku, wenn er nicht ganz voll sein muss.",
    cmd: "STREAM Ladegrenze", key: "cmsMaxChgSoc",
  },
  expert: {
    title: "Eigene Regel (für Fortgeschrittene)",
    text: "Freie Auswahl von Befehl, Wert und zurückgelesenem Messwert.",
  },
};

/** Erkennt, ob eine gespeicherte Regel zu einer einfachen Vorlage passt. */
function presetOf(r) {
  const name = id => (cache.commands.find(c => c.id === id) || {}).name || "";
  if (r.kind === "keep" && name(r.command_id) === RULE_PRESETS.min.cmd && r.read_key === RULE_PRESETS.min.key) return "min";
  if (r.kind === "keep" && name(r.command_id) === RULE_PRESETS.max.cmd && r.read_key === RULE_PRESETS.max.key) return "max";
  const out = /^STREAM AC-Ausgang ([12])$/;
  const b = name(r.below_command_id).match(out), a = name(r.above_command_id).match(out);
  if (r.kind === "threshold" && b && a && b[1] === a[1] && r.below_value === "false" && r.above_value === "true") return "outlet";
  return "expert";
}

async function renderRules() {
  const rules = await api("/rules");
  const cmdName = id => cmdText((cache.commands.find(c => c.id === id) || {}).name) || "–";
  const devLabel = sn => { const d = cache.devices.find(x => x.sn === sn); return d ? devName(d) : sn; };
  const describe = r => {
    const p = presetOf(r);
    if (p === "outlet") {
      const n = cmdName(r.below_command_id).slice(-1);
      return `AC-Ausgang ${n} aus bei ≤ ${r.below} %, wieder an ab ≥ ${r.above} %`;
    }
    if (p === "min") return `Entladegrenze ${esc(r.value)} % festhalten`;
    if (p === "max") return `Ladegrenze ${esc(r.value)} % festhalten`;
    return r.kind === "keep"
      ? `„${esc(cmdName(r.command_id))}“ = ${esc(r.value)} halten${r.read_key ? ` (prüft ${esc(r.read_key)})` : ""}`
      : `≤ ${r.below ?? "–"} %: „${esc(cmdName(r.below_command_id))}“ = ${esc(r.below_value)} · ≥ ${r.above ?? "–"} %: „${esc(cmdName(r.above_command_id))}“ = ${esc(r.above_value)}`;
  };
  const STATE = {
    ok: ["übernommen", "ok", "Das Gerät meldet den gewünschten Wert zurück."],
    sent: ["gesendet", "", "Befehl ist raus, die Bestätigung vom Gerät steht noch aus."],
    rejected: ["nicht übernommen", "err", "Das Gerät hat den Wert nicht übernommen. Bei Nebengeräten überschreibt das EcoFlow-System eigene Grenzen oft. Die Regel versucht es nur noch stündlich."],
    below: ["unter der Schwelle", "", "Der Ladestand ist unter die untere Schwelle gefallen, der „aus“-Befehl wurde gesendet."],
    above: ["über der Schwelle", "", "Der Ladestand liegt über der oberen Schwelle, der „an“-Befehl gilt."],
    outside: ["wartet auf Zeitfenster", "", "Die Regel ist gerade außerhalb ihres Zeitfensters."],
  };
  const stateBadge = s => {
    const [t, cls, tip] = STATE[s] || [s || "noch nicht gelaufen", "", "Die Regel wurde noch nicht ausgewertet."];
    return `<span class="badge ${cls}" title="${esc(tip)}">${esc(t)}</span>`;
  };

  $app.innerHTML = `
    <div class="toolbar"><h1>Regeln</h1><span class="spacer"></span><button id="new-rule">+ Neue Regel</button></div>
    ${explain("regeln", "Wozu sind Regeln da?", `
      <p>Mit Regeln geben Sie <b>jedem Speicher eigene Einstellungen</b>, die die EcoFlow-App nur für das ganze System kennt. ecoflower-home prüft die Regeln laufend und sendet bei Bedarf Befehle.</p>
      <ul>
        <li><b>Wert festhalten</b> – z. B. „Küche soll nie unter 40 % entladen“. Ob das Gerät den Wert annimmt, sehen Sie in der Spalte <i>Status</i>.</li>
        <li><b>Steckdose schalten</b> – z. B. „AC-Ausgang aus bei 20 %, wieder an bei 30 %“.</li>
        <li>Mit einem <b>Zeitfenster</b> gilt eine Regel nur zu bestimmten Uhrzeiten, z. B. nachts von 22:00 bis 06:00.</li>
      </ul>
      <p>Fahren Sie mit der Maus über einen Status, um zu sehen, was er bedeutet.</p>`)}
    ${dryRunNotice("Jede Regel")}
    ${rules.length ? `<table><tr><th>Name</th><th>Gerät</th><th>Was die Regel tut</th><th>Wann</th><th>Status</th><th></th></tr>
    ${rules.map(r => `<tr>
      <td>${esc(r.name)} ${r.enabled ? "" : '<span class="badge" title="Regel ist ausgeschaltet und tut nichts">aus</span>'}</td>
      <td>${esc(devLabel(r.sn))}</td>
      <td>${describe(r)}</td>
      <td>${r.window_start && r.window_end ? esc(r.window_start + "–" + r.window_end + " Uhr") : "immer"}</td>
      <td>${r.enabled ? stateBadge(r.last_state) : "–"}</td>
      <td style="white-space:nowrap"><button class="secondary small" data-edit="${r.id}">Bearbeiten</button> <button class="danger small" data-del="${r.id}" title="Regel löschen">✕</button></td>
    </tr>`).join("")}</table>`
    : `<div class="card empty"><b>Noch keine Regeln.</b><div class="muted">Klicken Sie auf „+ Neue Regel“ und wählen Sie, was Sie erreichen möchten.</div></div>`}
    <div id="editor"></div>`;

  document.getElementById("new-rule").onclick = () => rulePicker();
  $app.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => {
    const r = rules.find(x => x.id == b.dataset.edit);
    ruleEditor(r, presetOf(r));
  });
  $app.querySelectorAll("[data-del]").forEach(b => b.onclick = () => guarded(async () => {
    const r = rules.find(x => x.id == b.dataset.del);
    if (!confirm(`Regel „${r.name}“ löschen?`)) return;
    await api("/rules/" + b.dataset.del, { method: "DELETE" });
    route();
  }));
}

/** Schritt 1 einer neuen Regel: Was möchten Sie erreichen? */
function rulePicker() {
  const el = document.getElementById("editor");
  el.innerHTML = `<div class="card" style="margin-top:20px">
    <h3>Neue Regel: Was möchten Sie erreichen?</h3>
    <div class="presets">${Object.entries(RULE_PRESETS).map(([k, p]) => `
      <button class="preset ${k === "expert" ? "expert" : ""}" data-preset="${k}"><b>${p.title}</b><span>${p.text}</span></button>`).join("")}
    </div>
    <div class="row" style="margin-top:12px"><button class="secondary" id="r-cancel">Abbrechen</button></div></div>`;
  el.querySelectorAll("[data-preset]").forEach(b => b.onclick = () => ruleEditor({ enabled: true }, b.dataset.preset));
  document.getElementById("r-cancel").onclick = () => (el.innerHTML = "");
  el.scrollIntoView({ behavior: "smooth" });
}

function ruleEditor(r, preset) {
  const P = RULE_PRESETS[preset];
  const opts = (sel) => `<option value="">–</option>` + cache.commands.map(c => `<option value="${c.id}" ${c.id === sel ? "selected" : ""}>${esc(cmdText(c.name))}</option>`).join("");
  const devOpts = cache.devices.map(d => `<option value="${esc(d.sn)}" ${d.sn === r.sn ? "selected" : ""}>${esc(devName(d))}${d.role === "SLAVE" ? " (Neben)" : d.role === "MASTER" ? " (Haupt)" : ""}</option>`).join("");
  const outletNo = preset === "outlet" && r.below_command_id ? ((cache.commands.find(c => c.id === r.below_command_id) || {}).name || "").slice(-1) : "1";
  const el = document.getElementById("editor");

  let body = "";
  if (preset === "outlet") {
    body = `<div class="row">
        <div><label>Welcher Ausgang?</label><select id="p-out">
          <option value="1" ${outletNo === "1" ? "selected" : ""}>AC-Ausgang 1</option>
          <option value="2" ${outletNo === "2" ? "selected" : ""}>AC-Ausgang 2</option></select>
          ${hint("Die Nummer steht auch auf der Gerätekarte in der Übersicht.")}</div>
        <div><label>Ausschalten bei Ladestand ≤</label><div class="unit-input"><input id="p-below" type="number" min="0" max="100" value="${r.below ?? 20}"><span>%</span></div>
          ${hint("Fällt der Akku auf diesen Wert, wird der Ausgang abgeschaltet.")}</div>
        <div><label>Wieder einschalten ab ≥</label><div class="unit-input"><input id="p-above" type="number" min="0" max="100" value="${r.above ?? 30}"><span>%</span></div>
          ${hint("Erst wenn der Akku wieder so voll ist, geht der Ausgang an. Der Abstand verhindert ständiges Hin- und Herschalten.")}</div>
      </div>`;
  } else if (preset === "min" || preset === "max") {
    body = `<div class="row"><div><label>${preset === "min" ? "Entladegrenze" : "Ladegrenze"}</label>
        <div class="unit-input"><input id="p-val" type="number" min="0" max="100" value="${esc(r.value || (preset === "min" ? "20" : "90"))}"><span>%</span></div>
        ${hint(preset === "min" ? "Unter diesem Ladestand gibt der Speicher keinen Strom mehr ab." : "Über diesen Ladestand hinaus wird nicht geladen.")}</div></div>
      <div class="notice">Ob ein <b>Nebengerät</b> eine eigene Grenze annimmt, entscheidet die EcoFlow-Firmware. Steht nach dem Speichern beim Status „nicht übernommen“,
        überschreibt das System den Wert. Dann hilft stattdessen die Regel „Steckdose bei niedrigem Ladestand ausschalten“ oder ein eigenes EcoFlow-System für den Speicher.</div>`;
  } else {
    body = `
    <div class="row"><div><label>Typ</label><select id="r-kind">
        <option value="keep" ${r.kind !== "threshold" ? "selected" : ""}>Wert halten</option>
        <option value="threshold" ${r.kind === "threshold" ? "selected" : ""}>Schwellwert auf Ladestand</option></select></div></div>
    <div id="r-keep">
      ${hint("Sendet den Befehl, bis der zurückgelesene Wert dem Sollwert entspricht. Meldet, wenn das Gerät den Wert nicht übernimmt.")}
      <div class="row">
        <div><label>Befehl</label><select id="r-cmd">${opts(r.command_id)}</select><div class="hint" id="r-cmd-hint"></div></div>
        <div><label>Sollwert</label><input id="r-val" value="${esc(r.value)}" placeholder="20">${hint("Zahl, oder true/false für an/aus.")}</div>
        <div><label>Zum Prüfen zurücklesen (Messwert)</label><input id="r-read" value="${esc(r.read_key)}" placeholder="cmsMinDsgSoc">
          ${hint("Name des Messwerts aus der Geräteseite, z. B. cmsMinDsgSoc. Leer = nicht prüfen, nur einmal senden.")}</div>
      </div>
    </div>
    <div id="r-thr">
      ${hint("Schaltet einmal, wenn der Ladestand die untere Schwelle erreicht, und erst wieder, wenn er die obere erreicht. Außerhalb des Zeitfensters wird der „oberhalb“-Befehl wiederhergestellt.")}
      <div class="row">
        <div><label>Ladestand ≤ (%)</label><input id="r-below" type="number" value="${r.below ?? ""}"></div>
        <div><label>dann Befehl</label><select id="r-bcmd">${opts(r.below_command_id)}</select></div>
        <div><label>mit Wert</label><input id="r-bval" value="${esc(r.below_value)}" placeholder="false"></div>
      </div>
      <div class="row">
        <div><label>Ladestand ≥ (%)</label><input id="r-above" type="number" value="${r.above ?? ""}"></div>
        <div><label>dann Befehl</label><select id="r-acmd">${opts(r.above_command_id)}</select></div>
        <div><label>mit Wert</label><input id="r-aval" value="${esc(r.above_value)}" placeholder="true"></div>
      </div>
    </div>`;
  }

  el.innerHTML = `<div class="card" style="margin-top:20px">
    <h3>${r.id ? "Regel bearbeiten" : "Neue Regel"}: ${P.title}</h3>
    ${r.id ? "" : `<div class="muted">${P.text}</div>`}
    <div class="row">
      <div><label>Für welchen Speicher?</label><select id="r-sn">${devOpts}</select></div>
      <div><label>Name <span class="muted">(leer = automatisch)</span></label><input id="r-name" value="${esc(r.name)}" placeholder="wird automatisch vergeben"></div>
    </div>
    ${body}
    <details class="advanced" ${r.window_start ? "open" : ""}>
      <summary>Nur zu bestimmten Uhrzeiten <span class="muted">– optional</span></summary>
      <div class="row">
        <div><label>von</label><input id="r-ws" type="time" value="${esc(r.window_start)}"></div>
        <div><label>bis</label><input id="r-we" type="time" value="${esc(r.window_end)}"></div>
      </div>
      ${hint("Leer lassen = Regel gilt immer. Über Mitternacht geht auch, z. B. 22:00 bis 06:00.")}
    </details>
    <label class="checkbox" style="margin-top:12px"><input type="checkbox" id="r-en" ${r.enabled !== false ? "checked" : ""}> Regel eingeschaltet</label>
    <div class="row" style="margin-top:16px"><button id="r-save">Speichern</button><button class="secondary" id="r-cancel">Abbrechen</button></div>
  </div>`;

  const v = id => document.getElementById(id).value;
  const num = id => (v(id) === "" ? null : Number(v(id)));
  if (preset === "expert") {
    const toggle = () => {
      const k = v("r-kind");
      document.getElementById("r-keep").style.display = k === "keep" ? "" : "none";
      document.getElementById("r-thr").style.display = k === "threshold" ? "" : "none";
    };
    const cmdHint = () => {
      const c = cache.commands.find(x => x.id == v("r-cmd"));
      document.getElementById("r-cmd-hint").textContent = c ? cmdText(c.description) : "";
    };
    document.getElementById("r-kind").onchange = toggle;
    document.getElementById("r-cmd").onchange = cmdHint;
    toggle(); cmdHint();
  }
  document.getElementById("r-cancel").onclick = () => (el.innerHTML = "");
  document.getElementById("r-save").onclick = () => guarded(async () => {
    const sn = v("r-sn");
    if (!sn) throw new Error("Bitte einen Speicher auswählen");
    const dev = devName(cache.devices.find(d => d.sn === sn) || { sn });
    const ws = v("r-ws"), we = v("r-we");
    if (!!ws !== !!we) throw new Error("Für ein Zeitfenster bitte „von“ und „bis“ ausfüllen – oder beide leer lassen");
    const body = { id: r.id || 0, sn, enabled: document.getElementById("r-en").checked, window_start: ws, window_end: we };
    const need = name => {
      const c = cmdByName(name);
      if (!c) throw new Error(`Befehlsvorlage „${name}“ fehlt. Bitte unter Menü → Befehle wieder anlegen.`);
      return c.id;
    };
    if (preset === "outlet") {
      const n = v("p-out"), below = num("p-below"), above = num("p-above");
      if (below == null || above == null) throw new Error("Bitte beide Ladestände eintragen");
      if (above <= below) throw new Error(`„Wieder einschalten ab“ (${above} %) muss größer sein als „Ausschalten bei“ (${below} %)`);
      const id = need(`STREAM AC-Ausgang ${n}`);
      Object.assign(body, { kind: "threshold", name: v("r-name") || `${dev}: Ausgang ${n} aus bei ${below} %`,
        below, below_command_id: id, below_value: "false", above, above_command_id: id, above_value: "true" });
    } else if (preset === "min" || preset === "max") {
      const val = num("p-val");
      if (val == null || val < 0 || val > 100) throw new Error("Bitte einen Ladestand zwischen 0 und 100 % eintragen");
      Object.assign(body, { kind: "keep", name: v("r-name") || `${dev}: ${preset === "min" ? "Entladegrenze" : "Ladegrenze"} ${val} %`,
        command_id: need(P.cmd), value: String(val), read_key: P.key });
    } else {
      if (!v("r-name")) throw new Error("Bitte einen Namen eingeben");
      Object.assign(body, { kind: v("r-kind"), name: v("r-name"),
        command_id: num("r-cmd"), value: v("r-val"), read_key: v("r-read"),
        below: num("r-below"), below_command_id: num("r-bcmd"), below_value: v("r-bval"),
        above: num("r-above"), above_command_id: num("r-acmd"), above_value: v("r-aval") });
    }
    await api("/rules", { method: "POST", body });
    toast(cache.status.dry_run ? "Regel gespeichert – Testmodus: es wird nur protokolliert" : "Regel gespeichert – sie wird beim nächsten Durchlauf geprüft");
    route();
  });
  el.scrollIntoView({ behavior: "smooth" });
}

// ---------- Befehle ----------

async function renderCommands() {
  const cmds = cache.commands;
  $app.innerHTML = `
    <div class="toolbar"><h1>Befehlsvorlagen</h1><span class="spacer"></span><button id="new-cmd">Neue Vorlage</button></div>
    ${explain("befehle", "Brauche ich diese Seite?", `<p>Normalerweise <b>nicht</b>. Die Vorlagen für Entladegrenze, Ladegrenze, Backup-Reserve, AC-Ausgänge und Einspeiselimit sind schon angelegt und werden von Regeln, Regler und „Einstellung ändern“ benutzt.
      Ändern oder löschen Sie sie nur, wenn Sie wissen, was Sie tun – Regeln, die eine gelöschte Vorlage nutzen, funktionieren sonst nicht mehr.</p>
      <p>Platzhalter in einer Vorlage: <span class="mono">{{sn}}</span> = Seriennummer, <span class="mono">{{value}}</span> = Wert (Zahl, true/false oder Text).</p>`, false)}
    <table><tr><th>Name</th><th>Vorlage</th><th></th></tr>
    ${cmds.map(c => `<tr><td>${esc(cmdText(c.name))}<div class="muted">${esc(cmdText(c.description))}</div></td><td class="mono">${esc(c.template)}</td>
      <td style="white-space:nowrap"><button class="secondary" data-edit="${c.id}">Bearbeiten</button> <button class="danger" data-del="${c.id}">✕</button></td></tr>`).join("")}
    </table><div id="editor"></div>`;
  const edit = c => {
    document.getElementById("editor").innerHTML = `<div class="card" style="margin-top:20px">
      <label>Name</label><input id="c-name" value="${esc(c.name)}">
      <label>Beschreibung</label><input id="c-desc" value="${esc(c.description)}">
      <label>Vorlage (JSON)</label><textarea id="c-tpl">${esc(c.template)}</textarea>
      <div class="row" style="margin-top:12px"><button id="c-save">Speichern</button></div></div>`;
    document.getElementById("c-save").onclick = () => guarded(async () => {
      await api("/commands", { method: "POST", body: { id: c.id || 0, name: document.getElementById("c-name").value,
        description: document.getElementById("c-desc").value, template: document.getElementById("c-tpl").value } });
      toast("Gespeichert");
      route();
    });
  };
  document.getElementById("new-cmd").onclick = () => edit({ name: "", description: "",
    template: '{"sn":"{{sn}}","cmdId":17,"cmdFunc":254,"dirDest":1,"dirSrc":1,"dest":2,"needAck":true,"params":{"cfgXyz":{{value}}}}' });
  $app.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => edit(cmds.find(c => c.id == b.dataset.edit)));
  $app.querySelectorAll("[data-del]").forEach(b => b.onclick = () => guarded(async () => {
    if (!confirm("Vorlage löschen?")) return;
    await api("/commands/" + b.dataset.del, { method: "DELETE" });
    route();
  }));
}

// ---------- Ereignisse ----------

async function renderEvents() {
  const events = await api("/events?limit=500");
  $app.innerHTML = `<h1>Ereignisse</h1>
    ${hint("Hier steht alles, was ecoflower-home getan hat oder im Testmodus getan hätte: gesendete Befehle, Regeln, Regler und Fehler. Gelb = Warnung, Rot = Fehler. Die neuesten Einträge stehen oben.")}
    <div style="margin-top:12px">${eventsTable(events)}</div>`;
}

// ---------- Update ----------

function renderUpdate(u) {
  const el = document.getElementById("upd");
  if (!el) return;
  let html = `<dl class="kv"><dt>Installiert</dt><dd>${esc(u.current)}</dd>
    <dt>Neueste Version</dt><dd>${u.latest ? `<a href="${esc(u.url)}" target="_blank" style="color:var(--accent)">${esc(u.latest)}</a>` : "–"}</dd>
    <dt>Zuletzt geprüft</dt><dd>${fmtTime(u.checked_at)}</dd></dl>`;
  if (u.error) html += `<div class="notice">Prüfung fehlgeschlagen: ${esc(u.error)}</div>`;
  if (u.available && u.blocked) html += `<div class="notice">Update verfügbar, aber nicht automatisch installierbar: ${esc(u.blocked)}</div>`;
  if (u.available && u.notes) html += `<details style="margin-top:10px"><summary>Was ist neu?</summary><pre>${esc(u.notes)}</pre></details>`;
  html += `<div class="row" style="margin-top:12px">
    <button class="secondary" id="upd-check">Nach Updates suchen</button>
    ${u.available && !u.blocked ? `<button id="upd-install">Update auf ${esc(u.latest)} installieren</button>` : ""}</div>`;
  if (!u.available && u.latest && !u.error) html += `<div class="muted" style="margin-top:8px">Sie verwenden die neueste Version.</div>`;
  el.innerHTML = html;
  document.getElementById("upd-check").onclick = () => guarded(async () => {
    el.querySelector("#upd-check").disabled = true;
    renderUpdate(await api("/update/check", { method: "POST" }));
    await loadBase();
  });
  const inst = document.getElementById("upd-install");
  if (inst) inst.onclick = () => guarded(async () => {
    if (!confirm(`Update auf Version ${u.latest} installieren? Das Programm startet danach neu.`)) return;
    inst.disabled = true;
    inst.textContent = "Wird heruntergeladen …";
    const r = await api("/update/install", { method: "POST" });
    inst.textContent = "Neustart …";
    // Warten, bis die neue Version antwortet
    for (let i = 0; i < 60; i++) {
      await new Promise(res => setTimeout(res, 2000));
      try {
        const st = await api("/status");
        if (st.version === r.version) { toast(`Update auf ${r.version} abgeschlossen`); location.reload(); return; }
      } catch { /* startet noch */ }
    }
    toast("Neustart dauert ungewöhnlich lange – bitte Seite neu laden", true);
  });
}

// ---------- Einstellungen ----------

async function renderSettings() {
  const s = await api("/settings");
  $app.innerHTML = `<h1>Einstellungen</h1>
    <div class="card" style="margin-bottom:16px">
      <h3>Sprache / Language</h3>
      <select id="s-lang">
        ${[["auto", "Automatisch (Browser)"], ["de", "Deutsch"], ["en", "English"]].map(([v, t]) => `<option value="${v}" ${v === s.language ? "selected" : ""}>${t}</option>`).join("")}
      </select>
      ${hint("Gilt auch für neue Einträge im Ereignisprotokoll.")}
    </div>
    <div class="card">
      <h3>EcoFlow-API</h3>
      <div class="muted">Zugangsdaten von <a href="https://developer-eu.ecoflow.com/" target="_blank" style="color:var(--accent)">developer-eu.ecoflow.com</a> (Access Key / Secret Key).</div>
      <label>Access Key</label><input id="s-ak" value="${esc(s.access_key)}">
      <label>Secret Key ${s.secret_key_set ? '<span class="badge ok">gespeichert</span>' : ""}</label>
      <input id="s-sk" type="password" placeholder="${s.secret_key_set ? "unverändert lassen" : ""}">
      <label>API-Adresse</label><select id="s-url">
        ${["https://api-e.ecoflow.com", "https://api.ecoflow.com", "https://api-a.ecoflow.com"].map(u => `<option ${u === s.api_url ? "selected" : ""}>${u}</option>`).join("")}
      </select>
      <div class="row">
        <div><label>Abfrage-Intervall (Sekunden, min. 10)</label><input id="s-poll" type="number" value="${s.poll_seconds}"></div>
        <div><label>Verlauf aufbewahren (Tage)</label><input id="s-ret" type="number" value="${s.retention_days}"></div>
      </div>
      <label class="checkbox" style="margin-top:14px"><input type="checkbox" id="s-mqtt" ${s.mqtt_enabled ? "checked" : ""}>
        Live-Daten über MQTT empfangen (nötig für den Ladestand der einzelnen Speicher)</label>
      <label class="checkbox" style="margin-top:8px"><input type="checkbox" id="s-dry" ${s.dry_run ? "checked" : ""}>
        Testmodus – Regeln protokollieren nur und senden keine Befehle</label>
      ${hint("Empfohlen, bis Sie im Ereignisprotokoll gesehen haben, dass Regeln und Regler das Richtige tun würden. Schalter auf den Gerätekarten und „Einstellung ändern“ wirken immer sofort.")}
      <div class="row" style="margin-top:16px"><button id="s-save">Speichern</button></div>
    </div>

    <div class="card" style="margin-top:16px">
      <h3>Stromzähler (Shelly 3EM / Pro 3EM)</h3>
      <div class="muted">Wird direkt im Heimnetz abgefragt – schneller als über die EcoFlow-Cloud. Generation (Shelly 3EM bzw. Pro 3EM) wird automatisch erkannt. Benutzer ist „admin“; einen anderen Benutzer beim Shelly 3EM als <span class="mono">benutzer:passwort</span> eintragen.</div>
      <div class="row">
        <div><label>IP-Adresse oder Name (leer = aus)</label><input id="m-host" value="${esc(s.shelly_host)}" placeholder="192.168.1.50"></div>
        <div><label>Passwort ${s.shelly_password_set ? '<span class="badge ok">gespeichert</span>' : '<span class="muted">(nur falls im Shelly eingeschaltet)</span>'}</label>
          <input id="m-pw" type="password" placeholder="${s.shelly_password_set ? "unverändert lassen" : "kein Passwort"}"></div>
        <div><label>Abfrage alle (Sekunden)</label><input id="m-int" type="number" min="1" max="60" value="${s.shelly_interval}"></div>
      </div>
      ${s.shelly_password_set ? `<label class="checkbox" style="margin-top:8px"><input type="checkbox" id="m-pw-del"> gespeichertes Passwort löschen</label>` : ""}
      <div class="row" style="margin-top:12px">
        <button class="secondary" id="m-test">Verbindung testen</button>
        <button id="m-save">Speichern</button>
      </div>
      <div id="m-result" style="margin-top:10px"></div>
    </div>

    <div class="card" style="margin-top:16px">
      <h3>Update</h3>
      <div id="upd">Wird geladen …</div>
    </div>

    <div class="card" style="margin-top:16px">
      <h3>Daten-Download zur Fehlersuche</h3>
      <div class="muted">Eine JSON-Datei mit allen Geräten, Messwerten, den letzten MQTT-Nachrichten, Regeln, Befehlen, dem Verlauf der letzten 24 Stunden und den letzten 500 Ereignissen. Secret Key und Passwörter sind nicht enthalten, der Access Key nur gekürzt.</div>
      <div style="margin-top:12px"><a class="btn" href="/api/export" download style="display:inline-block;text-decoration:none">Daten herunterladen</a></div>
    </div>`;
  renderUpdate(await api("/update"));

  document.getElementById("s-lang").onchange = e => guarded(async () => {
    await api("/language", { method: "POST", body: { language: e.target.value } });
    location.reload();
  });
  document.getElementById("m-test").onclick = () => guarded(async () => {
    const out = document.getElementById("m-result");
    out.innerHTML = `<span class="muted">Verbinde …</span>`;
    try {
      const r = await api("/meter/test", { method: "POST", body: { host: document.getElementById("m-host").value, password: document.getElementById("m-pw").value } });
      out.innerHTML = `<span class="badge ok">Verbindung ok</span> ${esc(r.model || "")} · aktuell <b>${fmtNum(r.power_w, " W")}</b>` +
        (r.phases?.length ? ` <span class="muted">(${r.phases.map((v, i) => `L${i + 1}: ${fmtNum(v, " W")}`).join(", ")})</span>` : "");
    } catch (e) {
      out.innerHTML = `<span class="badge err">Fehler</span> ${esc(e.message)}`;
    }
  });
  document.getElementById("m-save").onclick = () => guarded(async () => {
    const del = document.getElementById("m-pw-del");
    await api("/settings", { method: "POST", body: {
      shelly_host: document.getElementById("m-host").value,
      shelly_password: del && del.checked ? "-" : document.getElementById("m-pw").value,
      shelly_interval: Number(document.getElementById("m-int").value) || 2,
    }});
    toast("Stromzähler gespeichert");
    route();
  });
  document.getElementById("s-save").onclick = () => guarded(async () => {
    await api("/settings", { method: "POST", body: {
      access_key: document.getElementById("s-ak").value,
      secret_key: document.getElementById("s-sk").value,
      api_url: document.getElementById("s-url").value,
      poll_seconds: Number(document.getElementById("s-poll").value),
      retention_days: Number(document.getElementById("s-ret").value),
      dry_run: document.getElementById("s-dry").checked,
      mqtt_enabled: document.getElementById("s-mqtt").checked,
    }});
    toast("Gespeichert");
    route();
  });
}

route();
