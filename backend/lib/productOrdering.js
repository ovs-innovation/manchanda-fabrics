const ORDER_STEP = 1000;
const PRODUCT_DEFAULT_SORT = { sortOrder: -1, createdAt: -1 };

/**
 * Generates bulkWrite ops to initialize `sortOrder` from `createdAt` for legacy
 * product documents that do not yet have a finite numeric `sortOrder`.
 * Preserves existing newest-first visual order with strict descending spacing.
 */
const buildMissingSortOrderOps = (missingDocs = [], nowMs = Date.now()) => {
  if (!Array.isArray(missingDocs) || missingDocs.length === 0) return [];

  const ops = [];
  let prev = Infinity;
  for (let i = 0; i < missingDocs.length; i += 1) {
    const doc = missingDocs[i];
    const parsedTime = doc?.createdAt ? new Date(doc.createdAt).getTime() : NaN;
    const raw = Number.isFinite(parsedTime) ? parsedTime : nowMs - i * ORDER_STEP;
    const score = raw < prev - 100 ? raw : prev - ORDER_STEP;
    prev = score;
    ops.push({
      updateOne: {
        filter: { _id: doc._id },
        update: { $set: { sortOrder: score } },
      },
    });
  }
  return ops;
};

/**
 * Builds rebalance update ops preserving the supplied array's visual order with
 * clean ORDER_STEP intervals (emits updates only for docs whose value changes).
 */
const rebalanceOrderedDocs = (orderedDocs = [], nowMs = Date.now()) => {
  if (!Array.isArray(orderedDocs) || orderedDocs.length === 0) return [];

  const maxExisting = orderedDocs.reduce((maxVal, doc) => {
    const num = Number(doc?.sortOrder);
    return Number.isFinite(num) && num > maxVal ? num : maxVal;
  }, 0);
  const topBase = Math.max(nowMs, maxExisting);

  const ops = [];
  for (let i = 0; i < orderedDocs.length; i += 1) {
    const doc = orderedDocs[i];
    const targetScore = topBase - i * ORDER_STEP;
    if (Number(doc?.sortOrder) !== targetScore) {
      ops.push({
        updateOne: {
          filter: { _id: doc._id },
          update: { $set: { sortOrder: targetScore } },
        },
      });
    }
  }
  return ops;
};

/**
 * Computes MongoDB bulkWrite operations to move a product (`id`) via:
 * - action: "up" | "down" | "top" | "bottom" | "position"
 * - targetPosition: 1-based rank when action === "position"
 */
