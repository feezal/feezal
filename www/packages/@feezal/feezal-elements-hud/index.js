/**
 * @feezal/feezal-elements-hud — monitoring dashboards that read from across the room.
 *
 * One rule runs through the family: the accent colour means "here is something", the
 * status colours mean "look at this". A quiet dashboard is one hue.
 *
 * The elements take their layout from attributes and their data from JSON payloads; the
 * payload shapes are described in each file's header. Payloads never carry links — a broker
 * without authentication must not decide where a click leads — so every `href` is an attribute.
 */
import './feezal-element-hud-panel.js';
import './feezal-element-hud-stat.js';
import './feezal-element-hud-gauge.js';
import './feezal-element-hud-chart.js';
import './feezal-element-hud-list.js';
import './feezal-element-hud-bars.js';
import './feezal-element-hud-channels.js';
import './feezal-element-hud-strip.js';
import './feezal-element-hud-rack.js';
import './feezal-element-hud-topology.js';
import './feezal-element-hud-legend.js';
