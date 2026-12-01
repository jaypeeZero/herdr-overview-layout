import { test } from "node:test";
import assert from "node:assert/strict";
import { prStatus, waitingText, isWaiting, prEvents, reviewSummary, eventText, lastNews, repoPr } from "./prs.js";

test("the card's last news is the newest review, or none before one lands", () => {
  const older = { author: { login: "ana" }, state: "APPROVED", submittedAt: "2026-11-18T10:00:00Z", body: "" };
  const newer = { author: { login: "copilot-pull-request-reviewer" }, state: "COMMENTED", submittedAt: "2026-11-18T17:40:45Z", body: "### Looks fine" };
  assert.equal(lastNews(prStatus(view({ latestReviews: [newer, older] }))), "Copilot reviewed PR #54: Looks fine");
  assert.equal(lastNews(prStatus(view())), null);
});

const view = (over = {}) => ({
  number: 54, url: "https://github.com/o/r/pull/54", title: "Split tests", state: "OPEN", isDraft: false,
  reviewRequests: [], latestReviews: [], statusCheckRollup: [], ...over,
});
const copilotReview = { author: { login: "copilot-pull-request-reviewer" }, state: "COMMENTED", submittedAt: "2026-11-18T17:40:45Z",
  body: "<!-- ccr-overview-v2 -->\n\n### 🟢 Approval recommended\n\nNo active review issues block the refactor." };

test("a requested reviewer is someone the PR waits on; Copilot reads as Copilot", () => {
  const s = prStatus(view({ reviewRequests: [{ __typename: "Bot", login: "Copilot" }, { __typename: "User", login: "ana" }, { __typename: "Team", name: "web" }] }));
  assert.deepEqual(s.waitingOn, ["Copilot", "ana", "web"]);
  assert.equal(waitingText(s), "waiting on reviews from Copilot, ana, web");
});

test("a PR with one requested reviewer waits on that review", () => {
  assert.equal(waitingText(prStatus(view({ reviewRequests: [{ login: "Copilot" }] }))), "waiting on Copilot's review");
});

