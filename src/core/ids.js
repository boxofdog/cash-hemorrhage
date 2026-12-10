// Ids for new records.

// A monotonic counter is what actually guarantees uniqueness here: a CSV import
// creates hundreds of records inside the same millisecond, and Date.now() plus a
// small random suffix collides constantly at that rate. Collisions are severe —
// transaction ids are referenced by debt payment ledgers and savings
// contributions, so a duplicate silently points at the wrong transaction.
let __idCounter = 0;

function genId(prefix) {
  __idCounter += 1;
  const ts = Date.now().toString(36);
  const seq = __idCounter.toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${ts}-${seq}-${rand}`;
}

export { genId };
