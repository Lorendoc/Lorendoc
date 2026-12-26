// @vitest-environment happy-dom
import { it, expect } from "vitest";
import {
  initializeExtensions,
  revealContainers,
} from "../../src/web/content/extensions/initialize";

it("reveals only the accordion ancestors of a fragment and cleans up hash navigation", () => {
  const root = document.createElement("article");
  root.innerHTML =
    '<details class="ld-accordion"><details class="ld-accordion"><h2 id="local">Heading</h2></details></details><details class="ld-accordion"></details>';
  document.body.append(root);
  const target = root.querySelector("h2");
  if (!target) throw Error("Missing heading");
  const sections = Array.from(root.querySelectorAll("details"));
  const states = () => sections.map((n) => n.open);
  const original = location.href;
  history.replaceState(null, "", "#local");
  const dispose = initializeExtensions(root);
  expect(states()).toEqual([true, true, false]);
  expect(revealContainers(target)).toBe(false);
  dispose();
  for (const section of sections) section.open = false;
  window.dispatchEvent(new Event("hashchange"));
  expect(states()).toEqual([false, false, false]);
  history.replaceState(null, "", original);
  root.remove();
});

it("scopes keyboard scrolling to overflowing callout content and disposes on refresh", () => {
  const root = document.createElement("article");
  root.innerHTML =
    '<div class="ld-callout-body"><table></table><pre tabindex="2"></pre></div><pre></pre>';
  const table = root.querySelector("table");
  if (!table) throw Error("Missing table");
  Object.defineProperty(table, "scrollWidth", { value: 300 });
  const first = initializeExtensions(root);
  const next = initializeExtensions(root);
  first();
  expect(table.tabIndex).toBe(0);
  expect(root.querySelector("pre")?.tabIndex).toBe(2);
  expect(root.lastElementChild?.hasAttribute("tabindex")).toBe(false);
  next();
  expect(table.hasAttribute("tabindex")).toBe(false);
});
