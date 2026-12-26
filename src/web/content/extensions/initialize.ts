import "./extensions.css";

import { initializeTabs, revealContainers } from "./tabs";
import { initializeDiagrams } from "./diagrams";
export { revealContainers };

const active = new WeakMap<HTMLElement, () => void>();

// Keep wide code and tables keyboard-scrollable without adding tab stops
// to ordinary text. The content itself works without JavaScript.
export function initializeExtensions(root: HTMLElement) {
  active.get(root)?.();
  const disposeTabs = initializeTabs(root);
  const disposeDiagrams = initializeDiagrams(root);
  function revealFragment() {
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    let id: string;
    try {
      id = decodeURIComponent(hash);
    } catch {
      return;
    }
    const target = document.getElementById(id);
    if (target && root.contains(target) && revealContainers(target)) {
      target.scrollIntoView({ block: "start" });
    }
  }
  window.addEventListener("hashchange", revealFragment);
  revealFragment();
  const targets = Array.from(
    root.querySelectorAll<HTMLElement>(
      ":is(.ld-callout-body,.ld-accordion-body,.ld-card-body,.ld-tab-panel) :is(pre, table):not([tabindex])",
    ),
  );
  function update() {
    for (const target of targets) {
      if (target.scrollWidth > target.clientWidth) target.tabIndex = 0;
      else target.removeAttribute("tabindex");
    }
  }
  const observer =
    targets.length && typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(update)
      : null;
  for (const target of targets) observer?.observe(target);
  update();
  function dispose() {
    if (active.get(root) !== dispose) return;
    disposeDiagrams();
    disposeTabs();
    observer?.disconnect();
    window.removeEventListener("hashchange", revealFragment);
    for (const target of targets) target.removeAttribute("tabindex");
    active.delete(root);
  }
  active.set(root, dispose);
  return dispose;
}
