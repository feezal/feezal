// The runtime format of the 3D house view: a GLB whose node tree carries the semantics in glTF extras.
// Written by the importer (import/), read by the view (runtime/). Version it when the tree changes.
//
//   house                     {kind:'house', format, units:'m', up:'Y', source, compass, storedCameras, budget, stats}
//     level:<name>            {kind:'level', id, name, elevation, height, floorThickness, elevationIndex, visible, viewable}
//       walls                 {kind:'walls', ids}            merged walls of the level
//       floors / slabs        {kind:'floors'} / {kind:'slabs'}
//       ceilings              {kind:'ceilings'}              hidden in the storey view
//       room:<name>           {kind:'room', id, name, area, polygon [[x, z]…], centre, …}   no mesh; the polygon is for picking
//       furniture / outdoor   {kind:'furniture'|'outdoor', pieces:[…]}  merged; each piece with its vertex ranges
//       openings              {kind:'openings', pieces:[…]}  the frames of doors and windows, merged
//       lights                {kind:'lights', pieces:[…]}    lamps, merged; ranges let a lamp be tinted alone
//       door:<name> / window:<name>   {kind, id, sashes, …}  no mesh of their own (the frame is in `openings`)
//         leaf:hinge_N / leaf:rail_N  {kind:'leaf', type, index}  translation = the hinge; turn it to open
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

/** Is `extras` the root of a house file this runtime understands? */
export function isHouse(extras) {
    return !!extras && extras.kind === KIND.house && typeof extras.format === 'string' && extras.format.startsWith('feezal-house/');
}
