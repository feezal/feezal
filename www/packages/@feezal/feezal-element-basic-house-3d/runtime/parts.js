// What of a merged mesh belongs to which piece. A house's merged mesh is up to three kinds of primitives: `opaque`
// (coloured vertices), `glass`, and `textured` ones, each with a picture of its own (format.js, "Pictures").

/** The kind of primitive a mesh of a loaded house is (or was cut out of): 'opaque', 'glass' or 'textured'. */
export function partOf(mesh) {
    if (mesh.userData.textured !== undefined) return 'textured';
    const m = mesh.userData.originalMaterial;
    return m?.name === 'glass' || m?.transparent ? 'glass' : 'opaque';
}

/** The vertex ranges [[first, count], …] of a piece in a mesh. */
export function rangesIn(piece, mesh) {
    const part = partOf(mesh);
    const r = piece?.ranges?.[part];
    if (!Array.isArray(r)) return [];
    if (part !== 'textured') return [r];
    return r.filter(t => t?.[0] === mesh.userData.textured).map(([, first, count]) => [first, count]);
}

/** What a mesh made from another one's vertices keeps of it. */
export const sameParts = ({userData: {originalMaterial, textured}}) => ({originalMaterial, ...(textured === undefined ? {} : {textured})});
