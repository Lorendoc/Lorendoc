// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { initializeExtensions } from "../../src/web/content/extensions/initialize";

const root = document.createElement("article");
const group =
  '<div class="ld-tabs"><div class="ld-tab-panel"><div class="ld-tab-label">A</div><pre><code>one</code></pre></div><div class="ld-tab-panel"><div class="ld-tab-label">B</div><pre><code>two</code></pre></div></div>';
const tabs = () =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
const selected = () => tabs().map((t) => t.getAttribute("aria-selected"));
let dispose: () => void;
afterEach(() => {
  dispose();
  root.remove();
  history.replaceState(null, "", location.pathname);
  vi.restoreAllMocks();
});

it("associates distinct controls, wraps focus locally and restores fallback on disposal", () => {
  root.innerHTML = '<h2 id="ld-tab-1">Existing</h2>' + group + group;
  document.body.append(root);
  const first = initializeExtensions(root);
  dispose = initializeExtensions(root);
  first();
  expect(selected()).toEqual(["true", "false", "true", "false"]);
  expect(
    new Set(Array.from(root.querySelectorAll("[id]"), (el) => el.id)).size,
  ).toBe(9);
  for (const tab of tabs()) {
    const panel = document.getElementById(
      tab.getAttribute("aria-controls") ?? "",
    );
    expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
    expect(panel?.hidden).toBe(tab.tabIndex !== 0);
  }
  const key = (from: number, key: string, to: number) => {
    tabs()[from]?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true }),
    );
    expect(document.activeElement).toBe(tabs()[to]);
    expect(tabs()[to]?.tabIndex).toBe(0);
  };
  key(0, "ArrowLeft", 1);
  key(1, "ArrowRight", 0);
  key(0, "End", 1);
  key(1, "Home", 0);
  tabs()[3]?.click();
  expect(selected()).toEqual(["true", "false", "false", "true"]);
  dispose();
  expect(root.querySelector("[hidden], [role]")).toBeNull();
});

it("reveals hidden fragments through accordions on load and hash changes", () => {
  root.innerHTML =
    '<details class="ld-accordion">' +
    group
      .replace("<pre>", '<h2 id="first">First</h2><pre>')
      .replace(
        "two</code></pre>",
        'two</code></pre><details class="ld-accordion"><h2 id="second">Second</h2></details>',
      ) +
    "</details>";
  document.body.append(root);
  history.replaceState(null, "", "#second");
  dispose = initializeExtensions(root);
  expect(selected()).toEqual(["false", "true"]);
  expect(root.querySelectorAll("details[open]")).toHaveLength(2);
  history.replaceState(null, "", "#first");
  window.dispatchEvent(new Event("hashchange"));
  expect(selected()).toEqual(["true", "false"]);
});

it("copies only active code in Preview and avoids duplicate Viewer controls", () => {
  root.innerHTML = group.replace("ld-tabs", "ld-tabs ld-code-tabs");
  const write = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockResolvedValue(undefined);
  dispose = initializeExtensions(root);
  tabs()[1]?.click();
  root.querySelectorAll<HTMLButtonElement>(".ld-tab-copy").forEach((button) => {
    button.click();
  });
  expect(write.mock.calls).toEqual([["two"]]);
  dispose();
  root.querySelectorAll("pre").forEach((pre) => {
    pre.insertAdjacentHTML(
      "beforebegin",
      '<button class="code-copy">Copy</button>',
    );
  });
  dispose = initializeExtensions(root);
  expect(root.querySelector(".ld-tab-copy")).toBeNull();
});

it("replaces the preview 100 times without accumulating tab controls or global listeners", () => {
  const add = vi.spyOn(window, "addEventListener");
  const remove = vi.spyOn(window, "removeEventListener");
  try {
    for (let i = 0; i < 100; i++) {
      root.innerHTML = group;
      dispose = initializeExtensions(root);
    }
    expect(root.querySelectorAll('[role="tab"]')).toHaveLength(2);
    dispose();
    expect(root.querySelector("[hidden], [role=tablist]")).toBeNull();
    const handlers = (calls: unknown[][]) =>
      calls
        .filter(([name]) => name === "hashchange")
        .map(([, handler]) => handler);
    const added = handlers(add.mock.calls);
    expect(added).toHaveLength(100);
    expect(handlers(remove.mock.calls)).toEqual(added);
  } finally {
    add.mockRestore();
    remove.mockRestore();
  }
});
