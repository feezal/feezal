// Builds the showcase house (showcase-house.ts): house.glb for feezal's 3D house element and house.sourhouse, the same
// house to be opened in SourHouse3D. Copy both files into dev/ of a SourHouse3D checkout and run there:
//   node dev/build.mjs <folder>
// (SourHouse3D: https://github.com/feezal/SourHouse3D, AGPL-3.0-only; this follows its scripts/feezal-demo.mjs.)
import {mkdirSync, writeFileSync} from 'node:fs';
import {HouseBuilder} from '../src/build/house.ts';
import {loadShapes} from '../src/catalog/index.ts';
import {setLanguage} from '../src/i18n/index.ts';
import {feezalGlb} from '../src/io/feezal.ts';
import {packProject} from '../src/io/project-file.ts';
import {BUDGET, COARSE, showcaseHouse, GARDEN} from './showcase-house.ts';
const [out = '.'] = process.argv.slice(2);
setLanguage('en');
let doc = showcaseHouse();
// a car's shape is fetched on demand; what was placed before it arrived has the size of a stand-in
if (await loadShapes(Object.values(doc.items).map(i => i.type))) doc = showcaseHouse();
const {glb, stats} = await feezalGlb(doc, new HouseBuilder().build(doc), {budget: BUDGET, coarse: COARSE, garden: GARDEN});
mkdirSync(out, {recursive: true});
writeFileSync(`${out}/house.glb`, glb);
writeFileSync(`${out}/house.sourhouse`, packProject(doc, new Map(), undefined, new Date(2026, 0, 1)));
console.log(stats);
