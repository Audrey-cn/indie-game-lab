// Offline integration checks. Exercise the actual handlers, not rendered WebGL pixels.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import * as THREE from 'three';
import { CATS, TRACKS, DEFAULT_SAVE, migrateV3Save } from '../src/config.mjs';
import './verify-assets.mjs';
const { createRainbowRibbon } = await import('../src/cel-builder.mjs');
const source = readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/shell.html', import.meta.url), 'utf8');
function between(start, end) {
  const a = source.indexOf(start), b = end ? source.indexOf(end, a + start.length) : source.length;
  assert(a >= 0 && b > a, 'Missing source marker: ' + start);
  return source.slice(a, b);
}

test('malformed v3 fields are repaired independently before formatting the lobby and pause UI', () => {
  const save = migrateV3Save({
    schemaVersion: 3, selectedCat: 'ginger_scarf', totalStars: 17, unlockedCats: {},
    clearedTracks: [0, 1, '2', -1, TRACKS.length], bestTourneyTime: '12', mouseSens: [1],
    bestTrackTimes: { academy: 7.25, foundry: '6', prism: -1 }, sharedCount: '1',
    noPopClears: 2, secretsFound: -3, bestSingleRemain: Infinity,
  });
  assert.equal(save.bestTourneyTime.toFixed(1), '0.0');
  assert.equal(save.mouseSens.toFixed(1), '1.0');
  assert.deepEqual(save.bestTrackTimes, { academy: 7.25 });
  assert.deepEqual(save.unlockedCats, DEFAULT_SAVE.unlockedCats);
  assert.deepEqual(save.clearedTracks, [0, 1]);
  assert.deepEqual([save.selectedCat, save.totalStars, save.noPopClears], ['ginger_scarf', 17, 2]);
  assert.deepEqual([save.secretsFound, save.sharedCount, save.bestSingleRemain], [0, 0, 0]);
  assert.deepEqual(migrateV3Save(save), save);
});

test('legacy map remaps valid times despite broken siblings, without aliasing defaults', () => {
  const save = migrateV3Save({ clearedTracks: 12, selectedCat: 99, mouseSens: 0.1,
    bestTrackTimes: { clockwork: 7, aurora: -1, garden: '2' }, totalStars: 12 });
  assert.deepEqual(save.bestTrackTimes, { foundry: 7 });
  assert.equal(save.totalStars, 12);
  assert.equal(save.mouseSens, 1);
  assert.equal(save.selectedCat, DEFAULT_SAVE.selectedCat);
  save.unlockedCats.push('aurora_queen');
  assert.deepEqual(migrateV3Save(null), DEFAULT_SAVE);
});

test('failed posters never unlock the cat; concurrent successful posters count once per result', async () => {
  const button = {}, poster = {}, save = migrateV3Save();
  let writes = 0;
  const ctx = vm.createContext({ save, CATS, resultScreen: { hidden: false }, posterModal: {}, canvas: {},
    document: { getElementById: id => id === 'btn-res-share' ? button : poster },
    showToast() {}, writeSave() { writes++; }, lastPoster: null, lastResultCtx: { cleared: false },
    generateClearPoster: async () => ({ dataUrl: 'preview' }) });
  vm.runInContext(between('function isCatUnlocked(', 'function getSelectedCat(') +
    between('document.getElementById("btn-res-share").onclick', 'document.getElementById("btn-poster-share").onclick'), ctx);
  const cat = CATS.find(c => c.id === 'starbell_dream');
  await button.onclick();
  assert.equal(poster.src, 'preview');
  assert.equal(ctx.isCatUnlocked(cat), false);
  assert.equal(writes, 0);
  ctx.lastResultCtx = { cleared: true };
  await Promise.all([button.onclick(), button.onclick()]);
  await button.onclick();
  assert.equal(ctx.isCatUnlocked(cat), true);
  assert.equal(save.sharedCount, 1);
  ctx.lastResultCtx = { cleared: true };
  await button.onclick();
  assert.equal(save.sharedCount, 2);
  assert.equal(writes, 2);
  ctx.lastResultCtx = { cleared: true };
  const stale = button.onclick();
  ctx.lastResultCtx = { cleared: false };
  await stale;
  assert.equal(save.sharedCount, 2);
});

test('restarting detaches and disposes only the private trail geometry and material', () => {
  const scene = new THREE.Scene(), trailMesh = createRainbowRibbon().mesh;
  const shared = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(shared, trailMesh);
  const disposed = [];
  for (const resource of [trailMesh.geometry, trailMesh.material, shared.geometry, shared.material]) {
    resource.addEventListener('dispose', () => disposed.push(resource.uuid));
  }
  const ctx = vm.createContext({ scene, trailMesh, TRACKS, getSelectedCat() {}, state: null,
    cameraOcclusion: null, cameraSightline: null, dynamicMeshes: null, disposeCourseSceneResources() {},
    trackRoot: null, lobbyShowcaseRig: null, kittyRig: null });
  vm.runInContext(between('function loadTrack(', 'scene.background = new THREE.Color(track.skyTop)') +
    '} loadTrack(0);', ctx);
  assert.deepEqual(scene.children, [shared]);
  assert.deepEqual(disposed.sort(), [trailMesh.geometry.uuid, trailMesh.material.uuid].sort());
});

test('renderer init failure and context loss both offer an explicit reload without a live game loop', () => {
  const elements = new Map();
  const document = { getElementById(id) {
    assert(html.includes('id="' + id + '"'), 'Missing recovery control: ' + id);
    if (!elements.has(id)) elements.set(id, { hidden: true, focus() {} });
    return elements.get(id);
  } };
  const canvas = new EventTarget(), state = { phase: 'playing' };
  let reloads = 0, cancelled;
  const ctx = vm.createContext({ canvas, document, state, lobbyScreen: {}, sfx: { setMuted() {} },
    THREE: { WebGLRenderer: class { constructor() { throw Error('no WebGL'); } } },
    window: { removeEventListener() {}, location: { reload() { reloads++; } } },
    console: { error() {} }, cancelAnimationFrame(id) { cancelled = id; },
    requestAnimationFrame() { assert.fail('started a loop after WebGL failed'); } });
  vm.runInContext(between('// ===== THREE.JS', '// ===== GAME STATE') +
    between('// Boot with Track 0'), ctx);
  const panel = document.getElementById('graphics-error');
  assert.equal(panel.hidden, false);
  assert.match(document.getElementById('graphics-message').textContent, /WebGL 2/);
  document.getElementById('btn-reload').onclick();
  assert.equal(reloads, 1);
  panel.hidden = true;
  state.phase = 'playing';
  vm.runInContext('frameId = 42;', ctx);
  const lost = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(lost);
  assert(lost.defaultPrevented);
  assert.equal(panel.hidden, false);
  assert.notEqual(state.phase, 'playing');
  assert.equal(cancelled, 42);
});
