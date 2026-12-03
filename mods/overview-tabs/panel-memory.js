// A panel's state, remembered per space. `follow` is called on every render with the space
// shown and the panel's state now; it says which state to restore when the shown space changed,
// and saves the state the person leaves the panel in.
//
// memo: { space, pending, saved }
//   space   the space id last seen (undefined before the first render)
//   pending { want, until } while a restore is on its way: the state shown until then is the
//           old space's, not a choice made in the new one
//   saved   { [spaceId]: state }

const RESTORE_WAIT_MS = 1000;

/**
 * Next memo for this render, the state to restore (`apply`, undefined: none), and whether
 * `saved` changed. `restore(stored, now)` turns a saved state into the one to show, null when
 * it no longer applies; `fallback(now)` is the state for a space with none; `same` compares two.
 */
export function follow(memo, { space, now, at, restore = (s) => s, fallback = () => null, same = Object.is }) {
  if (space !== memo.space) {
    const first = memo.space === undefined;
    memo = { ...memo, space, pending: null };
    // The first render keeps the panel as the app opened it, unless this space saved a state.
    if (!(first && !(space in memo.saved))) {
      const stored = memo.saved[space];
      const want = (stored == null ? null : restore(stored, now)) ?? fallback(now);
      if (!same(want, now)) return { memo: { ...memo, pending: { want, until: at + RESTORE_WAIT_MS } }, apply: want, changed: false };
    }
  }
  if (memo.pending) {
    if (!same(memo.pending.want, now) && at < memo.pending.until) return { memo, changed: false };
    memo = { ...memo, pending: null };
  }
  if (space in memo.saved && same(memo.saved[space], now)) return { memo, changed: false };
  return { memo: { ...memo, saved: { ...memo.saved, [space]: now } }, changed: true };
}

// The Markdown panel's state: { open, px }.
export const markdown = {
  same: (a, b) => a?.open === b?.open && a?.px === b?.px,
  fallback: (now) => ({ open: false, px: now.px }),
  // A width that isn't a positive number keeps the width it has now.
  restore: (s, now) => (typeof s?.open === "boolean" ? { open: s.open, px: Number.isFinite(s.px) && s.px > 0 ? s.px : now.px } : null),
};
