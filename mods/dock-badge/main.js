// Puts the number of agents that need you on the Dock icon. Draws nothing.

import { View, div } from "gpui-kit";
import { agents, setBadge } from "herdr";
import { badgeText } from "./badge.js";

export default class DockBadge extends View {
  init() {
    this.shown = undefined;
  }

  // render runs whenever agents() changes, so no timer is needed.
  render() {
    const text = badgeText(agents());
    if (text !== this.shown) {
      setBadge(text);
      this.shown = text;
    }
    return div();
  }

  async close() {
    setBadge(null);
  }
}
