// The fold-open inbox badge used on the Transactions tab.

// Open/closed state for the Transactions tab's label inbox. It only sets a class
// and ARIA; the stylesheet does the motion. Uses nothing but the methods
// Obsidian adds to every element (toggleClass, setAttr, setText), so the same
// function runs unchanged in a plain browser under test.
function bindInboxToggle({ inbox, badge, action }, { open = false, onChange = null } = {}) {
  let state = !!open;
  const apply = () => {
    inbox.toggleClass("budget-inbox-open", state);
    badge.setAttr("aria-expanded", state ? "true" : "false");
    if (action) action.setText(state ? "Hide" : "Review");
  };
  apply();
  badge.addEventListener("click", () => {
    state = !state;
    apply();
    if (onChange) onChange(state);
  });
  return { isOpen: () => state };
}

export { bindInboxToggle };
