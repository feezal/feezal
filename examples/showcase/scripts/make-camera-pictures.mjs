#!/usr/bin/env node
// Renders the pictures the camera elements of the showcase show: three invented outdoor scenes (front door, terrace,
// driveway), built from simple shapes with three.js in a headless browser and finished the way a surveillance
// camera's picture looks — wide angle, a little noise, a vignette, name and time burnt in. No photograph, no real
// place.
//
// Usage: node make-camera-pictures.mjs   (writes ../global/assets/showcase/cameras/*.jpg)
import {readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const threeDir = dirname(createRequire(import.meta.url).resolve('three'));
const outDir = fileURLToPath(new URL('../global/assets/showcase/cameras/', import.meta.url));
const STAMP = '2026-10-14 17:48';

/** Runs in the page. */
async function render({scene: sceneName, stamp, seconds}) {
    const THREE = await import('http://three.local/three.module.js');
    const W = 1280, H = 720;
    let seed = sceneName.length * 977;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;

    const renderer = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: true});
    renderer.setSize(W, H);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const scene = new THREE.Scene();
    const sky = document.createElement('canvas');
    sky.width = 4;
    sky.height = 256;
    const skyG = sky.getContext('2d');
    const skyFill = skyG.createLinearGradient(0, 0, 0, 256);
    skyFill.addColorStop(0, '#8fa6c4');
    skyFill.addColorStop(0.3, '#c5cbd3');
    skyFill.addColorStop(0.42, '#edd3ac');
    skyFill.addColorStop(1, '#d9c3a5');
    skyG.fillStyle = skyFill;
    skyG.fillRect(0, 0, 4, 256);
    scene.background = new THREE.CanvasTexture(sky);
    scene.background.colorSpace = THREE.SRGBColorSpace;
    scene.fog = new THREE.Fog('#d8c8b0', 24, 85);

    // a canvas texture with speckles: lawn, gravel, paving, plaster
    function speckle(base, tones, {size = 256, count = 9000, dot = 2, repeat = 8, grid = 0, gridColor = '#0003', planks = 0} = {}) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const g = c.getContext('2d');
        g.fillStyle = base;
        g.fillRect(0, 0, size, size);
        for (let i = 0; i < count; i++) {
            g.fillStyle = tones[Math.floor(rnd() * tones.length)];
            g.globalAlpha = 0.25 + rnd() * 0.5;
            g.fillRect(rnd() * size, rnd() * size, dot * (0.5 + rnd()), dot * (0.5 + rnd()));
        }
        g.globalAlpha = 1;
        for (let i = 0; i < planks; i++) {
            g.fillStyle = '#0000002e';
            g.fillRect(0, (i / planks) * size, size, 3);
        }
        if (grid) {
            g.strokeStyle = gridColor;
            g.lineWidth = 2;
            for (let i = 0; i <= grid; i++) {
                const p = (i / grid) * size;
                g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
                g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
            }
        }
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeat, repeat);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        return t;
    }
    const mat = (color, o = {}) => new THREE.MeshStandardMaterial({color, roughness: 0.85, ...o});
    const add = (mesh, [x, y, z], shadow = true) => {
        mesh.position.set(x, y, z);
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        scene.add(mesh);
        return mesh;
    };
    const box = (w, h, d, m, p, shadow) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof m === 'string' ? mat(m) : m), p, shadow);
    const cyl = (r0, r1, h, m, p, seg = 16) => add(new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), typeof m === 'string' ? mat(m) : m), p);
    const ground = (w, d, m, [x, z], y = 0) => {
        const mesh = add(new THREE.Mesh(new THREE.PlaneGeometry(w, d), m), [x, y, z], false);
        mesh.rotation.x = -Math.PI / 2;
        return mesh;
    };
    const lawn = repeat => mat('#ffffff', {map: speckle('#55703a', ['#6d8a45', '#3f5a2c', '#7b9550', '#4b6a34'], {repeat, count: 14000})});
    const paving = repeat => mat('#ffffff', {map: speckle('#a39a8e', ['#b5ada2', '#8f877c', '#c2bbb0'], {repeat, grid: 4, count: 5000})});
    const gravel = repeat => mat('#ffffff', {map: speckle('#8d8980', ['#a7a39a', '#6f6c65', '#bcb8ae', '#59564f'], {repeat, count: 20000, dot: 3})});
    const asphalt = repeat => mat('#ffffff', {map: speckle('#4a4b4e', ['#58595c', '#3e3f42'], {repeat, count: 9000})});
    const hedge = (w, h, d, p) => box(w, h, d, mat('#ffffff', {map: speckle('#2f5130', ['#3d6a3b', '#234326', '#4b7a43'], {repeat: 3, count: 12000, dot: 3})}), p);
    function tree([x, z], h, color = '#3f6b33') {
        cyl(0.12, 0.17, h * 0.5, '#4a3728', [x, h * 0.25, z], 8);
        for (let i = 0; i < 5; i++) {
            const r = h * (0.2 + rnd() * 0.1);
            const s = add(new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(color, {flatShading: true})), [x + (rnd() - 0.5) * r, h * 0.55 + rnd() * h * 0.3, z + (rnd() - 0.5) * r]);
            s.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
        }
    }
    function car([x, z], rot, color) {
        const g = new THREE.Group();
        const part = (w, h, d, m, [px, py, pz]) => {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof m === 'string' ? mat(m, {roughness: 0.35, metalness: 0.4}) : m);
            mesh.position.set(px, py, pz);
            mesh.castShadow = mesh.receiveShadow = true;
            g.add(mesh);
        };
        part(1.8, 0.62, 4.3, color, [0, 0.62, 0]);
        part(1.6, 0.5, 2.2, mat('#1c232b', {roughness: 0.15, metalness: 0.6}), [0, 1.16, -0.2]);
        part(1.62, 0.06, 2.1, color, [0, 1.43, -0.2]);
        part(1.5, 0.12, 0.06, mat('#ffe9b0', {emissive: '#3a2f10'}), [0, 0.7, 2.16]);
        for (const [wx, wz] of [[-0.86, 1.35], [0.86, 1.35], [-0.86, -1.35], [0.86, -1.35]]) {
            const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 18), mat('#141414'));
            wheel.rotation.z = Math.PI / 2;
            wheel.position.set(wx, 0.34, wz);
            wheel.castShadow = true;
            g.add(wheel);
        }
        g.position.set(x, 0, z);
        g.rotation.y = rot;
        scene.add(g);
    }
    function lamp([x, y, z], intensity = 14) {
        const l = new THREE.PointLight('#ffc98a', intensity, 9, 1.8);
        l.position.set(x, y, z);
        scene.add(l);
    }

    // the light of a low autumn sun, from the left behind the camera
    scene.add(new THREE.HemisphereLight('#dfe6f2', '#6b5d4c', 0.95));
    const sun = new THREE.DirectionalLight('#ffd2a1', 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90});
    sun.shadow.bias = -0.0006;
    scene.add(sun, sun.target);

    const camera = new THREE.PerspectiveCamera(86, W / H, 0.1, 200);
    const plaster = mat('#ffffff', {map: speckle('#e6dfd3', ['#efe9de', '#d9d1c4'], {repeat: 4, count: 3000})});

    if (sceneName === 'front-door') {
        // from above the door: the path to the gate, lawn, the street behind the hedge
        sun.position.set(-18, 9, 6);
        ground(80, 80, lawn(20), [0, 0]);
        ground(2.2, 11, paving(1), [0, 7.2], 0.01).material.map.repeat.set(2, 10);
        ground(5, 3.2, paving(1), [0, 1.2], 0.012).material.map.repeat.set(5, 3);
        ground(80, 7, asphalt(10), [0, 17.6], 0.01);
        ground(80, 1.6, paving(1), [0, 13.4], 0.012).material.map.repeat.set(60, 1);
        hedge(9.5, 1.3, 0.8, [-6.2, 0.65, 12.2]);
        hedge(9.5, 1.3, 0.8, [6.2, 0.65, 12.2]);
        for (const x of [-1.3, 1.3]) box(0.28, 1.5, 0.28, '#d8d2c8', [x, 0.75, 12.2]);
        for (let i = 0; i < 7; i++) box(0.05, 1.05, 0.05, '#2b2e33', [-0.9 + i * 0.3, 0.6, 12.2]);
        box(2.3, 0.06, 0.06, '#2b2e33', [0, 1.1, 12.2]);
        box(1.5, 0.05, 0.95, '#5a4a3c', [0, 0.03, 1.5]); // doormat
        box(0.55, 0.36, 0.42, '#b98b5e', [0.3, 0.22, 1.55]).rotation.y = 0.3; // a parcel
        box(0.12, 0.02, 0.42, '#d9c7a8', [0.3, 0.41, 1.55]).rotation.y = 0.3;
        for (const x of [-1.9, 2.0]) {
            cyl(0.3, 0.22, 0.5, '#8d5a3c', [x, 0.25, 1.9]);
            add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), mat('#4f7a3a', {flatShading: true})), [x, 0.85, 1.9]);
        }
        box(0.4, 0.5, 0.3, '#a03b2c', [1.75, 1.05, 12.0]); // the mail on the pillar
        tree([-7.5, 7], 5.2);
        tree([8.5, 5.5], 4.4, '#5d7f36');
        tree([-11, 21], 6.5, '#46703a');
        car([5.5, 16.4], Math.PI / 2, '#8d2f2a');
        for (const [x, c] of [[-14, '#d9d2c5'], [-2, '#c9b9a3'], [11, '#dcd6cc']]) { // the houses across the street
            box(9, 5.5, 7, c, [x, 2.75, 27]);
            const roof = add(new THREE.Mesh(new THREE.ConeGeometry(7.2, 3, 4), mat('#6d4a3e')), [x, 7, 27]);
            roof.rotation.y = Math.PI / 4;
        }
        lamp([0, 2.2, 0.6], 6);
        camera.position.set(0.5, 2.9, -0.9);
        camera.lookAt(-0.1, 0.1, 6.2);
    } else if (sceneName === 'terrace') {
        // from the corner of the house over the terrace into the garden
        sun.position.set(-20, 8, 3);
        ground(90, 90, lawn(24), [0, 0]);
        const deck = mat('#ffffff', {map: speckle('#9c7550', ['#b08860', '#84613f', '#a57c56'], {repeat: 1, count: 2500, planks: 8})});
        ground(7.5, 4.6, deck, [0.5, 3.2], 0.02).material.map.repeat.set(1, 4);
        box(1.7, 0.06, 0.95, '#6e5a48', [-0.6, 0.76, 3.3]);
        for (const [x, z] of [[-1.35, 2.92], [0.15, 2.92], [-1.35, 3.68], [0.15, 3.68]]) box(0.06, 0.76, 0.06, '#2b2e33', [x, 0.38, z]);
        for (const [x, z, r] of [[-1.0, 2.5, 0.1], [-0.2, 2.45, -0.2], [-1.0, 4.15, 3.2], [-0.2, 4.1, 3.0], [-2.0, 3.3, 1.6]]) {
            const seat = box(0.48, 0.05, 0.48, '#c9a574', [x, 0.46, z]);
            seat.rotation.y = r;
            for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) box(0.04, 0.46, 0.04, '#c9a574', [x + lx, 0.23, z + lz]);
            const back = box(0.48, 0.5, 0.05, '#c9a574', [x - Math.sin(r) * 0.22, 0.72, z - Math.cos(r) * 0.22]);
            back.rotation.y = r;
        }
        cyl(0.03, 0.03, 2.5, '#d7d7d7', [-0.6, 1.25, 3.3], 8);
        const canopy = add(new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.5, 8), mat('#e9dfc9', {side: THREE.DoubleSide})), [-0.6, 2.45, 3.3]);
        canopy.rotation.y = 0.2;
        box(1.9, 0.38, 0.85, '#cdbf9f', [2.9, 0.3, 4.6]).rotation.y = -0.5;
        box(1.9, 0.5, 0.2, '#cdbf9f', [3.1, 0.6, 4.95]).rotation.y = -0.5;
        box(1.5, 0.45, 0.4, '#5d4634', [-2.9, 0.23, 5.3]);
        for (let i = 0; i < 6; i++) add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), mat(['#d9728a', '#e9c14c', '#c4403a'][i % 3], {flatShading: true})), [-3.5 + i * 0.24, 0.55, 5.3]);
        hedge(34, 1.7, 0.9, [0, 0.85, 17]);
        hedge(0.9, 1.7, 26, [-11, 0.85, 5]);
        box(2.6, 2.1, 2.2, '#7a5c42', [7.5, 1.05, 13.5]); // shed
        const shedRoof = box(3, 0.12, 2.6, '#3c3f44', [7.5, 2.22, 13.5]);
        shedRoof.rotation.z = 0.08;
        box(0.8, 1.7, 0.05, '#5f4632', [7.1, 0.85, 12.38]);
        tree([-6, 11.5], 5.4, '#4b7435');
        tree([3.5, 13.5], 4.2, '#6b8f3c');
        tree([10.5, 7.5], 3.4, '#b5762c'); // autumn
        tree([-14, 22], 7, '#3d6231');
        tree([14, 24], 6, '#8a6a2a');
        for (let i = 0; i < 9; i++) cyl(0.07, 0.07, 0.02, '#b5762c', [8.5 + rnd() * 4, 0.02, 5.5 + rnd() * 4], 6); // fallen leaves
        lamp([3.4, 2.2, 0.4], 5);
        camera.position.set(4.1, 3.2, -0.6);
        camera.lookAt(-0.8, 0.3, 6.5);
    } else {
        // driveway: the car at the wallbox, the gate to the street
        sun.position.set(-16, 8, 10);
        ground(90, 90, lawn(24), [0, 0]);
        ground(6.4, 15, gravel(1), [0, 6.5], 0.01).material.map.repeat.set(4, 9);
        ground(90, 7, asphalt(10), [0, 18.5], 0.012);
        ground(90, 1.6, paving(1), [0, 14.4], 0.014).material.map.repeat.set(60, 1);
        box(0.3, 4.2, 12, plaster, [-3.5, 2.1, 2]); // the wall of the house on the left
        box(0.08, 1.3, 1.0, '#eeeeee', [-3.3, 1.5, 6.2]); // a window
        box(0.34, 0.5, 0.16, '#f4f4f4', [-3.28, 1.25, 3.1]); // the wallbox
        box(0.05, 0.05, 0.02, new THREE.MeshBasicMaterial({color: '#38d66b'}), [-3.2, 1.38, 3.19], false);
        const cable = add(new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.025, 8, 24, Math.PI), mat('#1b1b1b')), [-2.75, 0.9, 3.2]);
        cable.rotation.set(0, 0, Math.PI);
        car([-0.6, 4.6], Math.PI + 0.04, '#2f4a66');
        hedge(0.9, 1.5, 13, [3.9, 0.75, 6.5]);
        hedge(7, 1.5, 0.8, [8, 0.75, 13.2]);
        for (const x of [-3.3, 3.3]) box(0.32, 1.5, 0.32, '#d8d2c8', [x, 0.75, 13.2]);
        box(0.35, 1.0, 0.5, '#3d4a3f', [2.9, 0.5, 11.9]); // bins
        box(0.35, 1.0, 0.5, '#4a4a4a', [2.9, 0.5, 11.2]);
        tree([7.5, 7], 5, '#55773a');
        tree([-9, 22], 6.5, '#a8702c');
        tree([10, 23], 5.6, '#46703a');
        car([-9, 17.4], Math.PI / 2, '#c9c5bc');
        for (const [x, c] of [[-15, '#cfc6b8'], [-3, '#dcd6cc'], [10, '#c2b29c']]) {
            box(9, 5.5, 7, c, [x, 2.75, 28]);
            const roof = add(new THREE.Mesh(new THREE.ConeGeometry(7.2, 3, 4), mat('#59463d')), [x, 7, 28]);
            roof.rotation.y = Math.PI / 4;
        }
        lamp([-2.6, 2.4, 1.2], 4);
        camera.position.set(2.6, 3.4, -1.2);
        camera.lookAt(-1.2, 0.4, 7);
    }
    sun.target.position.set(0, 0, 6);
    renderer.render(scene, camera);

    // the camera's own look
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    g.filter = 'saturate(0.82) contrast(1.06) blur(0.4px)';
    g.drawImage(renderer.domElement, 0, 0);
    g.filter = 'none';
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.72);
    v.addColorStop(0, '#0000');
    v.addColorStop(1, '#000a');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    const img = g.getImageData(0, 0, W, H);
    for (let i = 0; i < img.data.length; i += 4) {
        const n = (rnd() - 0.5) * 16;
        img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
    g.font = '600 24px "DejaVu Sans Mono", "Liberation Mono", monospace';
    g.textBaseline = 'top';
    const text = (s, x, align) => {
        g.textAlign = align;
        g.fillStyle = '#000b';
        g.fillText(s, x + 2, 72);
        g.fillStyle = '#fff';
        g.fillText(s, x, 70);
    };
    text(`${stamp}:${seconds}`, 190, 'left'); // inside what is left when a tile crops the picture
    return c.toDataURL('image/jpeg', 0.8);
}

const browser = await chromium.launch({args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']});
const page = await browser.newPage();
await page.route('http://three.local/**', route => {
    const file = new URL(route.request().url()).pathname.slice(1);
    return route.fulfill({contentType: 'text/javascript', body: file === '' ? '' : readFileSync(join(threeDir, file))});
});
await page.route('http://three.local/', route => route.fulfill({contentType: 'text/html', body: '<!doctype html><title>cameras</title>'}));
await page.goto('http://three.local/');
page.on('console', m => m.type() === 'error' && console.log(m.text()));
for (const [scene, seconds] of [['front-door', '07'], ['terrace', '04'], ['driveway', '09']]) {
    const url = await page.evaluate(render, {scene, stamp: STAMP, seconds});
    const file = join(outDir, `${scene}.jpg`);
    writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(file);
}
await browser.close();