const computeReorderUpdates = (
  orderedDocs = [],
  id,
  { action, targetPosition } = {},
  nowMs = Date.now()
) => {
  if (!Array.isArray(orderedDocs) || orderedDocs.length === 0) {
    return { ops: [], newPosition: -1, changed: false, notFound: true };
  }

  const currentIdx = orderedDocs.findIndex((d) => String(d?._id) === String(id));
  if (currentIdx === -1) {
    return { ops: [], newPosition: -1, changed: false, notFound: true };
  }

  const normalizedAction = String(action || "").trim().toLowerCase();
  const target = orderedDocs[currentIdx];

  if (normalizedAction === "top") {
    if (currentIdx === 0) {
      return { ops: [], newPosition: 1, changed: false };
    }
    const firstOrder = Number(orderedDocs[0]?.sortOrder);
    const nextScore = Math.max(nowMs, Number.isFinite(firstOrder) ? firstOrder : nowMs) + ORDER_STEP;
    return {
      ops: [
        {
          updateOne: {
            filter: { _id: target._id },
            update: { $set: { sortOrder: nextScore } },
          },
        },
      ],
      newPosition: 1,
      changed: true,
    };
  }

  if (normalizedAction === "bottom") {
    const lastIdx = orderedDocs.length - 1;
    if (currentIdx === lastIdx) {
      return { ops: [], newPosition: orderedDocs.length, changed: false };
    }
    const lastOrder = Number(orderedDocs[lastIdx]?.sortOrder);
    const nextScore = (Number.isFinite(lastOrder) ? lastOrder : nowMs) - ORDER_STEP;
    return {
      ops: [
        {
          updateOne: {
            filter: { _id: target._id },
            update: { $set: { sortOrder: nextScore } },
          },
        },
      ],
      newPosition: orderedDocs.length,
      changed: true,
    };
  }

  if (normalizedAction === "up" || normalizedAction === "down") {
    const swapIdx = normalizedAction === "up" ? currentIdx - 1 : currentIdx + 1;
    if (swapIdx < 0 || swapIdx >= orderedDocs.length) {
      return { ops: [], newPosition: currentIdx + 1, changed: false };
    }

    const neighbor = orderedDocs[swapIdx];
    const targetOrder = Number(target?.sortOrder);
    const neighborOrder = Number(neighbor?.sortOrder);

    if (
      Number.isFinite(targetOrder) &&
      Number.isFinite(neighborOrder) &&
      targetOrder !== neighborOrder
    ) {
      return {
        ops: [
          {
            updateOne: {
              filter: { _id: target._id },
              update: { $set: { sortOrder: neighborOrder } },
            },
          },
          {
            updateOne: {
              filter: { _id: neighbor._id },
              update: { $set: { sortOrder: targetOrder } },
            },
          },
        ],
        newPosition: swapIdx + 1,
        changed: true,
      };
    }

    // Tie-breaker fallback: swap in array order and rebalance smoothly
    const reordered = [...orderedDocs];
    reordered[currentIdx] = neighbor;
    reordered[swapIdx] = target;
    return {
      ops: rebalanceOrderedDocs(reordered, nowMs),
      newPosition: swapIdx + 1,
      changed: true,
    };
  }

  if (normalizedAction === "position") {
    const parsedPos = Math.round(Number(targetPosition));
    if (!Number.isFinite(parsedPos)) {
      return { ops: [], newPosition: currentIdx + 1, changed: false, invalid: true };
    }

    const clampedPos = Math.max(1, Math.min(orderedDocs.length, parsedPos));
    if (clampedPos === currentIdx + 1) {
      return { ops: [], newPosition: clampedPos, changed: false };
    }

    const others = orderedDocs.filter((_, idx) => idx !== currentIdx);
    const insertIdx = clampedPos - 1;

    if (insertIdx === 0) {
      const firstOrder = Number(others[0]?.sortOrder);
      const nextScore = Math.max(nowMs, Number.isFinite(firstOrder) ? firstOrder : nowMs) + ORDER_STEP;
      return {
        ops: [
          {
            updateOne: {
              filter: { _id: target._id },
              update: { $set: { sortOrder: nextScore } },
            },
          },
        ],
        newPosition: 1,
        changed: true,
      };
    }

    if (insertIdx >= others.length) {
      const lastOrder = Number(others[others.length - 1]?.sortOrder);
      const nextScore = (Number.isFinite(lastOrder) ? lastOrder : nowMs) - ORDER_STEP;
      return {
        ops: [
          {
            updateOne: {
              filter: { _id: target._id },
              update: { $set: { sortOrder: nextScore } },
            },
          },
        ],
        newPosition: orderedDocs.length,
        changed: true,
      };
    }

    const above = others[insertIdx - 1];
    const below = others[insertIdx];
    const aboveOrder = Number(above?.sortOrder);
    const belowOrder = Number(below?.sortOrder);

    if (
      Number.isFinite(aboveOrder) &&
      Number.isFinite(belowOrder) &&
      aboveOrder - belowOrder >= 2
    ) {
      const midScore = Math.floor((aboveOrder + belowOrder) / 2);
      return {
        ops: [
          {
            updateOne: {
              filter: { _id: target._id },
              update: { $set: { sortOrder: midScore } },
            },
          },
        ],
        newPosition: clampedPos,
        changed: true,
      };
    }

    const reordered = [...others.slice(0, insertIdx), target, ...others.slice(insertIdx)];
    return {
      ops: rebalanceOrderedDocs(reordered, nowMs),
      newPosition: clampedPos,
      changed: true,
    };
  }

  return { ops: [], newPosition: currentIdx + 1, changed: false, invalid: true };
};

let sortOrderBackfilledOnce = false;

const ensureProductSortOrders = async (ProductModel, { forceCheck = false } = {}) => {
  if (sortOrderBackfilledOnce && !forceCheck) return;

  const missingFilter = { $or: [{ sortOrder: { $exists: false } }, { sortOrder: null }] };
  const hasMissing = await ProductModel.exists(missingFilter);
  if (!hasMissing) {
    sortOrderBackfilledOnce = true;
    return;
  }

  const missingDocs = await ProductModel.find(missingFilter)
    .select("_id createdAt sortOrder")
    .sort({ createdAt: -1 })
    .lean();

  const ops = buildMissingSortOrderOps(missingDocs);
  if (ops.length > 0) {
    await ProductModel.bulkWrite(ops, { ordered: false });
  }
  sortOrderBackfilledOnce = true;
};

const resetSortOrderCache = () => {
  sortOrderBackfilledOnce = false;
};

module.exports = {
  ORDER_STEP,
  PRODUCT_DEFAULT_SORT,
  buildMissingSortOrderOps,
  rebalanceOrderedDocs,
  computeReorderUpdates,
  ensureProductSortOrders,
  resetSortOrderCache,
};
