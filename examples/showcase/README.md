# Showcase examples

The sources of [SHOWCASE.md](../../SHOWCASE.md): five example sites, the invented home that feeds them and the
scripts that took the pictures.

| Path | What it is |
| --- | --- |
| `sites/house` | the 3D house with a column of Glass cards; a second view, `House`, shows the house alone |
| `sites/control-room` | the HUD page of a home network |
| `sites/home-app` | the app shell with Glass pages for phone and desktop |
| `sites/metro` | the Metro start screen |
| `sites/gallery` | many element families on one page |
| `global/assets/showcase` | pictures all sites share: camera pictures and album covers |
| `scripts/world.mjs`, `scripts/lab.mjs` | the invented home and its network: every topic as a function of the time |
| `scripts/publish.mjs` | publishes them to a broker and takes over what a dashboard switches |
| `sites/house/assets/house-3d/house.glb`, `sites/house/house.sourhouse` | the house, as the SourHouse 3D element shows it and as a project to open in [SourHouse3D](https://github.com/feezal/SourHouse3D) |
| `house/showcase-house.ts`, `house/build.mjs` | the script that built it, to be run in a SourHouse3D checkout |
| `scripts/make-camera-pictures.mjs` | takes the camera pictures from the house's own garden |
| `scripts/screenshots.mjs`, `scripts/house-animation.mjs` | take the pictures and the frames of the animation |

Everything here is made up or made for this: no real home, no photograph. The house was built with
[SourHouse3D](https://github.com/feezal/SourHouse3D) from the models its catalogue generates; the script is adapted
from the one that builds feezal's demo house there (`dev/feezal-demo.ts`, AGPL-3.0-only, like this repository). The map
on the gallery loads its tiles from OpenStreetMap and shows Greenwich Park in London, a public place.

## Run the sites

You need Docker and Node.js 20 or newer.

```sh
cd examples/showcase
npm install
mkdir -p data && cp -r sites global data/   # feezal's data directory: it keeps a history in there
docker compose up -d                 # feezal on :3000, a broker of its own on :1883
node scripts/publish.mjs             # the home, live; leave it running
```

Open
`http://localhost:3000/viewer/house/`, `/viewer/control-room/`, `/viewer/home-app/`, `/viewer/metro/` and
`/viewer/gallery/`. The sites reach the broker through the feezal server (`mqtt://mqtt:1883`, "connect via the
server"), so they work from any device that can open the page. `http://localhost:3000/editor/` opens them in the
editor; what you change there is in `data/`, not in `sites/`.

The publisher follows the clock of the machine it runs on (`TZ` sets the time zone): in the evening the lamps go on,
at noon the roof feeds the battery. What a dashboard sends to a `…/set/…` topic is taken over, so a lamp you tap
stays on. Point it only at a broker of its own — it publishes retained messages under `home/`, `energy/`,
`heating/`, `water/`, `weather/`, `lab/` and `owntracks/`.

## Take the pictures again

```sh
npx playwright install chromium
FEEZAL_URL=http://localhost:3000 MQTT_URL=mqtt://localhost:1883 node scripts/screenshots.mjs
```

Stop the live publisher first: the script starts its own, frozen at 17:48 on an October evening (17:20 for the house), for every picture.
It writes `docs/showcase/*.webp`. The Metro theme asks for Segoe UI; where that font is missing, map the name to a
similar free one (Open Sans, Selawik) with fontconfig before taking the Metro picture, or it falls back to the
system's default. The glass sites follow the browser's light or dark mode; the script asks for dark
on the house and light on the app.

The animation is recorded frame by frame with the page's clock under control, because headless WebGL draws slower
than real time:

```sh
FEEZAL_URL=http://localhost:3000 MQTT_URL=mqtt://localhost:1883 node scripts/house-animation.mjs out/house-frames
ffmpeg -framerate 25 -i out/house-frames/%04d.png -vf scale=880:-1:flags=lanczos \
    -c:v libwebp_anim -q:v 70 -compression_level 6 -loop 0 ../../docs/showcase/house-animation.webp
```

## Change the house or the camera pictures

The house is built by script. In a checkout of [SourHouse3D](https://github.com/feezal/SourHouse3D) with its
dependencies installed:

```sh
cp <feezal>/examples/showcase/house/showcase-house.ts <feezal>/examples/showcase/house/build.mjs dev/
node dev/build.mjs out          # out/house.glb, out/house.sourhouse
```

Copy `house.glb` to `sites/house/assets/house-3d/` and `house.sourhouse` to `sites/house/`. The export is described
in SourHouse3D's `docs/feezal-format.md`. The ids of rooms, lamps, doors and windows in `showcase-house.ts` are what
the bindings in `sites/house/site.html` refer to. `house.sourhouse` can also be opened and changed in SourHouse3D
itself and exported for feezal from there.

The camera pictures are views of that garden, taken from the house site of a running instance:

```sh
FEEZAL_URL=http://localhost:3000 MQTT_URL=mqtt://localhost:1883 node scripts/make-camera-pictures.mjs
```
