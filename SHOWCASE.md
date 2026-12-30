# Showcase

Five dashboards built with feezal, to show what it can look like. Each is a normal feezal site: elements placed in
the editor, bound to MQTT topics, shown by the viewer in a browser. The home behind them is invented, and so is
everything they show — a small publisher script plays a household on a broker of its own, with a solar curve, a
battery, lamps that follow the evening, music and a home network. The sites, the publisher and the scripts that took
these pictures are in [examples/showcase](examples/showcase), so all of it can be rebuilt and tried.

## The house in 3D

![A two-storey house with a solar roof, a terrace, a garden and a car in the drive, shown in 3D beside a column of cards: now playing, a camera, a door lock, a thermostat](docs/showcase/house.webp)

The **SourHouse 3D** element (`basic-house-3d`) shows a house built with
[SourHouse3D](https://github.com/feezal/SourHouse3D), a house modeller that exports for feezal. Lamps glow when their
light is on, doors and windows turn with their contacts, shutters follow their position, and the sun stands where it
stands at that hour. The column on the right is the Glass family on the Glass theme with dark frost: a media player,
a camera, a lock, a thermostat and two values.

![The same house, animated: the roof and the upper storey lift away, the camera turns, a tap opens the living room, a lamp, the TV and the terrace door change, and the house closes again](docs/showcase/house-animation.webp)

A storey is picked in the bar at the left; the roof and the storeys above it lift away. A tap on a room goes into it
and opens its devices as cards. In this take the ceiling lamp, the TV, the terrace door and a shutter are switched by
MQTT messages, as any device on the broker would do it.

## A control room

![A dark control room page: three servers with gauges, a network map with moving flows, radios, services, storage, backups, an event log and a rack](docs/showcase/control-room.webp)

The **HUD** family (`hud-*`) on the HUD theme, for a page that shows how a network and its servers are doing: gauges
and sparklines per host, a live network map with what flows over each link, the smart home's radios, services,
storage, backup runs, an event log and the rack. HUD elements only display; most take one JSON message with a whole
list.

## An app for the phone and the desktop

![The same site in a desktop browser with a navigation drawer and on a phone with a top bar](docs/showcase/app.webp)

One site, two screens. The **App layout** element (`layout-app`) gives a site a navigation drawer that stays open on
a wide screen and becomes a top bar with a menu on a narrow one. The pages are views in grid layout, so the same
Glass cards — media player, cameras, lights, thermostats, contacts, values — flow into six columns on the desktop and
two on the phone. This is the Glass theme with light frost.

## Metro

![A start screen of flat, coloured square tiles in three groups, with a media tile and a camera](docs/showcase/metro.webp)

The **Metro** family (`metro-*`) on the Metro theme: flat tiles on a 150 px grid, each with its own accent colour.
A tap switches; most tiles flip to a back side with the details. The camera is the plain Camera element
(`basic-camera`), which goes with every family.

## Many elements on one page

![A light page of cards: an energy chart and gauges, thermostats and a forecast, a map, an instrument panel, appliances, a media player and a terminal](docs/showcase/gallery.webp)

A tour through the other families on the Nord Light theme: a chart and bars from the HUD family, gauges,
thermostats, robot vacuum, media player and light (Circle), a tank (Material), a table, a countdown, animated cards
(Fancy), an instrument board with needle gauges, a seven-segment display, lamps, a knob and
switches (Panel), a map (Material; map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors)
and a terminal with a log of what arrives on the broker (TUI).

## How these were made

Nothing in the pictures is edited: they are screenshots of the viewer, taken by a script at twice the resolution, with
the publisher frozen at one moment of its day (the house half an hour earlier, in the last sun). The house was built
by script with [SourHouse3D](https://github.com/feezal/SourHouse3D) from the models its catalogue generates, the
camera pictures are views of its garden, the album covers are drawings, the names are made up. See
[examples/showcase/README.md](examples/showcase/README.md) for how to run the sites yourself.
