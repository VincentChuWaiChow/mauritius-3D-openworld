import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixturePose, installVisualFixture} from '../../../src/explorer/core/visual-fixture.js';

const fixture = JSON.parse(readFileSync(new URL('../../fixtures/visual-quality/port-louis.json', import.meta.url)));

test('fixed fixture resolves explicit geographic poses without changing its input', () => {
  const before = JSON.stringify(fixture), pose = fixturePose(fixture, 'postal-museum', 'little');
  assert.deepEqual(pose.target, [57.501486, -20.159994]);
  assert.equal(pose.view, 22);
  pose.target[0] = 0;
  assert.equal(JSON.stringify(fixture), before);
});

test('invalid fixture data and unsupported night lighting fail before context access', () => {
  const mutations = [
    f => f.version = 2,
    f => f.district.bounds = [57.5062, -20.165, 57.4966, -20.156],
    f => f.poses[0].target[0] = 57.6,
    f => f.poses[0].offset[1] = NaN,
    f => f.poses[0].offset = new Array(3),
    f => f.poses[0].view = 0,
    f => f.poses.push({...f.poses[0]}),
    f => f.scene.heightScale = 2,
    f => f.scene.weather = true,
    f => f.scene.animationTimeMs = 10,
  ];
  let accesses = 0;
  const ctx = new Proxy({}, {get() { accesses++; throw Error('Context must not be read'); }}), host = {};
  installVisualFixture(ctx, {}, host);
  for (const mutate of mutations) {
    const invalid = structuredClone(fixture); mutate(invalid);
    assert.throws(() => host.__MU_VISUAL__.apply(invalid, 'district', 'little'), /Invalid Phase A/);
  }
  assert.throws(() => host.__MU_VISUAL__.apply(fixture, 'missing', 'little'), /Invalid Phase A/);
  assert.throws(() => host.__MU_VISUAL__.apply(fixture, 'district', 'night'), /Invalid Phase A/);
  assert.equal(accesses, 0);
});

test('fixture camera/settings inputs replay A to B to A exactly', () => {
  const a = fixturePose(fixture, 'district', 'little');
  const b = fixturePose(fixture, 'waterfront', 'dusk');
  assert.deepEqual(a, fixturePose(fixture, 'district', 'little'));
  assert.notDeepEqual(a, b);
});

test('fixture refuses non-reduced motion before changing DOM or scene', () => {
  const host = {};
  installVisualFixture({reducedMotion: {matches: false}}, {}, host);
  assert.throws(() => host.__MU_VISUAL__.apply(fixture, 'district'), /require prefers-reduced-motion/);
});
