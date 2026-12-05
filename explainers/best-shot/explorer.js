const el = id => document.getElementById(id);
const examples = {none: [], center: [3], second: [2]};
const small = [1, 6, 1, 6, 1];
let isPilot, weights, selected, stage = 3;
const setText = a => a.length ? "{" + a.join(", ") + "}" : "∅";
const option = (value, label) => new Option(label, value);
function openView(usePilot) {
  isPilot = usePilot;
  weights = isPilot ? pilot.weights : small;
  el("mode").replaceChildren(...(isPilot ? [option("csv", "Optimal CSV placement")] :
    [option("none", "No commitments"), option("center", "Commit vertex 3"), option("second", "Commit vertex 2")]),
    option("manual", "Manual selection"));
  const budgets = isPilot ? pilot.rows.map(r => r.k) : [0, 1, 2, 3];
  el("budget").replaceChildren(...budgets.map(k => option(k, k)));
  el("budget").value = isPilot ? 0 : 1;
  el("plot").hidden = !isPilot;
  el("five").setAttribute("aria-pressed", !isPilot);
  el("pilotView").setAttribute("aria-pressed", isPilot);
  stage = 3;
  applyPlacement();
}
function applyPlacement() {
  const mode = el("mode").value, k = Number(el("budget").value);
  if (mode === "csv") selected = pilot.rows.find(r => r.k === k)?.selected;
  else if (mode !== "manual") {
    selected = examples[mode];
    if (selected.length > k) el("budget").value = selected.length;
  } else if (!selected || selected.length > k) selected = [];
  draw();
}
function toggleVertex(v) {
  const next = selected.includes(v) ? selected.filter(i => i !== v) : [...selected, v].sort((a,b) => a-b);
  try { evaluatePath(weights, next, Number(el("budget").value)); }
  catch (e) { el("error").textContent = e.message; return; }
  selected = next;
  draw();
  el("path").children[v-1].firstChild.focus();
}
function draw() {
  const mode = el("mode").value, k = Number(el("budget").value);
  const manual = mode === "manual", csv = mode === "csv";
  el("error").textContent = "";
  el("budget").disabled = !isPilot && !manual;
  el("source").textContent = (csv ? "Exact CSV lookup · Witness calculated exactly" : "Exact small-instance calculation") +
    " · " + (selected?.length ?? 0) + " of " + k + " commitments used";
  el("hint").textContent = manual ? "Select a vertex to add or remove its commitment. Each w is a provision cost." : "Each vertex shows its label, provision cost (w), and role at this stage.";
  Array.from(el("steps").children).forEach((button,i) => button.setAttribute("aria-pressed", i === stage));
  el("path").replaceChildren();
  if (isPilot) drawPlot(k, csv);
  let r;
  try {
    r = evaluatePath(weights, selected, k);
    if (csv && r.total !== pilot.rows.find(row => row.k === k)?.total) throw Error();
  } catch {
    for (const id of ["fixed","remaining","total","story","witness"]) el(id).textContent = "unavailable";
    return;
  }
  weights.forEach((weight, i) => {
    const v = i+1, forced = selected.includes(v);
    let role = "Open";
    if (forced) role = "Committed";
    else if (stage === 3) role = r.voluntary.includes(v) ? "Voluntary" : "Free-rider";
    else if (stage === 2) role = r.residual.includes(v) ? "Residual" : "Removed";
    else if (stage === 1 && r.covered.includes(v)) role = "Covered";
    const box = document.createElement("div");
    box.className = "vertex";
    if (stage === 2 && !(r.residual.includes(v) && r.residual.includes(v + 1))) box.classList.add("gap");
    const node = document.createElement(manual ? "button" : "span");
    node.className = "node " + role.toLowerCase();
    node.textContent = v;
    if (manual) {
      node.setAttribute("aria-label", "Vertex " + v + ", cost " + weight + ", " + role);
      node.setAttribute("aria-pressed", forced);
      node.onclick = () => toggleVertex(v);
    }
    const cost = document.createElement("small"), label = document.createElement("small");
    cost.textContent = "w = " + weight;
    label.className = "role";
    label.textContent = role;
    box.append(node, cost, label);
    el("path").append(box);
  });
  const witness = [...selected, ...r.voluntary].sort((a,b) => a-b);
  el("story").textContent = [
    "The planner fixes " + setText(selected) + " as providers. Their cost is " + r.committedCost + ".",
    "The commitments cover themselves and their immediate neighbors. Their closed neighborhood is " + setText(r.covered) + ".",
    "Removing that closed neighborhood leaves " + setText(r.residual) + ". Only edges between surviving neighbors remain.",
    "Voluntary providers " + setText(r.voluntary) + " attain the largest residual cost. Together with the commitments they cover the whole path."
  ][stage];
  el("fixed").textContent = r.committedCost;
  el("remaining").textContent = r.residualCost;
  el("total").textContent = r.total;
  el("witness").textContent = (r.ties === 1 ? "Unique worst equilibrium" : "Tied · One of " + r.ties + " worst equilibria") +
    " · Providers " + setText(witness) + ". Voluntary providers " + setText(r.voluntary) + ".";
}
function drawPlot(k, csv) {
  const max = Math.max(...pilot.rows.map(r => r.total));
  el("bars").replaceChildren(...pilot.rows.map(row => {
    const b = document.createElement("button"), bar = document.createElement("span");
    b.setAttribute("aria-label", "Budget " + row.k + ", optimal worst cost " + row.total);
    b.setAttribute("aria-pressed", csv && k === row.k);
    bar.className = "bar";
    bar.style.height = 120 * row.total / max + "px";
    b.append(row.total, bar, "k=" + row.k);
    b.onclick = () => {
      el("mode").value = "csv";
      el("budget").value = row.k;
      applyPlacement();
      el("bars").children[pilot.rows.indexOf(row)].focus();
    };
    return b;
  }));
}
el("five").onclick = () => openView(false);
el("pilotView").onclick = () => openView(true);
el("mode").onchange = applyPlacement;
el("budget").onchange = () => {
  const cleared = el("mode").value === "manual" && selected.length > Number(el("budget").value);
  applyPlacement();
  if (cleared) el("error").textContent = "Selection cleared because it exceeded the new budget.";
};
Array.from(el("steps").children).forEach((button,i) => button.onclick = () => {stage = i; draw();});
openView(false);
