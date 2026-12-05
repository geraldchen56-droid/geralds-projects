// Vertex labels are one-based. Search the independent subsets of the residual path.
function evaluatePath(weights, selected, budget) {
  const n = weights.length;
  if (n < 1 || n > 12 || weights.some(w => !Number.isSafeInteger(w) || w <= 0) ||
      !Number.isSafeInteger(weights.reduce((a, b) => a + b, 0)) ||
      !Number.isInteger(budget) || budget < 0 || budget > n) throw Error("unavailable");
  const forced = new Set(selected);
  if (selected.some(v => !Number.isInteger(v) || v < 1 || v > n) || forced.size !== selected.length)
    throw Error("unavailable");
  if (selected.some(v => forced.has(v + 1))) throw Error("Adjacent vertices cannot both be committed.");
  if (selected.length > budget) throw Error("This selection exceeds the budget.");
  const vertices = weights.map((_, i) => i + 1);
  const covered = vertices.filter(v => forced.has(v) || forced.has(v - 1) || forced.has(v + 1));
  const residual = vertices.filter(v => !covered.includes(v));
  const committedCost = selected.reduce((sum, v) => sum + weights[v - 1], 0);
  let residualCost = -1, ties = 0, voluntary = [];
  const chosen = [];
  function visit(i, cost) {
    if (i === residual.length) {
      if (cost > residualCost) {
        residualCost = cost;
        voluntary = chosen.slice();
        ties = 1;
      } else if (cost === residualCost) ties++;
      return;
    }
    visit(i + 1, cost);
    const v = residual[i];
    if (chosen[chosen.length - 1] !== v - 1) {
      chosen.push(v);
      visit(i + 1, cost + weights[v - 1]);
      chosen.pop();
    }
  }
  visit(0, 0);
  return {covered, residual, voluntary, ties, committedCost, residualCost, total: committedCost + residualCost};
}
if (typeof module !== "undefined") module.exports = evaluatePath;
