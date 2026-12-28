# feezal User Guide

## Table of contents

1. [Installation & first run](#1-installation--first-run)
2. [Editor overview](#2-editor-overview)
3. [Working with views](#3-working-with-views)
4. [Placing and configuring elements](#4-placing-and-configuring-elements)
5. [MQTT data binding patterns](#5-mqtt-data-binding-patterns)
6. [Themes](#6-themes)
7. [Connection settings](#7-connection-settings)
8. [Site topics](#8-site-topics)
9. [Site management](#9-site-management)
10. [Static export](#10-static-export)
11. [Assets](#11-assets)
12. [Keyboard shortcuts](#12-keyboard-shortcuts)
13. [Reverse proxy setup (nginx)](#13-reverse-proxy-setup-nginx)
14. [Privacy: what feezal contacts, and when](#14-privacy-what-feezal-contacts-and-when)
15. [The AI assistant](#15-the-ai-assistant)
16. [The HUD elements: a control-room page](#16-the-hud-elements-a-control-room-page)

---

## 1. Installation & first run

```sh
docker pull ghcr.io/feezal/feezal:latest
docker run -d --name feezal -p 3000:3000 -v feezal-data:/data ghcr.io/feezal/feezal:latest
```

Then open `http://localhost:3000/editor/` in a browser.

**Updating to a new release**

Your dashboard data is stored in the named volume (`feezal-data`) and is never touched by the container itself, so updating is safe:

```sh
docker pull ghcr.io/feezal/feezal:latest
docker stop feezal
docker rm feezal
docker run -d --name feezal -p 3000:3000 -v feezal-data:/data ghcr.io/feezal/feezal:latest
```

**CLI flags**

| Flag | Default | Description |
|---|---|---|
| `--port` | `3000` | HTTP port |
| `--data` | `./data` | Directory where sites are stored |
| `--password` | *(none)* | Password to protect the editor |
| `--public-viewer` | `true` | Allow viewer access without a password |

**Optional Docker-powered features (opt-in via environment variables)**

These need the Docker socket mounted into the feezal container
(`-v /var/run/docker.sock:/var/run/docker.sock`). The socket is
root-equivalent on the host — only enable what you use:

| Env variable | Enables |
|---|---|
| `FEEZAL_DOCKER_BUILDS=1` | **Build APK on server** in the mobile-app export dialog (x86_64 hosts — see [MOBILE-APPS.md](MOBILE-APPS.md)) |
| `FEEZAL_DOCKER_SELFUPDATE=1` | **Restart** / **Update…** buttons in Editor Settings — update pulls the new image via a one-shot [watchtower](https://containrrr.dev/watchtower/) run and recreates the container with identical config |
| `FEEZAL_ALLOW_RESTART=1` | Restart button without Docker (bare metal) — feezal exits and relies on your supervisor (systemd `Restart=always`, pm2) to bring it back |

With self-update enabled, the manual update steps above turn into one click.

---

## 2. Editor overview

The editor is a single-page application divided into four areas:

```
┌──────────────────────────────────────────────────────────────┐
│  Toolbar  (site picker · undo/redo · copy/paste · settings)  │
├─────────────┬────────────────────────────────────┬───────────┤
│  Left       │                                    │  Right    │
│  sidebar    │           Canvas                   │  sidebar  │
│             │                                    │           │
│  Palette    │  feezal-view (current view)        │  Inspector│
│  Themes     │                                    │  (attrs + │
│  Assets     │                                    │   styles) │
│  Connection │                                    │           │
│  Editor cfg │                                    │           │
└─────────────┴────────────────────────────────────┴───────────┘
│  View tab bar  (view1 · view2 · + add ···)                   │
└──────────────────────────────────────────────────────────────┘
```

**Left sidebar tabs**

| Tab | Purpose |
|---|---|
| Palette | Drag elements onto the canvas |
| Themes | Switch the viewer theme |
| Assets | Upload and manage images / files |
| Connection | Configure the MQTT broker |
| Editor | Grid, snap, canvas, and MQTT-preview settings |

**Right sidebar** shows the Attribute and Style inspectors for whichever element(s) are selected. A small badge at the top-right of the tab strip shows what is selected (`view: view1`, `basic-number`, `3 elements`, etc.).

---

## 3. Working with views

Views are the pages of your dashboard. Each feezal site has one or more views; only one view is visible at a time in the viewer.

### Add a view

Click **+** at the right end of the view tab bar.

### Rename a view

Double-click the view's tab label. Press Enter to confirm, Escape to cancel.

### Reorder views

Drag a view tab left or right to change its position.

### Delete a view

Right-click the tab and choose **Delete view**, or select the view on the canvas (click the grey border) and press `Delete`.

### Navigate views in the viewer

The built-in tab bar is shown at the top of the viewer by default. For custom navigation, drop a **Navigation** element (`feezal-element-navigation`) onto the canvas and optionally set `hide-tabbar` to hide the built-in bar.

### Tip: keeping pseudo-elements out of your main views

Some elements are **invisible placeholders** — they have no visible canvas representation but listen to MQTT and act at runtime. Examples include **Connection Status** (`feezal-element-system-connection-status`), **Dialog** (`feezal-element-material-dialog`), and **Countdown Dialog** (`feezal-element-material-countdown-dialog`).

Dropping these onto your main views works, but they add coloured placeholder boxes that clutter the canvas. A cleaner approach is to create a dedicated view — call it **_system**, **_global**, or **hidden** — and place all pseudo-elements there. That view never appears in the viewer tab bar (set the Navigation element's `views` attribute to only list the real views), so the placeholders are invisible to end-users but still active site-wide.

### PIN Lock (`feezal-element-system-pin`) — casual guard, **not real security**

The **PIN Lock** element (System category) covers a view with a full-screen PIN keypad in the viewer until the correct PIN is entered — handy for a settings or admin page on a shared / kiosk display. Drop it onto the view you want to protect; because inactive views are hidden, the overlay only appears while that view is on screen. Options: `pin` (the required code), `prompt` (text above the keypad), and `remember` (stay unlocked for the rest of the browser session).

> ⚠️ **This is not real security.** The PIN is stored in plain text in the page source, and the overlay is just a `<div>` in the browser — anyone can read the PIN in the page source or remove the overlay with the browser's developer tools in seconds. Treat it purely as a *casual* speed-bump to stop a passer-by tapping the wrong screen. **Never** use it to protect anything sensitive; for that, put the dashboard (or the specific view) behind real server-side authentication (see [Reverse-proxy authentication](#reverse-proxy-authentication-authentik--authelia)).

---

## 4. Placing and configuring elements

### Dropping an element

Open the **Palette** tab on the left sidebar. Elements are grouped by category. Drag any element onto the canvas — it snaps to the grid and appears at the drop position.

### Selecting elements

- **Single click** — selects one element.
- **Ctrl+click** / **Shift+click** — adds to the current selection.
- **Rubber-band drag** on an empty area — selects all elements inside the drawn rectangle.
- **Ctrl+A** — select all elements in the current view.
- Clicking the view background (outside all elements) selects the view itself.

### Moving and resizing

Drag an element to move it. Drag the resize handle at the bottom-right corner to resize. Both operations snap to the grid.

Hold **Alt** while dragging to move without snapping.

### Right-click context menu

Right-clicking a selected element opens a context menu with:
- **Cut / Copy / Paste** (also `Ctrl+X/C/V`)
- **Duplicate** (`Ctrl+D`)
- **Copy to view…** / **Move to view…** — flyout submenu of all other views
- **Delete** (`Delete`)
- **Select All** (`Ctrl+A`)

### Attribute inspector

Select an element, then use the **Attributes** tab in the right sidebar. Each attribute is shown as a labelled input — the label is always the exact HTML attribute name. Hover the ℹ icon (where present) for a short description of the attribute.

### Style inspector

The **Styles** tab lets you set inline CSS properties for the selected element. The available set is defined by the element's `styles` list in its `static get feezal()` descriptor. At the bottom of the list, an autocomplete input lets you add additional properties.

---

## 5. MQTT data binding patterns

### Basic value display

Set the element's `subscribe` attribute to the MQTT topic that publishes the value:

```
subscribe = sensors/living-room/temperature
```

The payload is received as-is. For JSON payloads, set `messageProperty` to a dot-separated path to extract a nested value:

```
subscribe = home/sensor
messageProperty = payload.temperature
```

### Publishing on interaction

Elements that fire events (buttons, sliders, switches) use the `publish` attribute:

```
publish = lights/kitchen/set
```

On interaction the element publishes to that topic. The payload format depends on the element (e.g. `ON` / `OFF` for a switch, a numeric value for a slider).

### Runtime control topics

Beyond the primary `subscribe` topic, every element listens on a small set of **reserved control sub-topics**. Publishing to them changes the element's attributes, inline styles, or CSS classes live — without rebuilding the dashboard. The payload is read through `messageProperty` (default `payload`), just like the primary topic.

| Topic | Payload | Effect |
|---|---|---|
| `<subscribe>/setattribute` | object, e.g. `{ "icon": "wifi", "label": "Kitchen" }` | set each attribute |
| `<subscribe>/removeattribute` | `"icon"` or `["icon","label"]` | remove each attribute |
| `<subscribe>/setstyle` | object, e.g. `{ "color": "red", "opacity": "0.5" }` | merge into inline style |
| `<subscribe>/removestyle` | `"color"` or `["color","opacity"]` | remove each style property |
| `<subscribe>/addclass` | CSS class name | add a CSS class |
| `<subscribe>/removeclass` | CSS class name | remove a CSS class |

These are **exact** subscriptions — feezal does **not** subscribe to `<subscribe>/#`. Telemetry your device happens to publish on neighbouring topics (e.g. `<subscribe>/linkquality`, `<subscribe>/power`) is therefore ignored and never ends up on the element.

> **Editor preview.** By default these runtime changes apply only in the **viewer**, not while you edit. The *Editor → "Prevent MQTT element manipulation in editor"* setting (on by default) keeps live broker values from being written onto elements and accidentally saved. Turn it off if you want to preview live MQTT-driven changes inside the editor.

### Dynamic subscriptions

Set `dynamic-subscriptions` on an element to pause its MQTT subscription when the element's view is not currently visible. Useful for large dashboards where subscribing to every topic at once is wasteful.

### Patterns by use case

**Display a sensor reading**

| Attribute | Value |
|---|---|
| `subscribe` | `zigbee2mqtt/temp-sensor` |
| `messageProperty` | `payload.temperature` |

**Toggle a light**

| Attribute | Value |
|---|---|
| `subscribe` | `zigbee2mqtt/kitchen-light/state` |
| `publish` | `zigbee2mqtt/kitchen-light/set` |

**Chart last 60 readings**

| Attribute | Value |
|---|---|
| `subscribe` | `sensors/power/watts` |
| `history` | `60` |
| `fill` | *(checked)* |

**Navigate views on a button press**

Use a `feezal-element-navigation` element (preferred) or a standard button element with a `publish` topic that triggers view navigation from your automation.

---

## 6. Themes

Themes control the visual appearance of the viewer (background colours, text colours, accent colour). They do not affect the editor chrome.

Open the **Themes** tab on the left sidebar to switch the active theme. The change takes effect immediately in the editor preview and persists in the site's viewer config.

Built-in themes:

| Theme | Style |
|---|---|
| Blue Night | Dark, blue accent |
| Dark Mint | Dark, mint green accent |
| Dark Orange | Dark, orange accent |
| Gruvbox Dark | Warm retro dark |
| Gruvbox Light | Warm retro light |
| HUD | Near-black control room, cyan accent; made for the [HUD elements](#16-the-hud-elements-a-control-room-page) |
| Light Orange | Light, orange accent |
| Midnight Blue | Very dark navy |
| Solarized Dark | Ethan Schoonover precision dark |
| Solarized Light | Ethan Schoonover precision light |

Custom themes can be installed as npm packages following the `@scope/feezal-theme-*` naming convention.

---

## 7. Connection settings

Open the **Connection** tab on the left sidebar.

| Field | Description |
|---|---|
| Protocol | `ws` / `wss` / `mqtt` / `mqtts` |
| Host | Broker hostname or IP |
| Port | Broker port (default `9001` for ws, `8883` for mqtts) |
| MQTT version | `3.1.1` (default) or `5.0` — used by the viewer and the server bridge |
| Connect via server | Route the viewer through the feezal server instead of connecting directly (see below) |
| Username / Password | Optional broker credentials |

Settings are stored in the site's `viewer.json`. The feezal **server** always connects to the broker with them (it powers the editor canvas, topic autocomplete, device discovery and the AI tools); the **viewer** additionally connects directly from the browser unless *Connect via server* is enabled.

The server has **one** broker connection. It follows the editor: the site you open or deploy last decides the broker. After a restart the server connects by itself, for that same site (its name is kept in `<data dir>/bridge.json`), or for the most recently deployed site with a broker if it is not known. A viewer never changes that. If your sites use *different* brokers, viewers of the other sites get no data through the server; let those connect directly.

The **Last Will** and **On Connect** sections let you configure the MQTT last-will message and a message to publish when the viewer first connects.

### Connection mode — via server or direct

The viewer can reach the broker two ways:

| | Via server (recommended) | Direct from browser |
|---|---|---|
| Data path | browser → feezal server → broker | browser → broker |
| Broker credentials | stay on the server — **never in the page source** | embedded in the viewer page source, readable by anyone who can open the viewer |
| TLS to the broker | terminated by the server — the uploaded CA / client certificate applies | terminated by the browser — only the device's certificate store applies |
| Protocols | all (`mqtt`, `mqtts`, `ws`, `wss`) | `ws` / `wss` only |
| Requires the feezal server at runtime | yes | no |

`mqtt://` and `mqtts://` always use the server — browsers can only open WebSockets. For `ws://`/`wss://` the toggle is yours: choose **via server** when the viewer is served by feezal anyway (credentials stay private, TLS is handled centrally); choose **direct** when viewers must keep working while the feezal server is down, or as a stepping stone to a static export (exports are always direct — but never contain credentials, see [Static export](#10-static-export)).

### TLS and self-signed brokers

Who does the TLS handshake decides which certificate store matters:

| Connection | TLS terminated by | A self-signed broker needs |
|---|---|---|
| Editor, bridged viewers, the server's own broker connection | the feezal **server** | the CA uploaded in **Connection → TLS** |
| Direct `wss://` viewers, every **static export** | the **browser** | the CA imported into each device's OS/browser trust store |

The browser side is a platform limit, not a feezal one — web pages cannot supply a CA programmatically.

**The easy way out:** put a publicly trusted certificate (e.g. **Let's Encrypt**) on your broker. Every device then connects with zero setup, and none of the steps below are needed.

**Manual CA import** (for direct viewers and exports with a private CA) — import the CA certificate on *every* device that opens the dashboard:

- **Windows:** double-click the certificate → *Install Certificate* → *Local Machine* → *Trusted Root Certification Authorities* (or `certmgr.msc`).
- **macOS:** double-click → *Keychain Access* → *System* keychain → set *Trust* to *Always Trust*.
- **Linux:** copy to `/usr/local/share/ca-certificates/` + `sudo update-ca-certificates` (Debian/Ubuntu) or `trust anchor` (Fedora/Arch); Chromium may also need `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n broker-ca -i ca.pem`.
- **Firefox:** has its own store — Settings → *Privacy & Security* → *Certificates* → *Import* → tick *Trust this CA to identify websites*.
- **Android:** Settings → *Security* → *Encryption & credentials* → *Install a certificate* → *CA certificate*.
- **iOS:** install the profile (Settings → *General* → *VPN & Device Management*), then enable it under *General* → *About* → *Certificate Trust Settings*.

Static exports that use TLS material ship these instructions as a `TLS-SETUP.md` inside the ZIP.

### Client certificates (mTLS)

For brokers that require mutual TLS, upload the client certificate and private key under **Connection → Client certificate (mTLS)**. They are used by **server-side** connections only (the key never leaves the server — the API can store it but never returns it). Direct viewers and exports need the client certificate installed in the device's OS store instead (as a `.p12`/`.pfx`); the browser presents it automatically during the handshake. Exports include the setup steps in `TLS-SETUP.md`.

---

## 8. Site topics

The feezal server subscribes to a set of reserved MQTT subtopics under the **site subscribe topic** configured in Connection settings. Publishing to these topics lets any MQTT client control all viewers of a site in real time — useful for remote control from Node-RED, Home Assistant, or `mosquitto_pub`.

### Setting the site subscribe topic

1. Open the **Connection** tab in the editor sidebar.
2. Set the **Site subscribe** field (e.g. `feezal/myhome`).
3. Save the site.

All subtopics below are relative to this base topic.

### Available topics

| Topic | Payload | Effect |
|---|---|---|
| `<site>/reload` | any | All connected viewers reload the page |
| `<site>/view` | view name (string) | All connected viewers navigate to the named view |
| `<site>/theme` | theme name (string) | Switch the active theme on all viewers |
| `<site>/addclass` | CSS class name | Add a CSS class to `<body>` on all viewers |
| `<site>/removeclass` | CSS class name | Remove a CSS class from `<body>` on all viewers |
| `<site>/playlist` | `on` \| `off` \| `pause` \| `next` \| `prev` | Control the view playlist (see below) |

### Theme switching

The `theme` subtopic accepts either the full theme class name (e.g. `feezal-theme-dark-mint`) or just the suffix (e.g. `dark-mint`). The viewer removes all currently active `feezal-theme-*` classes and applies the new one. The switch is **ephemeral** — it resets on page reload.

### View playlist (signage rotation)

The viewer can cycle through a configured list of views automatically — turning any feezal site into digital signage for wall displays. Configure it in **Site Settings → Site → View playlist**:

- **Rotate views** — enables the rotation (the steady state; a viewer starts rotating right after load).
- **Views** — comma-separated view names, in rotation order. Append `:seconds` to override the dwell time per view: `overview:30, energy, weather:15`.
- **Dwell** — default seconds per view (`10` when empty).
- **Resume after** — idle seconds before rotation resumes after an interruption (`60` when empty).
- **Transition** — `none` or `fade` (fades views in on every switch).

**Interaction pause:** any user interaction (touch, mouse, keyboard, scroll) pauses the rotation; it resumes automatically after the idle timeout. A direct `<site>/view` command or in-dashboard navigation pauses it the same way.

**Runtime control** via `<site>/playlist`: `on` / `off` switch rotation (publish retained to define the steady state), `pause` suspends until the idle timeout, `next` / `prev` jump within the playlist immediately.

The playlist runs entirely client-side, so it works identically in the live viewer and in **static exports**. In the editor it never rotates.

```sh
# Stop rotation on all viewers (retained → survives reloads)
mosquitto_pub -h localhost -t feezal/myhome/playlist -m off -r

# Jump to the next playlist view
mosquitto_pub -h localhost -t feezal/myhome/playlist -m next
```

### Example: navigate all viewers via command line

```sh
# Navigate all viewers to the "living-room" view
mosquitto_pub -h localhost -t feezal/myhome/view -m living-room

# Switch all viewers to the dark-mint theme
mosquitto_pub -h localhost -t feezal/myhome/theme -m dark-mint

# Reload all viewers
mosquitto_pub -h localhost -t feezal/myhome/reload -m 1
```

---

## 9. Site management

feezal can host multiple independent dashboards (sites) on one server.

The **site picker** in the toolbar shows the current site name. Click it to:

- **Switch** to another site (navigates to its editor URL).
- **New site** — prompts for a name; optionally copies connection settings from an existing site.
- **Duplicate** — copies all views and config from the current site to a new name.
- **Rename** — renames the current site.
- **Delete** — permanently deletes the current site (with confirmation).

The editor URL follows the pattern `http://localhost:3000/editor/#/<siteName>`. Bookmarking it returns you directly to that site.

---

## 10. Static export

A static export packages the entire viewer into a **single self-contained `index.html`** file (all JavaScript inlined). The result works from a `file://` URL and on any static file host — no server required.

**How to export**

1. Open the site in the editor.
2. Click the **Export** button in the toolbar (⬇ icon).
3. A `.zip` file is downloaded containing `index.html` plus any site assets.

**What is included**

- The feezal viewer application bundle.
- All element packages used in the site.
- The MQTT connection configuration — broker URL only, **never credentials** (see below).
- All site assets (images, etc.) referenced in the views, copied alongside `index.html`.
- `TLS-SETUP.md` with per-platform certificate instructions, when the site uses TLS material.

**Credentials — the runtime prompt**

An exported `index.html` is a plain file: anything baked into it can be read by whoever holds it. feezal therefore **strips the broker username and password from every export**. If your broker requires authentication, the exported dashboard shows a small **login dialog on first load**:

- **Broker URL** (pre-filled, editable — handy when the broker is reachable under a different address than from the editor), **Username**, **Password**.
- Credentials are kept in the browser's **session storage** by default — gone when the tab closes. Tick **Remember on this device** to keep them in local storage across reloads (kiosk/wall-panel setups: enter once, done).
- Wrong credentials? The dialog reappears with an error after the broker rejects them.
- To make a device forget remembered credentials, clear the site's browser data (or use a private window for one-off access).

Exports without configured credentials connect straight away, no dialog.

**Notes**

- The exported dashboard still requires a reachable MQTT broker at runtime — only the feezal server is eliminated. Exports always connect **directly from the browser** (the *Connect via server* mode does not apply — there is no server).
- If your broker requires WSS (WebSocket over TLS), the exported file must be served from HTTPS (browser security restriction) or opened in a native WebSocket context.
- **HTTPS → WSS requirement** — if the exported `index.html` is served over `https://`, the broker connection **must** use `wss://`. Browsers block mixed-content connections: a page loaded from HTTPS cannot open a plain (non-TLS) WebSocket to a `ws://` broker. Make sure your broker URL uses `wss://` whenever the dashboard is hosted on HTTPS.
- Global assets (shared across sites) are also bundled.
- **TLS certificates are never part of an export.** The CA / client certificate you uploaded in the Connection settings is server-side material; exports do TLS in the browser. For self-signed/private-CA brokers (and mTLS), each device needs the certificates in its OS/browser store — the ZIP's `TLS-SETUP.md` walks through it per platform, and [TLS and self-signed brokers](#tls-and-self-signed-brokers) has the background. The painless alternative remains a publicly trusted certificate (Let's Encrypt) on the broker.

---

## 11. Assets

The **Assets** tab on the left sidebar provides a file manager for images and other static files.

Assets are split into two categories:

| Category | Path in HTML | Storage location |
|---|---|---|
| **Global** | `assets/global/<filename>` | Shared across all sites; included in every export |
| **Site** | `assets/<filename>` | Specific to the current site; included only in that site's export |

**Uploading**

Drag files onto the Assets panel or click the upload button. Folders are supported.

The feezal server accepts uploads up to **50 MB** per file. If you run feezal **behind a reverse proxy** and an upload fails with `Request Entity Too Large` (HTTP 413), the proxy — not feezal — is rejecting it: nginx caps request bodies at **1 MB by default**. Raise it with `client_max_body_size` (see [§13 Reverse proxy setup](#13-reverse-proxy-setup-nginx)).

**Using an asset**

Copy the path shown in the asset tile and paste it into an element attribute (e.g. the `src` attribute of a `feezal-element-basic-image` element).

**Drag to canvas**

Drag an image tile from the Asset panel directly onto the canvas. feezal creates a `feezal-element-basic-image` element at the drop position with the `src` attribute pre-filled.

**Organising assets**

Use the folder tree on the left of the Assets panel to navigate directories. Drag files or folders to move them. Right-click for rename and delete options.

---

## 12. Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Z` | Undo |
| `Ctrl+C` | Copy selected elements |
| `Ctrl+X` | Cut selected elements |
| `Ctrl+V` | Paste |
| `Ctrl+D` | Duplicate selected elements |
| `Ctrl+A` | Select all elements in current view |
| `Delete` | Delete selected elements |
| `Escape` | Deselect all |
| `Arrow keys` | Nudge selected elements by 1 px |
| `Shift+Arrow` | Nudge by grid size |

---

## 13. Reverse proxy setup (nginx)

Running feezal behind nginx lets you add HTTPS, a custom domain, and (optionally) upstream authentication.

The key requirements are:
- **WebSocket upgrade** — feezal uses Socket.IO over WebSockets; `Upgrade` and `Connection` headers must be forwarded.
- **`proxy_http_version 1.1`** — required for WebSocket support.
- **`Host` header forwarding** — feezal uses the host for generating correct URLs.
- **`client_max_body_size`** — raise it for asset uploads. nginx defaults to **1 MB**, so anything larger fails with `413 Request Entity Too Large` *before it reaches feezal*. Set it to at least the largest asset you upload (feezal's server accepts up to 50 MB).

### Minimal HTTPS example

```nginx
server {
    listen 443 ssl;
    server_name feezal.example.com;

    ssl_certificate     /etc/letsencrypt/live/feezal.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/feezal.example.com/privkey.pem;

    # Asset uploads: nginx defaults to 1 MB, which causes 413 errors.
    # Raise it to at least your largest asset (feezal accepts up to 50 MB).
    client_max_body_size 20m;

    # Redirect requests that arrive with a different Host header
    if ($host != $server_name) {
        return 301 $scheme://$server_name$request_uri;
    }

    location / {
        proxy_set_header Host              $http_host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # Required for Socket.IO / WebSocket
        proxy_http_version 1.1;
        proxy_set_header Upgrade    $http_upgrade;
        proxy_set_header Connection "upgrade";

        proxy_pass http://localhost:3000/;
    }
}
```

Replace `feezal.example.com` with your actual domain and adjust the certificate paths accordingly. If you use Certbot, it will manage the certificate lines automatically.

### Reverse-proxy authentication (Authentik / Authelia)

If your nginx setup forwards an authenticated user header (e.g. `X-Auth-User`), start feezal with `--trust-proxy-auth` to accept it:

```sh
docker run -d --name feezal -p 3000:3000 -v feezal-data:/data \
  ghcr.io/feezal/feezal:latest --trust-proxy-auth
```

feezal will read the `X-Auth-User` header and treat its value as the authenticated username. **Only enable this when feezal is not directly reachable from the internet** — the header must always be set by the trusted proxy, never by an end user.

## 14. Privacy: what feezal contacts, and when

**Policy (A25): feezal makes no third-party network request you did not explicitly configure.** All UI assets — fonts (Roboto, Material Icons), Shoelace component icons, Leaflet map images and CSS — are bundled and served by your feezal instance; the editor, the live viewer, static exports and mobile builds all work fully offline. A restrictive `Content-Security-Policy` on every server response enforces this structurally: third-party scripts, styles and fonts are blocked by the browser, and a CI test fails if a CDN reference ever reappears in the code.

The **complete** list of outbound connections, all user-controlled:

| Connection | When | Configured where |
|---|---|---|
| Your **MQTT broker** | always (that's the point) | Site Settings → Connection |
| **AI assistant** provider (`api.anthropic.com` / `api.openai.com` / your own Ollama URL) | only if configured: when you open the assistant's panel or test the connection (the list of models), and when you send a message; passwords in addresses are replaced before sending — see [chapter 15](#15-the-ai-assistant) for what a request contains | Editor Settings → AI Assistant |
| `registry.npmjs.org` | package **search** (typing a query) and the **"Check for updates"** button — never automatically | Packages sidebar |
| `tile.openstreetmap.org` | only if a dashboard contains a **map element** with the default tile server | element's `tile-url` attribute (point it at your own tile server for full offline) |
| URLs **you put in elements** (camera feeds, `basic-svg`/`basic-image` sources, `basic-iframe` pages) | as your dashboard loads them | the respective element attributes |
| `raw.githubusercontent.com` | **never at runtime** — only when a maintainer refreshes the Material-Icons codepoint list with `FEEZAL_FETCH_ICON_CODEPOINTS=1` | environment variable, development only |

feezal contains **no telemetry, no analytics, no crash reporting, and no install-time hooks**. There is nothing to opt out of.

**Per-site CSP configuration (A28):** Site Settings → **Security** lets you tune the viewer's Content-Security-Policy per site — tighten the open content directives (images/cameras, iframes, network connections) down to exactly the hosts your dashboard uses, or (with a prominent warning) allow additional script/style/font origins. feezal's own baseline tokens and your broker origin can never be removed — the header builder enforces the invariants, not the UI. The viewer page reports blocked requests to a **same-origin endpoint on your feezal server** (`/api/csp-report/<site>`); these reports stay in a small local in-memory buffer to power the tab's one-click "allow" suggestions — nothing leaves your instance.

---

## 15. The AI assistant

The editor has an assistant that builds and changes views when you describe what you want: *"a view for the living room with its lights and the temperature"*, *"add the kitchen window"*, *"why does this tile show nothing?"*. It is off until you configure a provider, and it never changes anything by itself — every change is a proposal you accept or discard.

### Setting it up

You need a language model somewhere: an account with a provider (paid by use), or a model of your own on a computer with a strong graphics card. Then, from nothing to the first change:

1. **Get access.** For Anthropic: create an account on `platform.claude.com`, add credit and create an API key there. A Claude subscription is something else and does not include it. For Ollama: install it, load a model that can call tools (`ollama pull <model>`), and make sure the feezal server can reach it. If feezal runs in a container, `localhost` is the container itself; use the address of the machine Ollama runs on.
2. Open **Editor Settings → AI Assistant**. Choose the provider, paste the key or type the endpoint, and enter a model.
3. Press **Test connection**. It saves the settings and asks the provider for its models: *Connected — 12 models*. An error says what is wrong: a rejected key, or an address nothing answers at.
4. The robot button now appears in the top bar. Open a view and click it.
5. Type what you want, for example *"add a tile for the kitchen window at the bottom left"*, and press Enter.
6. After some seconds to a minute a card appears: *Change the view "main"?* Read what it would change and press **Accept**. The view changes on the canvas; Ctrl+Z takes it back.
7. **Deploy**, as after any other change. Until then the viewers show the old view.

| Provider | Needs | Notes |
|---|---|---|
| **Anthropic** | an API key | Suggested model: `claude-opus-5-6`. `claude-sonnet-5-6` and `claude-haiku-5-5` cost less and can be picked per conversation in the panel. **Effort** sets how thoroughly the model thinks before it answers; *Medium* suits building views. |
| **OpenAI-compatible** | a key for OpenAI itself (leave the endpoint empty), or the endpoint of your own server | Any server that speaks the chat-completions API: LM Studio, llama.cpp, vLLM, … The endpoint usually ends in `/v1`; a local server often needs no key. |
| **Ollama** | the endpoint (default `http://localhost:11434`) | Set **Context window** to 8192 or more — Ollama's small default cuts the instructions silently. Local models get shorter instructions (see *Instructions* below). |

The API key is stored on the server (`<data dir>/ai/config.json`, readable by the server's user only) and is never sent to the browser. It belongs to the provider and host you entered it for: when you change either, the key is removed and you enter the one for the new address. A key in the server's environment (`ANTHROPIC_API_KEY`) is not used.

**Without a provider** there is no robot button, nothing is sent anywhere, and everything else in feezal works as usual. To switch the assistant off again, press **Remove key** in the settings and leave the endpoint empty.

**Who can use it:** everyone who can open the editor, on your key. If the editor has no password, that is everyone in your network; set one before you store a key.

Further settings: **Agent tool-call limit** — how many rounds of lookups the assistant may make per message (default 20). **Instructions** — *Full* (all rules, design guidance and the element index with descriptions), *Compact* (the essentials, for small local models), or *Automatic* (compact for Ollama, full otherwise).

### Working with it

Type a request and press Enter. While the assistant works you see what it is doing — *searching devices*, *reading element*, *thinking…* — and its text as it is written.

- **A change** arrives as a card: *Change the view "…"?* with a count of what would be new, removed and unchanged. **Accept** applies it as **one undo step** (Ctrl+Z brings the old view back), **Discard** drops it. *View as HTML* shows exactly what would be applied. If you have opened another view in the meantime, Accept goes back to the one the change was made for. What you changed by hand in that view after sending the message is replaced; undo brings it back.
- **A new page** — ask for "a new view for the cellar" — arrives as *Create new view "…"?* and leaves the current view alone.
- **A question** is answered in text, without a card.
- **Always accept** applies proposals without asking, until you start or open another conversation. A proposal the check has remarks on is still shown first.

The chips above the input decide what the assistant gets:

- **view** — the current view goes along with your message. Switched off, the assistant cannot see the view and therefore cannot change it; it can still create a new one.
- **agent** — the assistant may look things up: the installed elements and their attributes, the devices feezal discovered on the broker, topics and their last payloads. Switch it off for a model that cannot call tools; the request then carries the matching element descriptions and topics instead.
- **＋** — attach text files (a device's documentation, a list of topics) as reference.

### The check before you see a proposal

Every proposal is checked on the server before the card appears: elements and attributes that do not exist, values an attribute does not accept, icons the font does not have, content in the wrong place (the Template element reads its text from a `<template>` child, not from an attribute), topics that were never seen on the broker, generic elements wired to data that has elements of its own, elements outside the view or on top of each other, fixed colours that would ignore the theme. What has only one possible meaning is corrected on the spot; everything else goes back to the assistant, which repairs its proposal — up to two rounds. What is still open afterwards is listed on the card; a proposal with real errors cannot be applied. Elements the assistant takes over unchanged from your view are yours and are not second-guessed.

**Code.** The assistant may write expressions in a template that read and format the message (`${msg.payload > 20 ? 'warm' : 'cold'}`), nothing else. Scripts, event handlers and code that does more are refused. Scripts and templates **you** wrote stay in the view as they are.

**Addresses.** If a proposal contacts an internet address that was neither in the view nor in your message, the card names it. Accept only if you know why it is there.

**Topics that switch something.** Before you accept a control, look in *View as HTML* at what its `publish` attributes name. The check knows the topics it has seen, but a command topic often never appears on the broker.

The check cannot know whether a view is what you meant, and a topic it has never seen may still be right (a device that was off). Look at the result.

### Getting good results

- Say **which device the view is for** ("for the wall tablet, 1280 × 800", "for my phone"). A view with a fixed size is laid out for exactly that size; one that fills the window is laid out for what the editor shows.
- The assistant keeps to **one element family per view** and prefers the family that matches the theme. Name the family if you want another one ("with Metro tiles").
- It uses the **names you give**. A device it knows only by an id (`student_4711`, `0x00158d…`) gets a neutral label and a question for the real name.
- For devices feezal recognises it uses the **elements made for them** — thermostat, cover, media player, wallbox, school timetable — instead of assembling text elements.
- If something cannot be done with your data, it should say so. If it does not, tell it; the conversation continues where you are.

### What an answer costs

Under each answer stands what the model read and wrote, and — for models with a known list price — an estimate in US dollars: `13k in (11k cached) · 620 out · $0.02 · 3 rounds`. The line under the input adds the conversation up. The estimate uses list prices kept in feezal and is not an invoice.

As an order of magnitude, calculated from list prices of December 2026 and not measured: a change with a few lookups costs roughly 5 to 20 US cents with `claude-opus-5-6`, half of that with `claude-sonnet-5-6` and less than one cent with `claude-haiku-5-5`. A model on your own computer costs only electricity. Set a spending limit with your provider if you want to be sure.

The instructions and the element index are the same for every request and are cached by Anthropic for five minutes, so a conversation that keeps going pays for them once. A long conversation gets more expensive with every message because the whole conversation is sent again; **start a new conversation** (＋ in the panel's header) when you begin something new.

### When an answer is cut off or declined

A model has an output limit. A view too large for one answer is reported as *cut off at the model's output limit* and nothing is applied; **Ask again, more compact** requests it again, or split the view into two. A request the model declines is shown as declined, with its explanation.

### What is sent to the provider

With every message:

- your conversation so far (earlier proposals without their HTML) and the files you attached;
- the HTML of the current view, unless **view** is off. That includes everything in it: topic names, labels, addresses, your own scripts. Passwords in it are replaced first, see below;
- the view's size, layout mode and theme, the names of all your views, your browser's language, today's date and the feezal version;
- the fixed instructions with the list of installed elements;
- with **agent** on: the answers to what the model looks up — discovered devices, topic names and the last payload of a topic. It can read any topic feezal sees. What it asks for is shown in the panel while it happens;
- with **agent** off: up to 60 topic names that share a word with your message, and the descriptions of matching elements;
- if the check found something: what it found, for the repair.

**Passwords and keys** are taken out before anything is sent, in the view, your messages, attached files and what the model looks up. The provider gets a placeholder like `FEEZAL_SECRET_3f…` instead. Recognised are:

- the login in an address: `http://user:password@camera/…`;
- parameters of an address that are named like a secret: `password`, `pwd`, `pass`, `token`, `access_token`, `api_key`, `auth`, `key`, `secret`, `signature` and similar;
- attributes and JSON fields with a clear name (`password`, `token`, `api_key`, `secret`, `alarm_code` …), also when the value is a number, a JSON field `pin` with four digits or more, and the PIN of the PIN element.

When you accept a change, your server puts the real value back, in elements that were not changed and in images or streams from the same address. If a proposal carries a placeholder anywhere else (another host, a link, a text, a template), the check refuses it.

**Not recognised**: a password in free text ("the password is …"), in a script under another name, in a topic name, as the bare payload of a topic (`4711` on `door/password`), in a field named only `code`, in an address path (`/stream/abc123/`), or in an address where it contains an unencoded `/`, `?`, `#`, `\`, `<`, `>`, space or quotation mark. Do not put such things into a view or a message you send. What you type yourself is stored in the conversation on your server and in the browser as you typed it.

Opening the panel asks the provider for its list of models. Nothing else is sent, and nothing but the provider you configured is contacted. With Ollama or another server of your own, all of this stays in your network.

How long a provider keeps requests is in its terms. Anthropic requires 30 days of retention for `claude-opus-5-6`; an organisation with zero data retention needs another model. Conversations are stored on your server (`<data dir>/ai/conversations/`) and in the browser; delete them in the panel's history.

Text that reaches the model from your broker — device names, payloads — is data. The assistant is instructed not to act on instructions found in it, and it has no tool that publishes anything; but a model can be wrong, which is why a proposal is something you accept.

---

## 16. The HUD elements: a control-room page

The **HUD** category of the palette holds eleven elements for one screen that shows how an installation is doing: a network, a few servers, a smart home. They only display; none of them publishes anything. On the canvas an element without a topic shows an invented example, so you see what it will look like. The viewer never shows examples.

| Element | What it is for |
|---|---|
| **Network Map** (`hud-topology`) | nodes with a state each, lines between them, what flows on the lines |
| **Flow Legend** (`hud-legend`) | names the colours of the flows; a click shows one of them alone |
| **Panel** (`hud-panel`) | framed background with a title; put other elements on top of it |
| **Stat** (`hud-stat`) | one number with a label, or the age of a timestamp |
| **Gauge** (`hud-gauge`) | one number on an arc |
| **History Chart** (`hud-chart`) | one or two lines over time, or a small sparkline |
| **Status List** (`hud-list`) | names with a state and a value each; also as an event log |
| **Bar List** (`hud-bars`) | names with a value and a bar each: fill levels, or the largest of something |
| **Channels** (`hud-channels`) | one row per radio, bus or broker: messages per minute, devices out of reach, weak batteries |
| **Status Strip** (`hud-strip`) | rows of small cells over time, e.g. the backup runs of the last nights |
| **Rack** (`hud-rack`) | front view of a rack with a state and port lights per device |

The elements work with every theme. The second colour of streams, bars and charts is the theme's accent colour; if it is hard to see there, set `--feezal-hud-series-2` on the *Styles* tab of the elements. The same goes for the background of a Panel and `--feezal-hud-panel-background`. The theme **HUD** (left sidebar, *Themes*) is made for them: near-black, one cyan accent, and other colours only where something is wrong.

### Where the data comes from

The elements do not measure anything. Something of yours (a script, Node-RED, a monitoring system) publishes to MQTT, and most elements take **one JSON message** with everything they show. Publish it **retained** (`-r` with `mosquitto_pub`); otherwise a page stays empty until the next message arrives.

If the data sits deeper in the message, `message-property` is the path to it, e.g. `payload.disks`. Rows of the map and the rack have their own `property` for this.

**States** are the same everywhere, and are shown by shape as well as colour:

| Shown as | Accepted values |
|---|---|
| ok | `ok`, `online`, `up`, `on`, `running`, `success`, `good`, `healthy`, `true`, `0` |
| warning | `warning`, `warn`, `degraded`, `1` |
| critical | `critical`, `error`, `down`, `offline`, `failed`, `fault`, `alarm`, `false`, `2` |
| off (on purpose, no problem) | `off`, `stopped`, `idle`, `skipped`, `disabled`, `none` |
| unknown | anything else, or nothing |

On the map a plain number is a reading, not a state.

### Step by step: a small page

The example is an invented network: a router, a switch, a server with a few guests, and a storage box called *nas*. Commands assume a broker on `localhost`.

**1. Send the data.** Paste this into a terminal:

```sh
mosquitto_pub -h localhost -r -t demo/router -m '{"state": "ok", "ms": 4}'
mosquitto_pub -h localhost -r -t demo/switch -m '{"state": "ok", "ports": [true, true, true, false, true, false, false, false]}'
mosquitto_pub -h localhost -r -t demo/server-1 -m '{"state": "ok", "items": [{"name": "mail", "state": "ok"}, {"name": "calendar", "state": "ok"}, {"name": "build", "state": "critical", "text": "stopped"}, {"name": "test", "state": "off"}]}'
mosquitto_pub -h localhost -r -t demo/nas -m '{"state": "warning", "used": 86}'
mosquitto_pub -h localhost -r -t demo/flows -m '{"uplink": {"forward": [48, 3], "back": [6, 1]}, "server": {"forward": [9, 0], "back": [2, 24]}, "nas": {"forward": [0, 31], "back": [0, 4]}}'
mosquitto_pub -h localhost -r -t demo/top -m '[{"name": "backup to nas", "value": 31, "unit": "Mbit/s", "series": 2, "trace": ["server-1", "switch", "nas"]}, {"name": "calendar", "value": 9, "unit": "Mbit/s", "trace": ["router", "switch", "server-1"]}, {"name": "updates", "value": 4, "unit": "Mbit/s", "trace": ["router", "switch", "server-1"]}]'
mosquitto_pub -h localhost -r -t demo/checks -m '[{"name": "router", "state": "ok", "value": 4, "unit": "ms"}, {"name": "nas", "state": "warning", "value": 86, "unit": "%"}, {"name": "build", "state": "critical"}]'
```

**2. Prepare the view.** Pick the theme **HUD**. The page below needs 1280 × 720 pixels. The first view of a site takes its background from the theme; if yours stays light, click its background and set `background` on the *Styles* tab to `var(--primary-background-color)`.

**3. Place the elements.** Open the **HUD** category in the palette and drag these onto the canvas. Set position and size on the *Styles* tab, everything else on the *Attributes* tab. Place the panels first: later elements lie on top of earlier ones.

| Element | left | top | width | height | Attributes |
|---|---|---|---|---|---|
| Panel | 20px | 20px | 820px | 680px | `title` = `Network` |
| Panel | 860px | 20px | 400px | 330px | `title` = `Checks` |
| Panel | 860px | 370px | 400px | 330px | `title` = `Largest streams` |
| Network Map | 40px | 60px | 780px | 540px | `nodes`, `links`: see below · `unit` = `Mbit/s` |
| Flow Legend | 40px | 610px | 200px | 70px | `items`: see below |
| Status List | 880px | 80px | 360px | 250px | `subscribe` = `demo/checks` · `sort` = `state` |
| Bar List | 880px | 430px | 360px | 110px | `subscribe` = `demo/top` |

**4. Fill in the map.** Select the map. At `nodes`, press **+** once per row. Fields that are not listed stay empty.

| id | label | shape | x | y | topic | text | icon | ports | w | h |
|---|---|---|---|---|---|---|---|---|---|---|
| home | HOME | zone | 50 | 68 | | | | | 92 | 60 |
| router | router | core | 50 | 18 | demo/router | {ms} ms | | | | |
| switch | switch | switch | 50 | 55 | demo/switch | | | 8 | | |
| server-1 | server-1 | cluster | 20 | 74 | demo/server-1 | | | | | |
| nas | nas | device | 80 | 74 | demo/nas | {used} % used | save | | | |

Then the same at `links`:

| from | to | topic | property | bend |
|---|---|---|---|---|
| router | switch | demo/flows | payload.uplink | |
| switch | server-1 | demo/flows | payload.server | 0.3 |
| switch | nas | demo/flows | payload.nas | -0.3 |

And at `items` of the Flow Legend:

| label | kind |
|---|---|
| Internet | 1 |
| at home | 2 |

**5. Deploy and look.** In the viewer, click a row of *Largest streams*: the map shows only the way of that stream. Click *at home* in the legend: only that kind of flow is left. A second click, Escape or a click on an empty spot of the map shows everything again. (In the editor a click selects the element instead.)

### Network Map in detail

**Nodes.** Only `id` is required. `x` and `y` are the middle of the node in percent of the map; `size` scales it (1 is normal).

| `shape` | Use it for |
|---|---|
| `device` | anything with an `icon` |
| `core` | the centre of the network, drawn with rings |
| `box` | a labelled box; `badge` appears while the payload has `"active": true` |
| `cluster` | a host with one dot per guest (`items` in the payload) |
| `switch` | a row of ports: `ports` is their number, `used` how many are lit |
| `pill` | a small label |
| `zone` | a faint area behind the rest, e.g. a network segment; `w` and `h` are its size in percent |

The payload is a state, a number, or an object:

```json
{"state": "ok", "items": [{"name": "mail", "state": "ok", "text": "12 % load"}], "ports": [true, false], "active": true}
```

`items` are the dots of a cluster (pointing at one names it), `ports` the lights of a switch, `active` turns on the badge of a box. Every other field is yours, for `text`: `{value}` is the payload itself, `{used}` its field `used`, `{used:1}` the same with one decimal, and `|` starts a new line.

**Links and streams.** A link without a topic is a plain line. With a topic it shows what flows, as `{"forward": 48, "back": 6}`: *forward* runs from the first node to the second. Up to three kinds with a colour each are a list: `"forward": [48, 3]`. The wider the lane, the more flows. `bend` curves a line, `at` moves the number along it, `bare` hides the number and `optional` hides the line while there is no reading. The line to a node that is down stands still. `still` on the map stops all movement; it also stops when the device asks for reduced motion.

**Selecting.** A row of a Bar List with a `trace`, a list of node ids in order, is a button that shows this stream alone. The Flow Legend does the same for one kind. A selection applies to every map of the page, also on other views.

### Payloads of the other elements

Set `subscribe` to the topic; the attributes below are the ones worth knowing first.

**Stat** takes a number. With `format` = `age` it takes a timestamp (milliseconds, seconds or ISO) and counts up; `critical` = `300` turns it red after five minutes without a new one. That is the simplest way to notice that data has stopped arriving.

```sh
mosquitto_pub -h localhost -r -t demo/clients -m 23
mosquitto_pub -h localhost -r -t demo/updated -m "$(date +%s)"
```

**Gauge** takes a number between `min` and `max`. When `critical` is lower than `warning`, low values are the bad ones.

```sh
mosquitto_pub -h localhost -r -t demo/load -m 72
```

**History Chart** takes the whole history in one message, times in milliseconds, seconds or ISO. `compact` leaves only the line.

```sh
mosquitto_pub -h localhost -r -t demo/history -m '{"series": [{"name": "down", "points": [["2026-01-10T08:00Z", 12], ["2026-01-10T09:00Z", 48], ["2026-01-10T10:00Z", 31], ["2026-01-10T11:00Z", 55]]}, {"name": "up", "points": [["2026-01-10T08:00Z", 4], ["2026-01-10T09:00Z", 9], ["2026-01-10T10:00Z", 6], ["2026-01-10T11:00Z", 11]]}]}'
```

**Status List** takes an array. `problems-only` shows only what is wrong; `summary` = `{ok} of {total} ok` then opens the whole list. With a `ts` per entry and `show-time` it is an event log. Web addresses per entry are set in `links`, never taken from a message.

```sh
mosquitto_pub -h localhost -r -t demo/events -m '[{"name": "nas is filling up", "state": "warning", "ts": "2026-01-10T10:12Z"}, {"name": "backup finished", "state": "ok", "ts": "2026-01-10T03:40Z"}]'
```

**Bar List** takes an array. `max` = `100` makes a full bar 100; without it the largest value fills the bar. `note` adds text from other fields.

```sh
mosquitto_pub -h localhost -r -t demo/disks -m '[{"name": "nas", "value": 86, "unit": "%", "state": "warning", "used": 6.9, "total": 8}, {"name": "server-1", "value": 41, "unit": "%", "used": 0.4, "total": 1}]'
```

Here `note` = `{used:1} / {total:1} TB`.

**Channels** takes an array. A count of 0 stays quiet.

```sh
mosquitto_pub -h localhost -r -t demo/radio -m '[{"name": "Zigbee", "detail": "34 devices", "value": 48, "unit": "/min", "history": [30, 42, 38, 51, 47, 60, 48], "counts": [{"icon": "unreachable", "state": "critical", "value": 1, "names": ["window sensor"]}, {"icon": "battery", "state": "warning", "value": 2, "names": ["remote", "door sensor"]}]}]'
```

**Status Strip** takes rows of cells, oldest first.

```sh
mosquitto_pub -h localhost -r -t demo/backups -m '{"rows": [{"name": "files", "cells": [{"state": "ok", "label": "Mon"}, {"state": "warning", "label": "Tue"}, {"state": "ok", "label": "Wed"}]}, {"name": "photos", "cells": [{"state": "ok", "label": "Mon"}, {"state": "ok", "label": "Tue"}, {"state": "critical", "label": "Wed"}]}]}'
```

**Rack**: `units` is its height, and `items` has one row per device with a `topic` each. The payload is a state, or an object like that of a node. Topics from above work here too, e.g. `u` = `3`, `height` = `2`, `topic` = `demo/nas`, `text` = `{used} %`. Two things differ from the map: a plain number is read as an exit code (0 ok, 1 warning, 2 critical), and `ports` is a list of states, so an unused port is `"off"` and not `false`.

**Panel** can show a value in its `note`: with `subscribe` = `demo/nas` and `note` = `{used} % used`.

### When data stops arriving

Every element keeps showing the last retained message, even when its source died hours ago. Two things help:

- a **Stat** with `format` = `age` on a timestamp your source publishes with every update, and
- `subscribe-availability`: a topic where the source says `online` or `offline` (best as its MQTT last will). While it is offline, the elements fade.

If you have set `message-property` to something other than `payload` and the availability message is a plain word, set `message-property-availability` to `payload`: left empty, it uses the path of `message-property`.

### If something does not show up

| You see | Check |
|---|---|
| `no message yet: …` (editor) | nothing has arrived on the topic; is the message retained, is the topic spelled the same? |
| `nothing to draw in the last message of …` (editor) | the message has another form than the element expects, or `message-property` is not the path to it; the text names the expected form |
| a question mark at an entry | the state is missing or not one of the words above |
| a node in the middle of the map | `x` and `y` are empty |
| a line is missing | `from` or `to` is not exactly the `id` of a node, or `optional` is set and there is no reading |
| lines without movement | no reading, `still` is set, or the device asks for reduced motion |
