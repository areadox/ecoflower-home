# ecoflower-home

[🇩🇪 Deutsch](README.md) · 🇬🇧 English

Linux server application in Rust with a web interface and SQLite database for managing **EcoFlow STREAM batteries** (Ultra, Ultra X, Pro, AC Pro …) via the official EcoFlow IoT API.

Goal: **give each battery its own rules**, e.g. its own discharge limit per device. The EcoFlow app only knows system-wide settings.

> ⚠️ **Important:** Whether a secondary device in a STREAM group accepts its own discharge limit, or whether the system overwrites it again, is decided by the EcoFlow firmware. ecoflower-home checks this automatically: after every command the program reads the value back and reports **“nicht übernommen”** (not accepted) if the device does not take it. For this case there are the threshold rules (e.g. switching off the AC output of a battery at X %).

Labels of the web interface are given here with their German names, followed by a translation where needed.

## Features

- **Device management:** fetch all devices of the EcoFlow account, assign display names, switch polling on and off per device, detect main and secondary devices
- **System view:** the overview is grouped by EcoFlow systems. Each system has system values (total state of charge, solar, grid, house consumption, battery power, operating mode, limits, backup reserve) and its devices below, main device first. Devices are assigned automatically via the `systemGroupId` reported by EcoFlow (MQTT) or by hand; systems can be renamed.
- **AC outputs:** power of both sockets per device (`offgrid1/2ActivePower`) and an **on/off switch** directly on the device card (`cfgRelay2Onoff` = output 1, `cfgRelay3Onoff` = output 2; switching off asks for confirmation)
- **Per battery:** state of charge, **current state (charging / discharging / standby with power)**, AC power and AC outputs
- **Live data via MQTT:** for STREAM, EcoFlow's HTTP interface returns only a few system values. The state of charge of the individual batteries and their role (main/secondary) come via the MQTT broker of the open API. ecoflower-home connects to it automatically.
- **Charts** (separate page): state of charge and battery power (charging/discharging) of all batteries as well as the electricity meter over 6 hours to 30 days, with tooltip on hover, batteries can be shown/hidden, plus an **energy balance** (charged/discharged per battery, import/export at the meter in kWh). Battery power per battery is recorded from version 0.0.11.
- **History per device:** state of charge and reported discharge limit of the last 24 hours on the device page (stored in SQLite, retention adjustable)
- **Easy to use, with hints** (from 0.0.12): every page explains at the top, in a collapsible box, what it is for; every input field has a short hint. You create new rules from templates (“Steckdose bei niedrigem Ladestand ausschalten” (switch off socket at low charge), “Entladegrenze festhalten” (hold discharge limit), “Ladegrenze festhalten” (hold charge limit)); free-form rules are still available under “Eigene Regel” (custom rule). The controller is divided into three steps, rarely needed values are under “Feinabstimmung” (fine-tuning), unsuitable entries are explained before saving, and the status says in one sentence what the controller is doing. On the device page, “Befehl senden” (send command) is now called “Einstellung ändern” (change setting) and offers suitable inputs (on/off, %, W); raw commands are under “für Fortgeschrittene” (for advanced users). As long as setup is not finished, the overview shows the “Erste Schritte” (first steps).
- **Navigation:** overview and charts directly, everything else (controller, rules, commands, events, settings) in the menu
- **All readings (quotas)** of a device are searchable, e.g. to find out which values a device provides
- **Send commands:** via templates (discharge limit, charge limit, backup reserve, AC outputs) or as raw JSON
- **Rules per device:**
  - **Hold value** (*Wert halten*): sends a command until the device reports the target value back, e.g. “Kitchen: discharge limit 40 %”. If the value is not accepted, a warning appears and the program only retries hourly.
  - **Threshold** (*Schwellwert*): switches when a state of charge is reached, with hysteresis, e.g. “AC output off at ≤ 20 %, on again at ≥ 30 %”
  - optionally with a **time window** (also across midnight, e.g. 22:00–06:00)
