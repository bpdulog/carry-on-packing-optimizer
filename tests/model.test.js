const test = require('node:test');
const assert = require('node:assert/strict');
const PackingModel = require('../model.js');

function makeDefaultState() {
  const preset = PackingModel.BAG_PRESETS.strict_22x14x7;
  const tpl = PackingModel.TRIP_TEMPLATES.two_week_intl;
  return {
    bagPreset: 'strict_22x14x7',
    bag: { ...preset },
    climate: tpl.climate,
    tripDays: tpl.tripDays,
    packed: { ...tpl.packed },
    customItems: []
  };
}

test('computeBagCapacityLiters computes 22x14x7 strict carry-on capacity accurately', () => {
  const cap = PackingModel.computeBagCapacityLiters(22, 14, 7);
  // 22*14*7 = 2156 in^3 * 0.016387064 * 0.92 ~= 32.50 L
  assert.ok(cap > 32.0 && cap < 33.0, `Expected ~32.5L, got ${cap}`);
});

test('two-week international template fits inside strict 22x14x7 7kg carry-on', () => {
  const state = makeDefaultState();
  const res = PackingModel.evaluatePack(state);
  assert.equal(res.isOverweight, false, `Expected under 7kg, got ${res.totalWeightG}g`);
  assert.equal(res.isOvervolume, false, `Expected under capacity, got ${res.gearVolumeL}L`);
  assert.equal(res.isCompliant, true);
  assert.equal(res.checklistPassed, res.checklistTotal);
});

test('adding heavy laptop pushes strict 7kg carry-on closer to or over limit', () => {
  const state = makeDefaultState();
  const before = PackingModel.evaluatePack(state);
  state.packed['laptop-14'] = 2;
  const after = PackingModel.evaluatePack(state);

  assert.ok(after.totalWeightG > before.totalWeightG);
  assert.equal(after.isOverweight, true);
  assert.equal(after.isCompliant, false);
});

test('custom items are included in weight, volume, and category totals', () => {
  const state = makeDefaultState();
  state.customItems.push({
    id: 'custom-camera',
    name: 'Mirrorless Camera',
    category: 'tech',
    weightG: 520,
    volumeL: 1.2
  });
  state.packed['custom-camera'] = 1;
  const res = PackingModel.evaluatePack(state);

  const techCat = res.categoryTotals.find((c) => c.id === 'tech');
  assert.ok(techCat.weightG >= 520);
  assert.ok(res.packedDetails.some((d) => d.id === 'custom-camera'));
});

test('cold alpine checklist flags missing down puffer if removed', () => {
  const state = makeDefaultState();
  state.climate = 'cold';
  delete state.packed['down-puffer'];
  const res = PackingModel.evaluatePack(state);
  const pufferReq = res.checklist.find((c) => c.id === 'insulation');
  assert.equal(pufferReq.satisfied, false);
});

test('suitcase tiles represent packed volume with room reserved for free capacity', () => {
  const pack = PackingModel.evaluatePack(makeDefaultState());
  const tiles = PackingModel.layoutSuitcase(pack.packedDetails, pack.capacityL);
  assert.equal(tiles.length, pack.packedDetails.length);

  for (const tile of tiles) {
    const expectedArea = tile.item.totalVolumeL / pack.capacityL;
    assert.ok(Math.abs(tile.width * tile.height - expectedArea) < 1e-10);
    assert.ok(tile.x >= 0 && tile.y >= 0);
    assert.ok(tile.x + tile.width <= pack.volumeUtilPct / 100 + 1e-10);
    assert.ok(tile.y + tile.height <= 1 + 1e-10);
  }

  for (const [index, tile] of tiles.entries()) {
    for (const other of tiles.slice(index + 1)) {
      const overlapWidth = Math.min(tile.x + tile.width, other.x + other.width) - Math.max(tile.x, other.x);
      const overlapHeight = Math.min(tile.y + tile.height, other.y + other.height) - Math.max(tile.y, other.y);
      assert.ok(overlapWidth < 1e-10 || overlapHeight < 1e-10);
    }
  }
});

test('suitcase layout shows every item when over capacity and no tiles when empty', () => {
  const items = [{ totalVolumeL: 12 }, { totalVolumeL: 4 }];
  const tiles = PackingModel.layoutSuitcase(items, 10);
  assert.deepEqual(tiles.map((tile) => tile.width * tile.height), [0.75, 0.25]);
  assert.deepEqual(PackingModel.layoutSuitcase([], 10), []);
});
