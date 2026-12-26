const test = require("node:test");
const assert = require("node:assert/strict");

const {
  ORDER_STEP,
  buildMissingSortOrderOps,
  computeReorderUpdates,
} = require("../lib/productOrdering");

const applyOpsAndSort = (docs, ops) => {
  const byId = new Map(docs.map((d) => [String(d._id), { ...d }]));
  for (const op of ops) {
    const id = String(op.updateOne.filter._id);
    const existing = byId.get(id);
    if (existing) {
      byId.set(id, { ...existing, ...op.updateOne.update.$set });
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const diff = Number(b.sortOrder) - Number(a.sortOrder);
    if (diff !== 0) return diff;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });
};

test("buildMissingSortOrderOps preserves newest-first order with strict gaps even on identical createdAt", () => {
  const sameDate = new Date("2026-10-15T10:00:00.000Z");
  const olderDate = new Date("2026-08-01T10:00:00.000Z");
  const missing = [
    { _id: "p1", createdAt: sameDate },
    { _id: "p2", createdAt: sameDate },
    { _id: "p3", createdAt: olderDate },
  ];

  const ops = buildMissingSortOrderOps(missing);
  assert.equal(ops.length, 3);
  const s1 = ops[0].updateOne.update.$set.sortOrder;
  const s2 = ops[1].updateOne.update.$set.sortOrder;
  const s3 = ops[2].updateOne.update.$set.sortOrder;
  assert.ok(s1 > s2 && s2 > s3, "scores must be strictly descending");
  assert.ok(s1 - s2 >= ORDER_STEP);
});

test("computeReorderUpdates supports top, up, down, and exact position jumps cleanly", () => {
  const baseNow = 1798270000000;
  let docs = [
    { _id: "A", sortOrder: baseNow + 3000, createdAt: new Date("2026-12-25T00:00:00Z") },
    { _id: "B", sortOrder: baseNow + 2000, createdAt: new Date("2026-12-20T00:00:00Z") },
    { _id: "C", sortOrder: baseNow + 1000, createdAt: new Date("2026-12-10T00:00:00Z") },
    { _id: "D", sortOrder: baseNow, createdAt: new Date("2026-10-20T00:00:00Z") },
  ];

  // Move old product D up 1 spot -> [A, B, D, C]
  let res = computeReorderUpdates(docs, "D", { action: "up" }, baseNow);
  assert.equal(res.changed, true);
  assert.equal(res.newPosition, 3);
  assert.equal(res.ops.length, 2);
  docs = applyOpsAndSort(docs, res.ops);
  assert.deepEqual(
    docs.map((d) => d._id),
    ["A", "B", "D", "C"]
  );

  // Move top product A down 1 spot -> [B, A, D, C]
  res = computeReorderUpdates(docs, "A", { action: "down" }, baseNow);
  assert.equal(res.changed, true);
  assert.equal(res.newPosition, 2);
  docs = applyOpsAndSort(docs, res.ops);
  assert.deepEqual(
    docs.map((d) => d._id),
    ["B", "A", "D", "C"]
  );

  // Jump old product D directly to position #2 -> [B, D, A, C]
  res = computeReorderUpdates(docs, "D", { action: "position", targetPosition: 2 }, baseNow);
  assert.equal(res.changed, true);
  assert.equal(res.newPosition, 2);
  docs = applyOpsAndSort(docs, res.ops);
  assert.deepEqual(
    docs.map((d) => d._id),
    ["B", "D", "A", "C"]
  );

  // Move C directly to top (#1) -> [C, B, D, A]
  res = computeReorderUpdates(docs, "C", { action: "top" }, baseNow + 5000);
  assert.equal(res.changed, true);
  assert.equal(res.newPosition, 1);
  docs = applyOpsAndSort(docs, res.ops);
  assert.deepEqual(
    docs.map((d) => d._id),
    ["C", "B", "D", "A"]
  );

  // Moving top item C to top again is a clean no-op
  res = computeReorderUpdates(docs, "C", { action: "top" }, baseNow + 5000);
  assert.equal(res.changed, false);
  assert.equal(res.ops.length, 0);
});

test("computeReorderUpdates heals ties and tight gaps gracefully", () => {
  const baseNow = 1798270000000;
  let docs = [
    { _id: "P1", sortOrder: baseNow, createdAt: new Date("2026-12-25T00:00:00Z") },
    { _id: "P2", sortOrder: baseNow, createdAt: new Date("2026-12-20T00:00:00Z") },
    { _id: "P3", sortOrder: baseNow, createdAt: new Date("2026-10-10T00:00:00Z") },
  ];

  // Move P3 up past P2 despite identical initial sortOrder
  let res = computeReorderUpdates(docs, "P3", { action: "up" }, baseNow);
  assert.equal(res.changed, true);
  assert.equal(res.newPosition, 2);
  docs = applyOpsAndSort(docs, res.ops);
  assert.deepEqual(
    docs.map((d) => d._id),
    ["P1", "P3", "P2"]
  );

  // Ensure new gaps allow single-op midpoint jump too
  const tightDocs = [
    { _id: "T1", sortOrder: 1002, createdAt: new Date() },
    { _id: "T2", sortOrder: 1001, createdAt: new Date() },
    { _id: "T3", sortOrder: 1000, createdAt: new Date() },
  ];
  res = computeReorderUpdates(tightDocs, "T3", { action: "position", targetPosition: 2 }, baseNow);
  assert.equal(res.changed, true);
  const reordered = applyOpsAndSort(tightDocs, res.ops);
  assert.deepEqual(
    reordered.map((d) => d._id),
    ["T1", "T3", "T2"]
  );
});