- **Controller for a single battery** (e.g. AC Pro in its own system without a meter): measures with the Shelly, delivers exactly as much as the house needs above a minimum reserve, and only charges from surplus – stops charging as soon as grid power or power from the main system would be needed (see below)
- **Test mode** (default): rules only log what they would do and send nothing
- **Electricity meter Shelly 3EM (Gen1) and Shelly Pro 3EM (Gen2):** the generation is detected automatically, polled directly on the home network (IP address and optional password in the settings, with connection test), live display of import/export and phases in the overview, history in the database
- **Event log** of all actions and errors
- **One-click updates** in the web interface (GitHub release, with checksum verification)
- **Data download** for troubleshooting (all values, latest MQTT messages, rules, events – without the secret key)
- Optional **password protection** (HTTP Basic Auth)

## Requirements

1. A developer account at **[developer-eu.ecoflow.com](https://developer-eu.ecoflow.com/)**. Create an **access key** and a **secret key** there. Activation may take a few days.
2. The devices must be registered in the same EcoFlow account.

## Installation

### Option A: Docker (recommended)

```bash
git clone https://github.com/areadox/ecoflower-home.git
cd ecoflower-home
# Change WEB_PASSWORD in docker-compose.yml!
docker compose up -d --build
```

The interface is then available at `http://<server>:8080`. The database is in `./data/`.

**With Podman instead of Docker:** the old `docker-compose` 1.29 (Python) no longer runs under Python 3.12 (error `No module named 'distutils'`). Use `podman-compose` instead:

```bash
sudo apt install podman-compose
podman-compose up -d --build
```

So that the container starts again after a server reboot, also run `sudo systemctl enable --now podman-restart.service` once.

**In an LXC container (e.g. Proxmox)** `/dev/net/tun` is often missing. The build then fails with `slirp4netns failed: open("/dev/net/tun")`. In this case it is easiest to use option B (ready-made binary with systemd).

Behind a reverse proxy (Zoraxy, Caddy, nginx …) simply forward to port 8080.

### Option B: Ready-made binary (recommended for updates via the web interface)

Download from the [release](https://github.com/areadox/ecoflower-home/releases):

- `ecoflower-home-linux-x86_64` for PCs and servers
- `ecoflower-home-linux-aarch64` for ARM64, e.g. Raspberry Pi 4/5 with a 64-bit OS

Both run on any Linux with glibc ≥ 2.28 (Debian 10+, Ubuntu 20.04+).

```bash
sudo useradd --system --home /opt/ecoflower-home --create-home ecoflower
sudo -u ecoflower wget -O /opt/ecoflower-home/ecoflower-home \
  https://github.com/areadox/ecoflower-home/releases/latest/download/ecoflower-home-linux-x86_64
sudo chmod 755 /opt/ecoflower-home/ecoflower-home
sudo cp ecoflower-home.service /etc/systemd/system/   # adjust WEB_PASSWORD first
sudo systemctl daemon-reload
sudo systemctl enable --now ecoflower-home
```

#### Updates via the web interface

Under **Einstellungen → Update** (settings) ecoflower-home checks whether there is a new version on GitHub. This also happens automatically every 6 hours; a notice then appears at the top right. Clicking “Update installieren” (install update) downloads the matching file, verifies the SHA-256 checksum, replaces the binary and restarts the program. The previous version remains in the same folder as `ecoflower-home.alt`.

For this, the service user must be allowed to write to the folder containing the binary. That is the case with the installation above (`/opt/ecoflower-home`, owned by `ecoflower`). **Moving an older installation** from `/usr/local/bin`:

```bash
sudo systemctl stop ecoflower-home
sudo mkdir -p /opt/ecoflower-home/data
sudo mv /usr/local/bin/ecoflower-home /opt/ecoflower-home/
sudo cp /var/lib/ecoflower-home/ecoflower.db* /opt/ecoflower-home/data/ 2>/dev/null
sudo chown -R ecoflower: /opt/ecoflower-home
sudo cp ecoflower-home.service /etc/systemd/system/   # enter WEB_PASSWORD again
sudo systemctl daemon-reload
sudo systemctl start ecoflower-home
```

In Docker/Podman containers self-updating is disabled; rebuild the image there.

### Option C: Build it yourself

```bash
cargo build --release
./target/release/ecoflower-home
```

## Configuration

Via environment variables:

| Variable        | Default               | Meaning                                           |
|-----------------|-----------------------|---------------------------------------------------|
| `DATABASE_PATH` | `data/ecoflower.db`   | path to the SQLite database                       |
| `BIND`          | `0.0.0.0:8080`        | address and port of the web interface             |
| `WEB_USER`      | `admin`               | user name for the login                           |
| `WEB_PASSWORD`  | *(empty = no protection)* | password for the login                        |
| `TZ`            | system time           | time zone for the time windows of the rules       |
| `RUST_LOG`      | `info`                | log level (`debug` for more details)              |

Everything else is configured in the web interface under **Einstellungen** (settings): API credentials, API region (Europe: `api-e.ecoflow.com`), polling interval, retention period, MQTT live data and test mode.

For MQTT the server needs an outgoing connection to the EcoFlow broker (port 8883, TLS). The program obtains the credentials for it via the API itself. The badge “MQTT verbunden” (MQTT connected) at the top right shows whether the connection is up.

## First steps

1. Under **Einstellungen**, enter the access key and secret key and save.
2. In the **Übersicht** (overview), click “Geräte von EcoFlow abrufen” (fetch devices from EcoFlow).
3. Open a device and look at the **Messwerte** (readings). Of particular interest are `cmsMinDsgSoc` (discharge limit), `cmsMaxChgSoc` (charge limit), `backupReverseSoc`, `bmsBattSoc`/`soc` (state of charge) and `distributedDeviceStatus` (MASTER/SLAVE).
4. **Test whether a secondary device accepts its own limits:** on the secondary device, under “Befehl senden” (send command), send the command “STREAM Entladegrenze” (discharge limit) with e.g. `30`, wait about 30 seconds and then click “Jetzt abfragen” (poll now). Check whether `cmsMinDsgSoc` shows 30 on the secondary device and whether the values on the main device have changed as well.
5. Depending on the result, create a “Wert halten” (hold value) or a “Schwellwert” (threshold) rule under **Regeln** (rules).
6. Only when everything is right, **switch off test mode** under **Einstellungen**.

## What the EcoFlow API provides for STREAM

Findings from operation with Ultra X (main device), Ultra and two AC Pro:

- **HTTP** (`quota/all`) returns only 15 values per device. Almost all of them are **system values** that only the main device reports sensibly (`cmsBattSoc`, `powGetPvSum`, `powGetSysGrid`, `powGetSysLoad`, `powGetBpCms`). Secondary devices report 0 there. **Per device** there are only `gridConnectionPower` and the AC outputs `relay2Onoff`/`relay3Onoff`.
- **Main or secondary device:** without MQTT, detected by the fact that only the main device reports a `cmsBattSoc` above 0
- **State of charge per battery** (`bmsBattSoc`/`soc`) is only available via **MQTT**
- **System membership** (`systemGroupId`) and role come via MQTT. For secondary devices `distributedDeviceStatus` is often `ELECTION`; `seriesConnectDeviceStatus` (`MASTER`/`SLAVE`) is reliable.
- **Single system without a meter** (e.g. one AC Pro on its own): if the backup reserve is above the state of charge, the device charges at full power (`powSysAcInMax`, approx. 1050 W for the AC Pro) **from the grid** up to the reserve. Without a meter it assumes a fixed value for house consumption (`emsSetRatedPower`, e.g. 600 W).
- **Backup reserve, limits and operating mode** apply per EcoFlow system. A battery that needs its own values must be put in its own system in the EcoFlow app. A smart meter (e.g. Shelly 3EM) can only be assigned to one system.
- **State per battery** (charging/discharging/standby) from the **energy balance** of the MQTT values (every ~2 s): battery = solar (`powGetPv`…`powGetPv4`) − grid connection (`gridConnectionPower`, positive = output to the house) − sockets (`offgrid1/2ActivePower`). The BMS values (`bmsChgDsgState`, `amp`) are unsuitable for this: they arrive less often and sometimes cover only one battery block – in operation they reported “standby” while an AC Pro was delivering 300 W. They now only serve as a fallback. Without MQTT, the state is only known for the main device (sign of `powGetBpCms`, positive = charging).
- **Backup reserve** always applies to the whole system. If it is set on one device, all devices adopt the value.
- All devices report the same charge and discharge limits. The rule “Wert halten” shows whether a secondary device accepts its own limit (status “übernommen” (accepted) or “nicht übernommen” (not accepted)).

## Command templates

Commands are JSON templates with the placeholders `{{sn}}` (serial number) and `{{value}}` (value). Templates for STREAM devices in the format of the EcoFlow API are included:

```json
{"sn":"{{sn}}","cmdId":17,"cmdFunc":254,"dirDest":1,"dirSrc":1,"dest":2,"needAck":true,"params":{"cfgMinDsgSoc":{{value}}}}
```

| Template               | Parameter              | Read-back quota     |
|------------------------|------------------------|---------------------|
| STREAM Entladegrenze (discharge limit)  | `cfgCmsMinDsgSoc`      | `cmsMinDsgSoc`      |
| STREAM Ladegrenze (charge limit)        | `cfgCmsMaxChgSoc`      | `cmsMaxChgSoc`      |
| STREAM Backup-Reserve (backup reserve)  | `cfgBackupReverseSoc`  | `backupReverseSoc`  |
| STREAM AC-Ausgang 1 (AC output 1)       | `cfgRelay2Onoff`       | `relay2Onoff`       |
| STREAM AC-Ausgang 2 (AC output 2)       | `cfgRelay3Onoff`       | `relay3Onoff`       |
| STREAM Einspeiselimit (feed-in limit)   | `cfgFeedGridModePowLimit` | `feedGridModePowLimit` |

Backup reserve, AC outputs and the feed-in limit are confirmed to work (test: limit 200 W → device delivers 200 W). The field names follow the pattern “`cfg` + quota name”; discharge limit, charge limit and feed-in limit are formed accordingly but not yet confirmed on real devices – the rule “Wert halten” shows whether a device accepts them.

According to the device, the backup reserve must be at least 3 % above the discharge limit. More templates can be created under **Befehle** (commands).

## Technology

- Rust (axum, tokio, reqwest with rustls, rumqttc for MQTT, rusqlite with bundled SQLite)
- Web interface: plain HTML/CSS/JavaScript, embedded in the binary, no build step needed
- The whole application is a single file; all data is in one SQLite file
- API signature: HMAC-SHA256 according to the EcoFlow documentation
- Releases: every push to `main` starts the GitHub Actions workflow. It builds the binaries and creates or updates the release `v<version from Cargo.toml>`.

## Note

This is an independent project and is not affiliated with EcoFlow. Use at your own risk. Wrong battery settings can impair operation.

## Licence

MIT

## Electricity meter (Shelly)

| Device | Detection (`/shelly`) | Polling | Login |
|-------|-----------------------|---------|-----------|
| Shelly 3EM (Gen1) | `"type":"SHEM-3"` | `/status` → `emeters[].power`, `total_power` | HTTP Basic, user `admin` (or `user:password` in the password field) |
| Shelly Pro 3EM (Gen2+) | `"gen":2` | `/rpc/EM.GetStatus?id=0` → `total_act_power` (single-phase profile: `EM1.GetStatus`) | HTTP Digest SHA-256, user `admin` |

Positive values mean import from the grid, negative values export.

## Controller for a single battery

For a battery that forms **its own system without a meter** in the EcoFlow app (e.g. so that it gets its own backup reserve). Without a meter it would only assume a fixed house consumption and, below the reserve, charge from the grid at full power. The controller takes over the measuring with the Shelly:

| Situation | What the controller does | Command |
|-----------|--------------------|--------|
| State of charge above the minimum reserve | adjust output so that the meter stays at the target value (default +20 W), at most “Max. Abgabe” (max. output) | feed-in limit (`cfgFeedGridModePowLimit`) |
| State of charge at/below the minimum reserve | output 0 W, reserve to min(minimum reserve, state of charge) – so that the device does **not** recharge **from the grid** | feed-in limit, backup reserve |
| Export ≥ “Laden ab Einspeisung” (charge from export of) for the delay time | start charging (the device then charges at full power, AC Pro approx. 1050 W) | backup reserve 100 % |
| While charging: grid import ≥ “Laden stoppen ab Bezug” (stop charging from import of) or the main system discharges for it | stop charging | backup reserve back |
| “Laden bis” (charge up to) reached | stop charging | backup reserve back |
| Meter provides no values | output 0 W (safety) | feed-in limit |

The charging power itself cannot be set via the API; that is why the controller only starts charging when there is enough surplus. The controller respects **test mode** – there it only shows what it would send under “Letzte Aktionen” (latest actions).
