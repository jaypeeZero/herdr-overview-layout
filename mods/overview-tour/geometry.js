// Where each layout node is on screen, worked out from the layout tree (layouts/<name>.json as
// layout() returns it) and the window's size. Herdr gives mods no node geometry, so the tour
// reproduces the layout's arithmetic: px sizes first, the rest shared by weight (1 when a node
// gives none), padding inside, gap between, hidden nodes left out, a stack showing its active
// child. No Herdr imports, so node can test it.

const sizeOf = (node) => node.size ?? {};

function split(children, length) {
  const fixed = children.reduce((sum, c) => sum + (sizeOf(c).px ?? 0), 0);
  const weights = children.reduce((sum, c) => sum + (sizeOf(c).px == null ? sizeOf(c).weight ?? 1 : 0), 0);
  const free = Math.max(0, length - fixed);
  return children.map((c) => (sizeOf(c).px != null ? sizeOf(c).px : weights ? (free * (sizeOf(c).weight ?? 1)) / weights : 0));
}

function place(node, rect, into) {
  into[node.id] = rect;
  const pad = node.padding ?? 0;
  const gap = node.gap ?? 0;
  const inner = { x: rect.x + pad, y: rect.y + pad, width: Math.max(0, rect.width - 2 * pad), height: Math.max(0, rect.height - 2 * pad) };
  const shown = (node.children ?? []).filter((c) => !c.hidden);
  if (node.type === "stack") {
    const active = shown.find((c) => c.id === node.active) ?? shown[0];
    if (active) place(active, inner, into);
    return;
  }
  if (node.type !== "row" && node.type !== "column") return;
  const across = node.type === "row";
  const length = (across ? inner.width : inner.height) - gap * Math.max(0, shown.length - 1);
  const lengths = split(shown, length);
  let at = across ? inner.x : inner.y;
  shown.forEach((child, i) => {
    const r = across
      ? { x: at, y: inner.y, width: lengths[i], height: inner.height }
      : { x: inner.x, y: at, width: inner.width, height: lengths[i] };
    place(child, r, into);
    at += lengths[i] + gap;
  });
}

/** Each shown node's {x, y, width, height}, by id, in the same units as `size`. */
export function placeNodes(tree, size) {
  const into = {};
  if (tree) place(tree, { x: 0, y: 0, width: size.width, height: size.height }, into);
  return into;
}
