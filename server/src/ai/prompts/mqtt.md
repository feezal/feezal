# MQTT in practice

Payloads differ between systems, so look before you wire:

- **State and command are different topics.** `subscribe` gets the topic the device reports on, `publish` the one it listens on. Often the command topic is the state topic plus `/set`, but not always — take it from the discovery data or from the topic search.
- **Bare values**: `ON`/`OFF`, `true`/`false`, `1`/`0`, `open`/`closed`, a number, a string. Which one a device uses cannot be told from its name. Copy the values you see.
- **JSON objects**: the value is one field of the payload. `message-property` (or the element's `message-property-…` attribute for that value) is the path to it, starting at the message: `payload.state`, `payload.temperature`, `payload.sensors.0.value`. The default `payload` means the whole payload.
- **zigbee2mqtt**: state as JSON on `zigbee2mqtt/<name>`, e.g. `{"state":"ON","brightness":254}`; commands as JSON to `zigbee2mqtt/<name>/set`. Elements with `payload-mode="json"` read and write such an object as a whole.
- **mqtt-smarthome bridges** (hm2mqtt, untis2mqtt, …): `<bridge>/status/<item>` for state, `<bridge>/set/<item>` for commands; the payload is either the bare value or `{"val": …, "ts": …}`, then the path is `payload.val`.
- **Home Assistant discovery** announces devices with their topics and payload values. feezal has read these announcements for you.
