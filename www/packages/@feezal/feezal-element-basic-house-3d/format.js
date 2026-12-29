// The runtime format of the 3D house view: a GLB whose node tree carries the semantics in glTF extras.
// Written by the importer (import/), read by the view (runtime/). Version it when the tree changes.
//
//   house                     {kind:'house', format, units:'m', up:'Y', source, compass, storedCameras, budget, stats}
//     level:<name>            {kind:'level', id, name, elevation, height, floorThickness, elevationIndex, visible, viewable}
//       walls                 {kind:'walls', ids}            merged walls of the level
//       floors / slabs        {kind:'floors'} / {kind:'slabs'}
//       ceilings              {kind:'ceilings'}              hidden in the storey view
//       room:<name>           {kind:'room', id, name, area, polygon [[x, z]…], centre, …}   no mesh; the polygon is for picking
//                             holes ([[[x, z]…]…]): rings cut out of the polygon — stair wells; a ring may touch or run
//                             along the polygon's edge. Absent when there is none
//                             floorColor ("#rrggbb") / floorTexture (a name): what the plan paints on the floor, if anything
//       furniture / outdoor   {kind:'furniture'|'outdoor', pieces:[…]}  merged; each piece with its vertex ranges
//                             a piece that is a roof carries `roof: true` (files before 0.5.9: told by its name)
//       openings              {kind:'openings', pieces:[…]}  the frames of doors and windows, merged
//       lights                {kind:'lights', pieces:[…]}    lamps, merged; ranges let a lamp be tinted alone
//       door:<name> / window:<name>   {kind, id, sashes, mirrored, …}  no mesh of their own (the frame is in `openings`)
//         leaf:hinge_N / leaf:rail_N  {kind:'leaf', type, index, turn, side}  translation = the hinge; the mesh
//                               (with its glass) is closed; open = turned by `turn` radians about +Y; `side` +1/−1 =
//                               it opens to the piece's front/back (a tilt leans that way). Without `turn`
//                               (files before 0.4.1) the sash's swing is used.
//
// Optional extras, which SourHouse3D writes and the importer does not. A file without one is shown as it always was.
//
//   house   source.app 'SourHouse3D'   the look "auto" is then natural
//           ground {elevation, color, kind}   where the ground lies (m) and its colour: the natural look lays it there, open over
//           a cellar, light shafts (catalogId SourHouse3D#light-shaft) and ponds (zone 'water'); camera range and shadows
//           are then made for the building, not for the garden
//   walls, floors, slabs, ceilings   COLOR_0 on the merged mesh (linear): the colour of every wall side, floor and ceiling;
//           the looks natural and colors draw them, clay does not
//   room    holes [[[x, z]…]…]   rings cut out of the polygon (an island of walls, a room around another)
//           floor {kind, color, angle, size?, pattern?, material}   the floor as drawn; it wins over floorColor and
//           floorTexture, a floor chosen in the element wins over it. kind: a key of FLOOR_KINDS (floors.js), another one is
//           its plain colour; angle: radians, clockwise on the plan; size: [length, width] of a plank or tile (m);
//           pattern: how it is laid (laying.js)
//           outdoor   whether it lies under the open sky (else told by its floor's kind)
//   floors  the mesh may be smaller than the rooms' polygons (a stair well) and lie in the doorways between them: the
//           natural floors, tints and pools of light follow it
//   ceilings   may be sloped: in a room view the slope opposite the camera is shown, and a lamp's glow ends at it
//   piece   zone   a lawn, a deck, a pond …; if it has a name there is a room with the same id, which needs no floor then
//           roof, staircase   building, no furniture: they stay when the furniture is switched off
//           eave   a roof's lower edge (m, absolute): it is drawn as a whole, no slit at its ridge is looked for.
//           position[1] of a roof: where a storey view cuts it (each by itself): the eave, or the floor under a flat roof
//           onRoof   lies on a roof and goes with it (so do solar panels, by their catalogId)
//
// Every mesh hangs from a child node "<name>#mesh" that carries the quantization transform.
// A piece's `ranges` are {opaque: [firstVertex, count], glass: [firstVertex, count]} in its merged mesh.
export const HOUSE_FORMAT = 'feezal-house/1';

export const KIND = Object.freeze({
    house: 'house',
    level: 'level',
    walls: 'walls',
    floors: 'floors',
    slabs: 'slabs',
    ceilings: 'ceilings',
    room: 'room',
    furniture: 'furniture',
    outdoor: 'outdoor',
    openings: 'openings',
    lights: 'lights',
    door: 'door',
    window: 'window',
    leaf: 'leaf',
});

/**
 * Does a house file come from SourHouse3D? Its exports know more than an imported .sh3d (the extras above marked so),
 * and what they call a roof or a staircase is one.
 */
export const fromSourHouse = house => house?.source?.app === 'SourHouse3D';

/** The look "auto" stands for: natural for a file that knows its floors and colours, clay for an imported plan. */
export const autoLook = house => (fromSourHouse(house) ? 'natural' : 'clay');

/** Is `extras` the root of a house file this runtime understands? */
export function isHouse(extras) {
    return !!extras && extras.kind === KIND.house && typeof extras.format === 'string' && extras.format.startsWith('feezal-house/');
}
