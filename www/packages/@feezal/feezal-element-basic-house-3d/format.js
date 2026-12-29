// The runtime format of the 3D house view: a GLB whose node tree carries the semantics in glTF extras.
// Written by the importer (import/), read by the view (runtime/). Version it when the tree changes.
//
//   house                     {kind:'house', format, units:'m', up:'Y', source, compass, storedCameras, budget, stats}
//     level:<name>            {kind:'level', id, name, elevation, height, floorThickness, elevationIndex, visible, viewable}
//       walls                 {kind:'walls', ids}            merged walls of the level
//       floors / slabs        {kind:'floors'} / {kind:'slabs'}
//       ceilings              {kind:'ceilings'}              hidden in the storey view
//       room:<name>           {kind:'room', id, name, area, polygon [[x, z]…], centre, …}   no mesh; the polygon is for picking
//                             floorColor ("#rrggbb") / floorTexture (a name): what the plan paints on the floor, if anything
//       furniture / outdoor   {kind:'furniture'|'outdoor', pieces:[…]}  merged; each piece with its vertex ranges
//                             a piece that is a roof carries `roof: true` (files before 0.5.9: told by its name)
//       openings              {kind:'openings', pieces:[…]}  the frames of doors and windows, merged
//                             a door or window may carry its shutter (optional, SourHouse3D): `shutter: {kind: 'roller' |
//                             'venetian' | 'awning', color, closed (0…1, as drawn), position (centre, bottom) and size
//                             [width, height, depth] of the closed curtain's box, in the opening's frame, motion:
//                             {type: 'roll', by}}` — `by` points from the lowered end to where it is wound up. The curtain has
//                             no mesh; the view draws it, let down from the top as far as its device says (else `closed`)
//                             a roof window (optional, SourHouse3D) has `tilt`, the roof's pitch from the horizontal in
//                             radians; its `angle` as ever, its front looks into the room; its box is upright
//       lights                {kind:'lights', pieces:[…]}    lamps, merged; ranges let a lamp be tinted alone
//       door:<name> / window:<name>   {kind, id, sashes, mirrored, …}  no mesh of their own (the frame is in `openings`)
//         leaf:hinge_N / leaf:rail_N  {kind:'leaf', type, index, turn, side}  translation = the hinge; the mesh
//                               (with its glass) is closed; open = turned by `turn` radians about +Y; `side` +1/−1 =
//                               it opens to the piece's front/back (a tilt leans that way). Without `turn`
//                               (files before 0.4.1) the sash's swing is used.
//                               Optional (SourHouse3D): `open` 0…1, how far it is drawn open — so it stands without a
//                               device —, and `motion`, in the axes of the house, how it goes from closed (0) to open (1):
//                                 {type: 'hinge', axis: [0, 1, 0], turn}   turned by turn · state about the node
//                                 {type: 'tilt', axis, turn}               the same about a horizontal axis (a garage door)
//                                 {type: 'slide', by: [x, y, z]}           moved by `by` · state
//                               A `rail` leaf without `motion` stays put.
//       moving                {kind:'furniture'}, no pieces; optional (SourHouse3D): the parts of furniture that move
//         moving:<name>:N     {kind:'moving', piece, part, motion, state, morph}   piece: the id of the piece it belongs to
//                               (the still parts are in that piece's ranges); state 0…1, as it is drawn. The mesh is
//                               closed, the node's translation is the pivot — but a hinge or a slide node stands in the
//                               pose of its state. Besides a leaf's motions:
//                                 {type: 'roll', by}           wound up by `by` (a screen); the mesh has a morph target, its
//                                 {type: 'gather', axis, to}   gathered to the share `to` of its width (a curtain); weight = state
//                             a piece that throws a picture: `projector: {screen (the id of the piece it lands on, null: a wall),
//                             picture: {position (its middle), size [width, height], angle}, lens, throw, distance}`; the
//                             screen's piece: `screen: {position, size, projectors: [ids]}`, its white area let down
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
    moving: 'moving',
});

/** Is `extras` the root of a house file this runtime understands? */
export function isHouse(extras) {
    return !!extras && extras.kind === KIND.house && typeof extras.format === 'string' && extras.format.startsWith('feezal-house/');
}
