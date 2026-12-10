// Whether this is the phone app.

import { Platform } from "obsidian";

// Obsidian sets .is-mobile on <body>; Platform is the documented API but guard
// it in case an older desktop build doesn't expose it.
function isMobileApp() {
  try {
    if (Platform && typeof Platform.isMobile === "boolean") return Platform.isMobile;
  } catch (e) {
    /* fall through */
  }
  return document.body.classList.contains("is-mobile");
}

export { isMobileApp };
