// A part that moves the way its house file says (`motion` of a leaf or a `moving` node, see format.js), by one number:
// 0 closed, as its mesh is, … 1 fully open. A node's own place is its pivot.
import {Quaternion, Vector3} from 'three';

const clamp = v => Math.max(0, Math.min(1, v));
const TYPES = new Set(['hinge', 'tilt', 'slide', 'roll', 'gather']);
const vec = (a, dflt) => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? new Vector3(...a) : new Vector3(...dflt));

/** The motion of a node of the house, or null (none in the file, or one this view does not know). */
export function motionOf(node) {
    const m = node?.userData?.motion;
    return m && TYPES.has(m.type) ? m : null;
}

/** The state the file draws a node in: a leaf's `open`, a moving part's `state`. */
export function drawnState(node) {
    const ud = node.userData;
    const s = Number(ud.open ?? ud.state ?? 0);
    return Number.isFinite(s) ? clamp(s) : 0;
}

/**
 * Remember where the node is when it is closed; what applyMotion starts from. A leaf is closed in the file, a `moving`
 * node stands in the pose of its state (`posed`): that is taken back, so nothing depends on it.
 */
export function setRest(node, posed = false) {
    const rest = {position: node.position.clone(), quaternion: node.quaternion.clone()};
    const m = motionOf(node);
    if (posed && (m?.type === 'hinge' || m?.type === 'tilt')) rest.quaternion.identity();
    if (posed && m?.type === 'slide') rest.position.addScaledVector(vec(m.by, [0, 0, 0]), -drawnState(node));
    node.userData.motionRest = rest;
}

/** The turn of a hinge or a tilt at a state. */
export const turnAt = (motion, state) => new Quaternion().setFromAxisAngle(vec(motion.axis, [0, 1, 0]).normalize(), (Number(motion.turn) || 0) * state);

/** Put a node where it is at `state`. */
export function applyMotion(node, state) {
    const m = motionOf(node), rest = node.userData.motionRest;
    if (!m || !rest) return;
    state = clamp(state);
    node.userData.motionState = state;
    if (m.type === 'hinge' || m.type === 'tilt') node.quaternion.copy(rest.quaternion).multiply(turnAt(m, state));
    else if (m.type === 'slide') node.position.copy(rest.position).addScaledVector(vec(m.by, [0, 0, 0]), state);
    else node.traverse(o => o.isMesh && o.morphTargetInfluences?.length && (o.morphTargetInfluences[0] = state));
}
