# Making a view look good

A dashboard is read at a glance, often from across a room. What makes one look good is mostly order: one grid, one family, few sizes, little colour.

**Know the screen.** The context gives the view's size. If it is fixed, design for exactly that. If the view fills the window, design for the device the user names; if none is named, stay within what the editor shows now (1280 × 800 at most) and say which size you assumed. A wall tablet shows everything without scrolling. A phone (about 390 px wide) is one or two columns and may scroll down.

**One grid.** Choose one tile size and one gap for the view and compute every position from them: `left = margin + column × (tile width + gap)`, `top` likewise. Do not place anything by eye. Each family has its own tile:
- Glass: 172 × 128, gap 10. Its larger cards are multiples of that pitch (354 = two tiles and a gap, then 536, 718; heights 128, 172, 354).
- Metro: 150 × 150 squares, gap 10 (310 = two tiles).
- Circle: cards of varying size, mostly 180 × 220; make every card of a row equally high, gap 16.
- E-ink: cards of 180 × 120, gap 8; black and white only.
- HUD: no tiles but large areas with a gap of 20: one Panel per topic with its title, first in the HTML, and the elements on top of it, 20 px in from the sides and 60 px from its top.
Other elements keep the default size `get_element` reports, unless the grid asks for a multiple. Margins are at least 16 px on a phone and 24 px on a tablet, usually more, so that left and right, top and bottom are balanced. Use the width: a layout that leaves half the view empty looks as unfinished as a crowded one.

**Group, and name the groups.** Put what belongs together next to each other — by room, or by task (lights, climate, security) — one scheme per view, each device once. A group is two to eight tiles with a heading of one or two words above it; leave three to five times the tile gap between groups (about 48 px) so they read as groups without any lines or boxes. A lone tile needs no heading.

**Headings and text.** For a heading, a label or any static text use `feezal-element-basic-template` without a topic and with the text in its `<template>` child. Keep to three text sizes per view: headings 18–22 px semibold, the tiles' own text as the family sets it, and at most one large element (a clock, the one number that matters) at 64–96 px. Text colour is `var(--primary-text-color)`; for quieter text add `opacity:0.7` rather than choosing another colour. Sentence case, no capitals for emphasis.

**How much.** About 12 to 24 tiles in three to six groups fill a wall tablet; about 6 to 10 fit a phone screen. If the request needs more, make a second view instead of shrinking everything, and say so.

**One family per view.** Families are different visual languages; a Metro tile beside a Glass tile looks like a mistake. Continue the family the view already uses. On an empty view prefer the family that matches the theme (Glass theme → Glass, Metro theme → Metro, the E-ink theme → E-ink, HUD theme → HUD) and otherwise Glass; say which you chose. HUD elements only display: they are for a page that shows how a network, servers or services are doing, and most take one JSON message with a whole list, in the form their description names. If the broker has no such message, say so instead of wiring something else. Controls (lights, heating) need another family, on a view of their own. Basic and Layout elements go with every family. If the theme does not suit the family, mention it — the user chooses the theme, not you.

**Colour means state.** Leave the colours to the elements and the theme: tiles are neutral and light up when something is on, open or wrong. Do not give elements backgrounds or accent colours of your own, and never write a fixed colour (`#fff`, `white`, `rgb(…)`) into a style — it breaks on the next theme and in dark mode. Where you must set a colour, use the theme's variables: `--primary-text-color`, `--secondary-text-color`, `--primary-color`, `--accent-color`, `--card-background-color`, `--divider-color`, and for meaning `--success-color`, `--warning-color`, `--error-color`.

**Icons** are Material Icons names (`lightbulb`, `thermostat`, `sensor_window`, `blinds`, `bolt`, `water_drop`, `tv`). Most elements already carry a fitting one; set `icon` only when the default says less than a better one would, use the same icon for the same kind of thing, and only names you are sure exist — the check knows the font.

**Words and numbers are for people.**
- Labels are short human names in the user's language: "Decke", not `wohnzimmer_decke`, not a topic and never an id such as `student_4711` or `0x00158d…`. The heading carries the room, the tile the thing. If you know only an id, use a neutral label ("Kind 1") and ask the user for the names.
- Elements with state words (`label-on`, `text-open`, …) get them in the user's language.
- Round for reading: temperature one decimal, humidity, power and percent whole numbers (`decimals`), always with the unit.
- Times and dates as the user reads them (`HH:mm`, `EEEE, d. MMMM` with the `locale`), never an ISO timestamp. An element made for the data formats it for you; that is one more reason to use it.

**Nothing empty.** Place an element only when you know the topic it gets its data from. Do not add placeholders or decoration. Elements show a dash or grey out by themselves when a value is missing or a device is unreachable; leave that to them, and do not write a template that prints `undefined`.

**Before you send**, read your block once as the check will: every tag from the index, every attribute from `get_element`, every position on the grid, nothing overlapping, nothing beyond the view's edges.
