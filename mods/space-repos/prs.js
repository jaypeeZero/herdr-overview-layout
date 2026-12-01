// A space's pull request, from `gh pr view <branch> --json <PR_FIELDS>`: who it waits on, its
// checks, its reviews, and what changed since the last look. No Herdr imports, so node can test it.

export const PR_FIELDS = "number,url,title,state,isDraft,reviewRequests,latestReviews,statusCheckRollup";

const RUNNING_STATES = new Set(["PENDING", "EXPECTED"]);
const FAILED = new Set(["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);

// GitHub names Copilot's reviewer "Copilot" when requested and "copilot-pull-request-reviewer" when it reviews.
const personOf = (who) => {
  const name = who?.login ?? who?.name ?? who?.slug ?? "someone";
  return /copilot/i.test(name) ? "Copilot" : name;
};

/** What the PR is now: {number, url, title, open, waitingOn, checksRunning, checksFailed, reviews}. */
export function prStatus(view) {
  const checks = view.statusCheckRollup ?? [];
  const running = (c) => (c.__typename === "StatusContext" ? RUNNING_STATES.has(c.state) : c.status !== "COMPLETED");
  const failed = (c) => FAILED.has(c.__typename === "StatusContext" ? c.state : c.conclusion);
  return {
    number: view.number, url: view.url, title: view.title ?? "",
    open: view.state === "OPEN",
    waitingOn: (view.reviewRequests ?? []).map(personOf),
    checksRunning: checks.some(running),
    checksFailed: checks.filter((c) => !running(c) && failed(c)).length,
    reviews: (view.latestReviews ?? []).map((r) => ({ who: personOf(r.author), state: r.state, at: r.submittedAt, summary: reviewSummary(r.body) })),
  };
}

/** Whether the PR is open and waiting on someone else: a requested review, or checks still running. */
export function isWaiting(s) {
  return Boolean(s?.open && (s.waitingOn.length || s.checksRunning));
}

/** The card's line for what the PR waits on, or null. */
export function waitingText(s) {
  if (!isWaiting(s)) return null;
  if (s.waitingOn.length === 1) return `waiting on ${s.waitingOn[0]}'s review`;
  if (s.waitingOn.length > 1) return `waiting on reviews from ${s.waitingOn.join(", ")}`;
  return "checks running";
}

/** A review body's first line of text: HTML comments and Markdown heading marks taken off. */
export function reviewSummary(body) {
  const text = (body ?? "").replace(/<!--[\s\S]*?-->/g, "");
  const line = text.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
  return line.length > 100 ? `${line.slice(0, 99)}…` : line;
}

/** What happened between two looks at the same PR: new reviews, checks finishing. A first look, or
 *  another PR on the branch, is no news (its reviews are already on the card). */
export function prEvents(before, after) {
  if (!before || !after || before.number !== after.number) return [];
  const seen = new Set(before.reviews.map((r) => `${r.who}@${r.at}`));
  const events = after.reviews.filter((r) => !seen.has(`${r.who}@${r.at}`))
    .map((r) => ({ kind: "review", who: r.who, state: r.state, summary: r.summary }));
  if (before.checksRunning && !after.checksRunning) events.push({ kind: "checks", failed: after.checksFailed });
  return events;
}

/** The card's last news before anything new happens: the newest review, or null. */
export function lastNews(s) {
  const newest = [...s.reviews].sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  return newest ? eventText(s.number, { kind: "review", ...newest }) : null;
}

/** One line for a toast, the space's Progress, or the agent. */
export function eventText(number, e) {
  if (e.kind === "checks") return e.failed ? `PR #${number}: ${e.failed} check${e.failed === 1 ? "" : "s"} failed` : `PR #${number}'s checks passed`;
  if (e.state === "APPROVED") return `${e.who} approved PR #${number}`;
  if (e.state === "CHANGES_REQUESTED") return `${e.who} requested changes on PR #${number}`;
  return `${e.who} reviewed PR #${number}${e.summary ? `: ${e.summary}` : ""}`;
}

// A Repos row's PR, from `gh pr view <branch> --json <REPO_PR_FIELDS>` and the logins of the
// people (not bots) who left PR comments.
export const REPO_PR_FIELDS = "number,url,state,isDraft,reviewDecision,reviewRequests,latestReviews,author";
const DRAFT_KEEPS = new Set(["Changes requested", "Has comments"]);

function openStatus(view, commenters) {
  if (view.reviewDecision === "CHANGES_REQUESTED") return "Changes requested";
  if (view.reviewDecision === "APPROVED") return "Approved";
  const reviewed = (view.latestReviews ?? []).some((r) => r.state === "COMMENTED");
  if (reviewed || commenters.some((login) => login !== view.author?.login)) return "Has comments";
  return (view.reviewRequests ?? []).length ? "Waiting review" : "Open";
}

/** A Repos row's PR: {number, url, status}, status being Merged, Closed, Changes requested,
 *  Approved, Has comments, Waiting review, or Open; a draft reads "Draft", or "Draft · " before
 *  Changes requested or Has comments. */
export function repoPr(view, commenters) {
  const status = view.state === "MERGED" ? "Merged"
    : view.state === "CLOSED" ? "Closed"
    : openStatus(view, commenters);
  const shown = view.isDraft && view.state === "OPEN"
    ? (DRAFT_KEEPS.has(status) ? `Draft · ${status}` : "Draft")
    : status;
  return { number: view.number, url: view.url, status: shown };
}
