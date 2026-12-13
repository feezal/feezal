// Where the sun stands, for the house's place and the current time. Plain arrays, no three.js, so it can be
// tested without WebGL. The usual low-precision solar position (declination and equation of time from the day
// of the year, about a quarter of a degree off) — far finer than shadows on a dashboard need.

const rad = d => (d * Math.PI) / 180;
const deg = r => (r * 180) / Math.PI;

/**
 * The sun's elevation and azimuth (degrees; azimuth clockwise from north) at `date` for a place in degrees.
 * @returns {{elevation: number, azimuth: number}}
 */
export function solarPosition(date, latitudeDeg, longitudeDeg) {
    const start = Date.UTC(date.getUTCFullYear(), 0, 1);
    const dayOfYear = Math.floor((date.getTime() - start) / 86400000) + 1;
    const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
    const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hours - 12) / 24);
    const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) +
        0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const trueSolarMinutes = hours * 60 + eqTime + 4 * longitudeDeg;
    const hourAngle = rad(trueSolarMinutes / 4 - 180);
    const lat = rad(latitudeDeg);
    const cosZenith = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
    const zenith = Math.acos(Math.max(-1, Math.min(1, cosZenith)));
    const elevation = 90 - deg(zenith);
    // azimuth from north, clockwise
    const az = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
    const azimuth = (deg(az) + 180 + 360) % 360;
    return {elevation, azimuth};
}

/**
 * The direction towards the sun in the house's frame (x right, y up, z towards the plan's bottom), from Sweet
 * Home 3D's compass: `northDirection` is the angle of north on the plan in radians, clockwise from the plan's top.
 */
export function sunDirection({elevation, azimuth}, northDirection = 0) {
    const a = northDirection + rad(azimuth);
    const e = rad(elevation);
    // the plan's top is -z; clockwise on screen (y down) turns (0, -1) into (sin a, -cos a)
    return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/**
 * How bright the scene is for a sun elevation: daylight above 6°, night below -6°, a smooth twilight between.
 * Returns {sun, sky}: factors for the sun's and the sky's light (night keeps some sky so the house stays visible).
 */
export function daylight(elevation) {
    const t = Math.max(0, Math.min(1, (elevation + 6) / 12));
    const s = t * t * (3 - 2 * t);
    return {sun: s, sky: 0.35 + 0.65 * s};
}

/** The house's place from its compass extras (Sweet Home 3D keeps radians), or null. */
export function compassPlace(compass) {
    if (!compass || !Number.isFinite(compass.latitude) || !Number.isFinite(compass.longitude)) return null;
    return {latitude: deg(compass.latitude), longitude: deg(compass.longitude), north: Number(compass.northDirection) || 0};
}