test("checks that haven't finished keep a PR waiting; finished ones don't", () => {
  const running = prStatus(view({ statusCheckRollup: [{ __typename: "CheckRun", status: "IN_PROGRESS" }, { __typename: "StatusContext", state: "SUCCESS" }] }));
  assert.equal(running.checksRunning, true);
  assert.equal(waitingText(running), "checks running");
  const pending = prStatus(view({ statusCheckRollup: [{ __typename: "StatusContext", state: "PENDING" }] }));
  assert.equal(pending.checksRunning, true);
  const done = prStatus(view({ statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" }] }));
  assert.equal(done.checksRunning, false);
  assert.equal(isWaiting(done), false);
});

test("failed checks are counted", () => {
  const s = prStatus(view({ statusCheckRollup: [
    { __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" },
    { __typename: "StatusContext", state: "ERROR" },
    { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" },
  ] }));
  assert.equal(s.checksFailed, 2);
});

test("only an open PR waits; a merged or closed one does not", () => {
  assert.equal(isWaiting(prStatus(view({ reviewRequests: [{ login: "Copilot" }] }))), true);
  assert.equal(isWaiting(prStatus(view({ state: "MERGED", reviewRequests: [{ login: "Copilot" }] }))), false);
});

test("a review's summary is its first line of text, without HTML comments or heading marks", () => {
  assert.equal(reviewSummary(copilotReview.body), "🟢 Approval recommended");
  assert.equal(reviewSummary(""), "");
});

test("a review that wasn't there last time is news; one seen before is not", () => {
  const before = prStatus(view({ reviewRequests: [{ login: "Copilot" }] }));
  const after = prStatus(view({ latestReviews: [copilotReview] }));
  assert.deepEqual(prEvents(before, after), [{ kind: "review", who: "Copilot", state: "COMMENTED", summary: "🟢 Approval recommended" }]);
  assert.deepEqual(prEvents(after, after), []);
});

test("checks finishing is news, with how many failed", () => {
  const running = prStatus(view({ statusCheckRollup: [{ __typename: "CheckRun", status: "IN_PROGRESS" }] }));
  const failed = prStatus(view({ statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" }] }));
  assert.deepEqual(prEvents(running, failed), [{ kind: "checks", failed: 1 }]);
});

test("the first look at a PR, and another PR on the branch, are not news", () => {
  const s = prStatus(view({ latestReviews: [copilotReview] }));
  assert.deepEqual(prEvents(null, s), []);
  assert.deepEqual(prEvents(prStatus(view({ number: 12 })), s), []);
});

test("news reads as one line naming the PR", () => {
  assert.equal(eventText(54, { kind: "review", who: "Copilot", state: "COMMENTED", summary: "🟢 Approval recommended" }), "Copilot reviewed PR #54: 🟢 Approval recommended");
  assert.equal(eventText(54, { kind: "review", who: "ana", state: "APPROVED", summary: "" }), "ana approved PR #54");
  assert.equal(eventText(54, { kind: "review", who: "ana", state: "CHANGES_REQUESTED", summary: "" }), "ana requested changes on PR #54");
  assert.equal(eventText(54, { kind: "checks", failed: 0 }), "PR #54's checks passed");
  assert.equal(eventText(54, { kind: "checks", failed: 2 }), "PR #54: 2 checks failed");
});

const repoView = (over = {}) => ({
  number: 64, url: "https://github.com/o/r/pull/64", state: "OPEN", isDraft: false, reviewDecision: "",
  reviewRequests: [], latestReviews: [], author: { login: "me" }, ...over,
});

test("a Repos row's PR is its number, its link, and one status word", () => {
  assert.deepEqual(repoPr(repoView({ reviewDecision: "APPROVED" }), []), { number: 64, url: "https://github.com/o/r/pull/64", status: "Approved" });
});

test("a merged or closed PR reads as that, whatever its reviews say", () => {
  assert.equal(repoPr(repoView({ state: "MERGED", reviewDecision: "CHANGES_REQUESTED" }), ["ana"]).status, "Merged");
  assert.equal(repoPr(repoView({ state: "CLOSED", reviewDecision: "APPROVED" }), []).status, "Closed");
});

test("an open PR's status is the first of: changes requested, approved, has comments, waiting review, open", () => {
  const status = (over, commenters = []) => repoPr(repoView(over), commenters).status;
  assert.equal(status({ reviewDecision: "CHANGES_REQUESTED", latestReviews: [{ state: "COMMENTED" }] }), "Changes requested");
  assert.equal(status({ reviewDecision: "APPROVED" }, ["ana"]), "Approved");
  assert.equal(status({ latestReviews: [{ state: "COMMENTED" }], reviewRequests: [{ login: "bob" }] }), "Has comments");
  assert.equal(status({ reviewRequests: [{ login: "bob" }] }), "Waiting review");
  assert.equal(status({}), "Open");
});

test("a PR comment counts only from someone other than the PR's author", () => {
  assert.equal(repoPr(repoView(), ["ana"]).status, "Has comments");
  assert.equal(repoPr(repoView(), ["me"]).status, "Open");
});

test("a draft shows Draft, keeping only changes requested or comments after it", () => {
  const status = (over, commenters = []) => repoPr(repoView({ isDraft: true, ...over }), commenters).status;
  assert.equal(status({ reviewDecision: "CHANGES_REQUESTED" }), "Draft · Changes requested");
  assert.equal(status({}, ["ana"]), "Draft · Has comments");
  assert.equal(status({ reviewDecision: "APPROVED" }), "Draft");
  assert.equal(status({ reviewRequests: [{ login: "bob" }] }), "Draft");
  assert.equal(status({}), "Draft");
});
