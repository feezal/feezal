// An awning with folding arms that goes out and in (a piece with `awning`, see format.js). One number moves all of it, 0 in
// … 1 out: the front bar slides, the cloth unrolls with it, and the arms, whose angle does not grow evenly with the way of
// the bar, are set from where they are held. So the parts stay joined at every position on the way.
//
// The rig stands among the moving nodes of the state layer like a node with a motion of its own: `userData` has the state
// it is drawn in and the one it is in now, `pose` puts it there.
import {Matrix4, Quaternion, Vector3} from 'three';
import {motionOf, applyMotion} from './motion.js';

const INSIDE = 0.2; // m: an elbow stays this far inside the width of an awning narrower than its arms are long
const SAME = 1e-3; // m: what the file rounds to

const vec = a => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? new Vector3(...a) : null);

/** The frame of a bar along `dir`, its upper side up: how a half of an arm lies. */
function lie(dir) {
    const z = dir.clone().normalize();
    const x = new Vector3(0, 1, 0).cross(z);
    if (x.lengthSq() < 1e-8) x.set(1, 0, 0); // straight up or down
    x.normalize();
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z));
}

/** One folding arm. `nodes`: its two halves (0: shoulder to elbow, 1: elbow to hand); either may be missing. */
class Arm {
    constructor({shoulder, hand, elbow, length}, travel, drawn, nodes, reach) {
        Object.assign(this, {shoulder, hand, side: elbow.normalize(), length, travel, nodes, limit: Infinity, off: new Vector3()});
        // where the file draws the elbow: the pivot of the lower half
        const at = nodes[1]?.position.clone();
        if (at) {
            const out = at.clone().sub(this._middle(drawn)).dot(this.side);
            // held back at the edge of a narrow awning: it is on the way, too
            this.limit = out < this._fold(drawn) - SAME ? out : Math.max(out, reach(this));
            this.off = at.sub(this.elbowAt(drawn)); // what the file has rounded, or knows better: no jump at the drawn state
        }
        const e = this.elbowAt(drawn);
        this.rest = [[this.shoulder, e], [e, this.handAt(drawn)]].map(([a, b]) => ({way: b.clone().sub(a), length: a.distanceTo(b), turn: lie(b.clone().sub(a)).invert()}));
        for (const n of nodes) if (n) n.matrixAutoUpdate = false;
    }

    handAt(s) {
        return this.hand.clone().addScaledVector(this.travel, s);
    }

    _middle(s) {
        return this.handAt(s).add(this.shoulder).multiplyScalar(0.5);
    }

    /** How far the elbow stands out to the side: two halves of one length between shoulder and hand. */
    _fold(s) {
        return Math.sqrt(Math.max(0, this.length ** 2 - this.handAt(s).distanceToSquared(this.shoulder) / 4));
    }

    elbowAt(s) {
        return this._middle(s).addScaledVector(this.side, Math.min(this._fold(s), this.limit)).add(this.off);
    }

    pose(s) {
        const e = this.elbowAt(s);
        for (const [i, [a, b]] of [[this.shoulder, e], [e, this.handAt(s)]].entries()) {
            const node = this.nodes[i], rest = this.rest[i];
            if (!node || !(rest.length > 0)) continue;
            const way = b.clone().sub(a), z = rest.way.clone().normalize();
            // a half that is held back is shorter than it was drawn, or longer: along itself, so that it ends at the other
            const k = way.length() / rest.length - 1;
            const stretch = new Matrix4().set(
                1 + k * z.x * z.x, k * z.x * z.y, k * z.x * z.z, 0,
                k * z.y * z.x, 1 + k * z.y * z.y, k * z.y * z.z, 0,
                k * z.z * z.x, k * z.z * z.y, 1 + k * z.z * z.z, 0,
                0, 0, 0, 1);
            node.position.copy(a);
            node.quaternion.copy(lie(way)).multiply(rest.turn);
            node.matrix.makeRotationFromQuaternion(node.quaternion).multiply(stretch).setPosition(a);
            node.matrixWorldNeedsUpdate = true;
        }
    }
}

export class Awning {
    /**
     * @param {object} piece  its extras, with `awning`
     * @param {import('three').Object3D[]} movers  its nodes with a motion: the bar (slide), the cloth (roll)
     * @param {import('three').Object3D[]} limbs  the halves of its arms
     */
    constructor(piece, movers, limbs) {
        const {state, travel, arms} = piece.awning;
        const drawn = Number.isFinite(state) ? Math.max(0, Math.min(1, state)) : 0;
        this.movers = movers;
        this.limbs = limbs;
        this.userData = {motion: {type: 'awning'}, state: drawn, motionState: drawn};
        const by = vec(travel), a = piece.angle || 0, across = new Vector3(Math.cos(a), 0, Math.sin(a));
        const middle = vec(piece.position), width = piece.size?.[0];
        // from the shoulder to the edge the elbow goes to
        const reach = arm => (middle && width > 0 ? width / 2 + (Math.sign(arm.side.dot(across)) || 1) * middle.clone().sub(arm.shoulder).dot(across) - INSIDE : Infinity);
        this.arms = !by || !Array.isArray(arms) ? [] : arms.flatMap((x, i) => {
            const nodes = [0, 1].map(half => limbs.find(n => n.userData.arm === i && n.userData.half === half));
            const [shoulder, hand, elbow] = [x?.shoulder, x?.hand, x?.elbow].map(vec);
            return shoulder && hand && elbow?.lengthSq() > 0 && x.length > 0 && nodes.some(Boolean) ? [new Arm({shoulder, hand, elbow, length: x.length}, by, drawn, nodes, reach)] : [];
        });
    }

    /** All of it at `s`: 0 in … 1 out. */
    pose(s) {
        s = Math.max(0, Math.min(1, s));
        this.userData.motionState = s;
        for (const n of this.movers) {
            // a slide says how far it is out, a roll how far it is wound up
            const {type} = motionOf(n);
            if (type === 'slide') applyMotion(n, s);
            else if (type === 'roll') applyMotion(n, 1 - s);
        }
        for (const arm of this.arms) arm.pose(s);
    }
}
