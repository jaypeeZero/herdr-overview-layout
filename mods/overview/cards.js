// What the Overview shows, from Herdr's live lists. No Herdr imports, so node can test it.

const URGENCY = { blocked: 0, done: 1, working: 2, idle: 3 };
const urgency = (status) => URGENCY[status] ?? 4;

/** Spaces with the most urgent first; equal ones keep their sidebar order. */
export function orderSpaces(spaces) {
  return [...spaces].sort((a, b) => urgency(a.status) - urgency(b.status) || a.index - b.index);
}

const LANES = [
  { id: "blocked", title: "Needs you" },
  { id: "working", title: "Working" },
  { id: "waiting", title: "Waiting on others" },
  { id: "done", title: "Done" },
  { id: "idle", title: "Idle" },
];

/**
 * The Overview's lanes, always all five, each with its spaces in sidebar order; a space with no
 * status is idle. `waitsOnOthers(spaceId)`: whether its PR waits on a review or on checks; such a
 * space that is done or idle is waiting on others instead (needing you or working comes first).
 */
export function lanesOf(spaces, waitsOnOthers = () => false) {
  const laneOf = (s) => {
    if (s.status === "blocked" || s.status === "working") return s.status;
    if (waitsOnOthers(s.id)) return "waiting";
    return s.status === "done" ? "done" : "idle";
  };
  const ordered = [...spaces].sort((a, b) => a.index - b.index);
  return LANES.map((l) => ({ ...l, spaces: ordered.filter((s) => laneOf(s) === l.id) }));
}

/**
 * The selected card after an arrow key. `at` is {lane, index}. In "columns" each lane is a column, so
 * up/down move within it and left/right go to the nearest lane with cards; "rows" swaps the arrows.
 * Moves stop at the ends; across lanes the index is kept where the other lane is long enough.
 */
export function moveIn(lanes, at, key, orientation) {
  const along = orientation === "rows" ? { left: -1, right: 1 } : { up: -1, down: 1 };
  const across = orientation === "rows" ? { up: -1, down: 1 } : { left: -1, right: 1 };
  if (key in along) {
    const last = lanes[at.lane].spaces.length - 1;
    return { lane: at.lane, index: Math.max(0, Math.min(last, at.index + along[key])) };
  }
  if (!(key in across)) return at;
  for (let lane = at.lane + across[key]; lane >= 0 && lane < lanes.length; lane += across[key]) {
    const n = lanes[lane].spaces.length;
    if (n) return { lane, index: Math.min(at.index, n - 1) };
  }
  return at;
}

/**
 * A selection that points at a card: `at` as it is when that card still exists; past the end of its
 * lane, that lane's last card; in an empty lane, the first card of the first lane with cards. With
 * no `at` yet, the shown space's card.
 */
export function placeAt(lanes, at) {
  if (!at) {
    for (let lane = 0; lane < lanes.length; lane++) {
      const index = lanes[lane].spaces.findIndex((s) => s.active);
      if (index >= 0) return { lane, index };
    }
  } else if (lanes[at.lane]?.spaces.length) {
    return { lane: at.lane, index: Math.min(at.index, lanes[at.lane].spaces.length - 1) };
  }
  const lane = lanes.findIndex((l) => l.spaces.length);
  return { lane: Math.max(0, lane), index: 0 };
}

/** What the agent says it is doing (its terminal title), or null when the title only names it. */
export function actionOf(agent) {
  const text = (agent.title ?? "").replace(/^[^\p{L}\p{N}~/\p{Ps}\p{Pi}]+/u, "").trim();
  if (!text) return null;
  const names = [agent.address, agent.program?.name, agent.program?.key].filter(Boolean).map((n) => n.toLowerCase());
  if (names.includes(text.toLowerCase())) return null;
  if (/^[~/]|^[A-Za-z]:\\/.test(text)) return null;
  return text;
}

function helperCount(address, live) {
  const kids = live.filter((t) => t.parent === address);
  return kids.reduce((n, k) => n + 1 + helperCount(k.address, live), 0);
}

/** A space's lead agents (not started by another agent of the space), each with its live helpers counted. */
export function agentRows(spaceId, agents, terminals) {
  const mine = agents.filter((a) => a.space === spaceId);
  const addresses = new Set(mine.map((a) => a.address));
  const live = terminals.filter((t) => t.state === "live");
  const parentOf = new Map(terminals.map((t) => [t.address, t.parent]));
  return mine
    .filter((a) => !addresses.has(parentOf.get(a.address)))
    .map((a) => ({ ...a, action: actionOf(a), helpers: helperCount(a.address, live) }));
}

/** An agent's live helpers (hc run children, and theirs), depth first, in address order at each level. */
export function helperTree(address, terminals) {
  const kids = (parent) => terminals.filter((t) => t.parent === parent && t.state === "live")
    .sort((a, b) => a.address.localeCompare(b.address, undefined, { numeric: true }));
  const walk = (parent, depth) => kids(parent).flatMap((t) => [
    { address: t.address, depth, name: t.name ?? t.address, status: t.status ?? "idle" },
    ...walk(t.address, depth + 1),
  ]);
  return walk(address, 1);
}

/** A path from home as ~/…; "" for none. */
export function shortPath(path, home) {
  if (!path) return "";
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

/**
 * The New space machine picker: this computer, then the other machines by name; none while this
 * computer is the only one. `machine` is what space.new takes ("" for this computer); a machine
 * whose layout is unavailable (offline, needs a login) can't take a new space.
 */
export function machineChoices(machines) {
  const others = machines.filter((m) => m.name != null).sort((a, b) => a.name.localeCompare(b.name));
  if (!others.length) return [];
  return [
    { machine: "", label: "This computer", available: true },
    ...others.map((m) => ({ machine: m.name, label: m.name, available: m.layout !== "unavailable" })),
  ];
}

/**
 * The machine a new space starts on: the picked one (null: none picked yet), else the shown
 * space's (null: this computer), as long as it can take a space; otherwise this computer ("").
 */
export function pickMachine(choices, picked, shownMachine) {
  const takes = (machine) => choices.some((c) => c.machine === machine && c.available);
  const want = picked ?? shownMachine ?? "";
  return takes(want) ? want : "";
}

/** One key per card, a to z, then null for cards past z. */
export function jumpKeys(count) {
  return Array.from({ length: count }, (_, i) => (i < 26 ? String.fromCharCode(97 + i) : null));
}

/** How long ago `start` (ms since the epoch) was, short: "<1m", "12m", "3h", "2d"; null without a start. */
export function since(start, now) {
  if (start == null) return null;
  const minutes = Math.floor((now - start) / 60e3);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}
