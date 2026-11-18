import { test } from "node:test";
import assert from "node:assert/strict";
import { badgeText } from "./badge.js";

test("badgeText counts agents that need you", () => {
  const list = [{ status: "blocked" }, { status: "working" }, { status: "blocked" }, { status: "done" }];
  assert.equal(badgeText(list), "2");
});

test("badgeText clears the badge when no agent needs you", () => {
  assert.equal(badgeText([{ status: "working" }, { status: "idle" }]), null);
  assert.equal(badgeText([]), null);
});
