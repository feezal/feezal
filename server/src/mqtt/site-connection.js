'use strict';

const fs = require('fs').promises;
const path = require('path');
const bridge = require('./bridge.js');

/**
 * Which site's broker the bridge is connected to.
 *
 * There is one bridge for the whole server. It follows the editor: opening or
 * deploying a site connects it to that site's broker. The name of that site is
 * kept in <dataDir>/bridge.json, so that a restarted server can go on by itself
 * — viewers that get their data through the server have nobody else to connect
 * it for them. The file holds the name only; broker, credentials and
 * certificates are read from the site every time.
 */
const STATE_FILE = 'bridge.json';

/** Can the bridge connect with this? The same condition as in bridge.connect(). */
const usable = connection => Boolean(connection) && connection.backend === 'mqtt' &&
    typeof connection.uri === 'string' && connection.uri !== '';

function createSiteConnection({storage, logger}) {
    const stateFile = storage.dataDir ? path.join(storage.dataDir, STATE_FILE) : null;
    let remembered = null;               // the name last written, to write on a change only
    let writing = Promise.resolve();
    let started = Promise.resolve();

    const certDir = site => (storage.dataDir ? path.join(storage.dataDir, 'sites', site, 'certs') : null);

    function remember(site) {
        if (!stateFile || site === remembered) return;
        remembered = site;
        writing = writing.then(async () => {
            const tmp = stateFile + '.tmp';
            await fs.writeFile(tmp, JSON.stringify({site}, null, 2), 'utf8');
            await fs.rename(tmp, stateFile);
        }).catch(err => {
            remembered = null;
            logger.warn('mqtt-bridge: could not remember the connected site: ' + err.message);
        });
    }

    async function lastSite() {
        if (!stateFile) return null;
        try {
            const state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
            return state && typeof state.site === 'string' ? state.site : null;
        } catch {
            return null;                 // never written, or not readable: choose another way
        }
    }

    async function connectionOf(site) {
        try {
            const {config} = await storage.getSite(site);
            return config && usable(config.connection) ? config.connection : null;
        } catch {
            return null;
        }
    }

    /** The site to connect for when nobody has opened one yet, or null. */
    async function chooseSite() {
        const sites = await storage.listSites();
        const last = await lastSite();
        if (last !== null && sites.includes(last)) {
            const connection = await connectionOf(last);
            if (connection) return {site: last, connection};
        }
        const candidates = [];
        for (const site of sites) {
            const connection = await connectionOf(site);
            if (!connection) continue;
            const saved = typeof storage.lastSaved === 'function' ? await storage.lastSaved(site) : 0;
            candidates.push({site, connection, saved});
        }
        // The most recently deployed one; the name decides a tie, so that every start does the same.
        candidates.sort((a, b) => b.saved - a.saved || (a.site < b.site ? -1 : 1));
        return candidates[0] || null;
    }

    return {
        /** The editor opened or deployed a site: the bridge follows it. */
        follow(site, connection) {
            bridge.connect(connection, logger, certDir(site));
            if (usable(connection)) remember(site);
        },

        /** At the start of the server. Never rejects; an editor that was quicker wins. */
        start() {
            started = (async () => {
                try {
                    const choice = await chooseSite();
                    if (!choice || bridge.isActive()) return;
                    logger.info(`mqtt-bridge: connecting for site "${choice.site}"`);
                    bridge.connect(choice.connection, logger, certDir(choice.site));
                } catch (err) {
                    logger.warn('mqtt-bridge: no connection at the start: ' + err.message);
                }
            })();
            return started;
        },

        /** A viewer that needs the bridge: connect if there is no connection, never replace one. */
        async viewerArrived(site, connection) {
            await started;               // the site of the last run goes first
            if (bridge.isActive() || !usable(connection)) return;
            logger.info(`mqtt-bridge: connecting for a viewer of site "${site}"`);
            bridge.connect(connection, logger, certDir(site));
        }
    };
}

module.exports = createSiteConnection;
