/** The Dock badge for a list of agents: how many are blocked, or null to clear it. */
export function badgeText(agentList) {
  const blocked = agentList.filter((a) => a.status === "blocked").length;
  return blocked > 0 ? String(blocked) : null;
}
