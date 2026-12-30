// Something that happens once in a while in a view that otherwise draws nothing: timers that run only while it can be
// seen and may move. Between two ticks nothing is drawn and nothing is computed.
export class SlowClock {
    /** @param {() => boolean} may  may things move now? Ask again with sync() when the answer may have changed. */
    constructor(may) {
        this.may = may;
        this._jobs = new Map(); // key → {ms, first, tick, timer}
    }

    /** Call `tick` every `ms`, for the first time after `first`; the same key again changes nothing but the function. */
    every(key, ms, tick, first = ms) {
        const old = this._jobs.get(key);
        if (old) {
            old.tick = tick;
            return;
        }
        this._jobs.set(key, {ms, first, tick, timer: null});
        this.sync();
    }

    stop(key) {
        clearTimeout(this._jobs.get(key)?.timer);
        this._jobs.delete(key);
    }

    clear() {
        for (const key of [...this._jobs.keys()]) this.stop(key);
    }

    /** Start or stop the timers: the view came into sight or left it, motion was switched off, the tier changed. */
    sync() {
        const on = this._jobs.size > 0 && this.may();
        for (const job of this._jobs.values()) {
            if (on && job.timer === null) this._wait(job, job.first);
            if (!on) {
                clearTimeout(job.timer);
                job.timer = null;
            }
        }
    }

    _wait(job, ms) {
        job.timer = setTimeout(() => {
            this._wait(job, job.ms);
            if (this.may()) job.tick();
        }, ms);
    }
}
