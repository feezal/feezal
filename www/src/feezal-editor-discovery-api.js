// The discovery helpers for custom inspectors (editor only): `feezal.discovery`.
//
// Element packages are published on their own and cannot import the editor's modules; an inspector that wires
// devices from the discovery (the 3D house binds a device per room, lamp or door) uses this instead, so it stamps
// attributes exactly like the ⚡ picker and the Generate wizard do.
//
//   feezal.discovery.entities()                      → Promise<entity[]>: functional entities, each with `__area`
//                                                      (device-group area or suggested_area) when one is known
//   feezal.discovery.stamp(el, entity, variant)      → apply an entity's config onto an element (stampDiscovery)
//   feezal.discovery.resolveElementTag(component, family, deviceClass) → the card tag of a family, or null
//   feezal.discovery.label(entity)                   → the friendly label the picker shows
//   feezal.discovery.knownComponents()               → the components the wizard turns into elements
import {stampDiscovery, resolveElementTag, discoveryLabel, knownComponents, isDiagnostic} from './feezal-discovery-stamp.js';

/** One fetch of the registry: the functional entities, joined with the device-group areas. */
export async function fetchDiscoveryEntities(fetchFn = globalThis.fetch) {
    const res = await fetchFn('/api/discovery/devices');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const known = new Set(knownComponents());
    const list = (data.devices || []).filter(e => known.has(e.component) && !isDiagnostic(e));
    try {
        const gr = await fetchFn('/api/discovery/device-groups');
        const areas = new Map();
        for (const g of (gr.ok ? (await gr.json()).groups : []) || []) {
            if (g.area && g.deviceId) areas.set(g.deviceId, g.area);
        }
        for (const e of list) {
            const devId = e.config?.device?.identifiers?.[0];
            e.__area = (devId && areas.get(devId)) || e.config?.device?.suggested_area || '';
        }
    } catch {
        for (const e of list) e.__area = e.config?.device?.suggested_area || '';
    }
    return list;
}

export function installDiscoveryApi(target = globalThis.feezal) {
    if (!target) return;
    target.discovery = {
        entities: () => fetchDiscoveryEntities(),
        stamp: (el, entity, variant = null) => stampDiscovery(el, entity, variant),
        resolveElementTag: (component, family, deviceClass) => resolveElementTag(component, family, deviceClass),
        label: entity => discoveryLabel(entity),
        knownComponents: () => knownComponents(),
    };
}

installDiscoveryApi();
