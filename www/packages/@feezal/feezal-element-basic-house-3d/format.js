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
//                             an awning with folding arms (optional, SourHouse3D; it moves since element version 0.10.0, a cover's
//                             binding does it: runtime/awning.js): `awning: {state, travel, arms: [{shoulder, hand, elbow,
//                             length}]}` on its piece. state 0 in … 1 out, as drawn; travel: the way of the front bar from in to
//                             out; shoulder and hand (when the bar is in) of an arm, absolute, the side its elbow goes to and
//                             the length of each half. Its nodes: the bar, a `slide` with the awning's state; the cloth, a
//                             `roll` whose state is 1 − state; the halves of the arms, {part: 'arm', arm, half} without
//                             a motion: half 0 stands at the shoulder, half 1 at the elbow as drawn
//                             a piece that throws a picture: `projector: {screen (the id of the piece it lands on, null: a wall),
//                             picture: {position (its middle), size [width, height], angle}, lens, throw, distance}`; the
//                             screen's piece: `screen: {position, size, projectors: [ids]}`, its white area let down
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
//           waste {kind, litres, level?: {position, size}, top?, bag?}   a refuse bin, for showing when it is collected (read
//           since element version 0.9.0, by a device with the function `collection`: bindings.js, runtime/bins.js). kind:
//           'residual' | 'paper' | 'organic' | 'packaging' | 'glass' | 'other'. level: the box of its body, which is shown
//           filling up: position is the middle of its underside, size [width, height, depth] in metres along the piece's own
//           axes. top: the middle of the lid's upper side, where a label stands. bag: true for bags, which are only there from
//           24 hours before the collection (they have no level). Its lid is a `moving` node with part 'lid'.
//
// Every mesh hangs from a child node "<name>#mesh" that carries the quantization transform.
// A piece's `ranges` are {opaque: [firstVertex, count], glass: [firstVertex, count]} in its merged mesh.
//
// Pictures (optional, SourHouse3D writes them, the importer does not; read since element version 0.7.0)
//
//   A merged mesh of pieces (furniture, outdoor, openings, lights), a leaf or a moving part may have further primitives, each
//   with one picture on it: a material of its own with `baseColorTexture` alone (its other properties are not read; alphaMode
//   OPAQUE), and TEXCOORD_0 from 0 to 1 — (0, 0) is the image's upper left corner, v runs down, as everywhere in glTF. The
//   image is a JPEG or PNG in a bufferView of the GLB (no uri), sRGB. COLOR_0 is not read. A picture is clamped at its edges,
//   not repeated. The transform of "<name>#mesh" is that of all its primitives.
//   ranges.textured: [[primitive, firstVertex, count], …] on the piece, beside opaque and glass: `primitive` is the index in the
//           mesh's `primitives`, the vertices are that primitive's. Several pieces may share a primitive (the same image hung
//           twice). A leaf or a moving part belongs to its piece as a whole and needs none.
//   Limits: MOST_PICTURES (8) different images per house, in the order of the node tree; from the ninth on a picture is a plate
//           in its average colour. An image is drawn with 512 px on its longer side, on the tier low with 256: a larger one is
//           scaled down when it is loaded. One that cannot be read is white paper. Each primitive is a draw call.
//   Looks: natural and colors show the pictures, lit like everything else; clay does not. The rest of a piece (its frame) goes
//           into opaque as ever. Nothing on walls, floors, slabs and ceilings is read as a picture.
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
