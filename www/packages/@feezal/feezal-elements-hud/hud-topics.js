import {payloadValue} from './hud-shared.js';

/**
 * Subscriptions that follow the attributes: a topic typed in the inspector shows its values at once, not after a reload.
 *
 * `wanted()` returns [{key, topic, deliver}]. They are kept among the host's own subscriptions, so the base class drops
 * them when the element leaves the page or its view is paused; coming back wires them again.
 */
class Topics {
    constructor(host, wanted, changed) {
        this.host = host;
        this.wanted = wanted;
        this.changed = changed;
        this.wired = null;      // what is subscribed right now
        this.last = null;       // what the values the host holds came from
        this.subs = [];
        host.addController(this);
    }

    hostConnected() {
        // Lit does not draw an element again because it was put somewhere else
        this.host.requestUpdate();
    }

    hostUpdate() {
        const host = this.host;
        const connection = window.feezal?.connection;
        if (!host.isConnected || host.__n37Paused || !connection) return;
        const wanted = this.wanted().filter(w => typeof w.topic === 'string' && w.topic);
        const signature = wanted.map(w => w.key).sort().join('\u0001');
        if (signature === this.wired) return;
        this.subs.forEach(s => connection.unsubscribe(s));
        host._subscriptions = host._subscriptions.filter(s => !this.subs.includes(s));
        if (this.last !== null && this.last !== signature) this.changed(wanted.map(w => w.key));
        this.subs = wanted.map(w => connection.sub(w.topic, w.deliver));
        host._subscriptions.push(...this.subs);
        this.wired = this.last = signature;
    }

    hostDisconnected() {
        // the base class unsubscribes everything in host._subscriptions
        this.subs = [];
        this.wired = null;
    }
}

/** One topic: `subscribe` and `message-property`. `take(value)` gets every value; `forget()` is called when the topic has changed. */
export class ValueTopic extends Topics {
    constructor(host, take, forget) {
        super(host, () => [{
            key: `${host.subscribe}\u0000${host.messageProperty}`,
            topic: host.subscribe,
            deliver: msg => {
                host._received = true;
                take(host.getProperty(msg, host.messageProperty || 'payload'));
                host.requestUpdate();
            },
        }], () => {
            host._received = false;
            forget();
        });
        host._received = false;
    }
}

/**
 * Elements whose parts (nodes of a map, units of a rack) have a topic each. The parts are a JSON attribute. Values end
 * up in `host._values` by topic and property; several parts can share a topic.
 */
export class PartTopics extends Topics {
    constructor(host, parts) {
        super(host, () => [...new Map(parts().filter(p => p.topic).map(p => [this.key(p), p]))].map(([key, part]) => ({
            key,
            topic: part.topic,
            deliver: msg => {
                host._values.set(key, payloadValue(host.getProperty(msg, part.property || 'payload')));
                host.requestUpdate();
            },
        })), keys => {
            for (const key of host._values.keys()) if (!keys.includes(key)) host._values.delete(key);
        });
        host._values = new Map();
    }

    key(part) {
        return `${part.topic}\u0000${part.property || 'payload'}`;
    }

    value(part) {
        return part.topic ? this.host._values.get(this.key(part)) : undefined;
    }
}
