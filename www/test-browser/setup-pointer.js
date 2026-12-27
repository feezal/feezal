/**
 * Runs before every component test file (setupFiles in
 * vitest.browser.config.mjs): move the real mouse pointer out of the way.
 *
 * Test files share a browser page, and the pointer stays where the previous
 * file's userEvent.hover()/click() left it. Whatever the next file mounts under
 * it is then really hovered: a slim rail measures its expanded width, a context
 * menu opens the submenu the pointer rests on. Which file inherits which
 * position depends on how the files are spread over the pages, so it showed as
 * a failure that came and went, mostly on a loaded machine. Waiting does not
 * help, the hover is permanent.
 *
 * The bottom right corner, because tests mount at the top left. A file that
 * hovers itself still has to park the pointer between its own tests.
 */
import {beforeAll} from 'vitest';
import {userEvent} from '@vitest/browser/context';

beforeAll(async () => {
    const corner = document.createElement('div');
    corner.style.cssText = 'position:fixed;right:0;bottom:0;width:4px;height:4px;z-index:2147483647;';
    document.body.append(corner);
    await userEvent.hover(corner);
    corner.remove();
});
