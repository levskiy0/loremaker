// A real drag and a separate wheel gesture must both contribute frames to the sample.
const { expect } = require('playwright/test');
const { measureBoard } = require('../../bench/board.cjs');

(async () => {
  const result = await measureBoard({portraits:process.argv.includes('--portraits')});
  console.log(JSON.stringify(result));
  expect(result.errors).toEqual([]);
  expect(result.nodes).toBe(200);
  expect(result.edges).toBe(400);
  expect(result.duringDrag).toEqual({nodes:200, edges:400});
  expect(result.durationMs).toBeGreaterThanOrEqual(10000);
  expect(result.dragMoves).toBeGreaterThan(1);
  expect(result.dragDistance).toBeGreaterThan(50);
  expect(result.wheels).toBeGreaterThan(1);
  expect(result.maxZoom).toBeGreaterThan(100);
  expect(result.dragFrames).toBeGreaterThan(1);
  expect(result.zoomFrames).toBeGreaterThan(1);
  expect(result.frameP95).toBeLessThanOrEqual(25);
  expect(result.longestTaskMs).toBeLessThanOrEqual(100);
})().catch(error => { console.error(error); process.exitCode = 1; });
