// A space's progress log: free-form lines from its agents (the space-log command) and from you.
// No Herdr imports, so node can test it.

/** The space a log item belongs to: the one it names, else its terminal's agent (or the agent
 *  that started it, up the parent chain), else the tab its pane is in; null when unknown. */
export function spaceOf(item, { agents, terminals, panes, spaces }) {
  if (item.space) return item.space;
  const parentOf = new Map(terminals.map((t) => [t.address, t.parent]));
  for (let t = item.terminal, hops = 0; t && hops < 20; t = parentOf.get(t), hops++) {
    const agent = agents.find((a) => a.address === t);
    if (agent) return agent.space;
    const pane = panes.find((p) => p.terminal === t);
    const space = pane && spaces.find((s) => s.tabs.some((tab) => tab.id === pane.tab));
    if (space) return space.id;
  }
  return null;
}

/** Entries plus new items, in time order: an item already there is skipped, a delete removes its line. */
export function merge(entries, items) {
  const gone = new Set(items.filter((i) => i.delete).map((i) => i.delete));
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const i of items) if (!i.delete && !byId.has(i.id)) byId.set(i.id, i);
  return [...byId.values()].filter((e) => !gone.has(e.id)).sort((a, b) => a.at - b.at);
}

/** The newest line, or null. */
export function latestOf(entries) {
  return entries.length ? entries[entries.length - 1] : null;
}

/** Who wrote an item: "you", a helper's name, the agent's program, or the bare terminal. */
export function whoOf(item, { agents, terminals }) {
  if (item.you) return "you";
  if (item.who) return item.who; // a line a mod writes for an outside source (GitHub)
  const t = terminals.find((x) => x.address === item.terminal);
  if (t?.name) return t.name;
  return agents.find((a) => a.address === item.terminal)?.program?.name ?? item.terminal;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "09:05" for a time today, "Nov 15" for an earlier day. */
export function clock(at, now) {
  const d = new Date(at), n = new Date(now);
  const today = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  const pad = (x) => String(x).padStart(2, "0");
  return today ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
