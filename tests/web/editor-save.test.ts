/** @vitest-environment happy-dom */

import { redo, undo } from "@codemirror/commands";
import { EditorView } from "@codemirror/view";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

import { App } from "../../src/web/App.tsx";
import * as api from "../../src/web/client/api.ts";
import type { DocumentPayload } from "../../src/web/types.ts";

const page = { id: "intro", slug: "intro", file: "intro.md", title: "Intro" };
const other = { id: "next", slug: "next", file: "next.md", title: "Next" };
const project = { slug: "docs", title: "Docs", createdAt: "", updatedAt: "" };
let root: Root;
let selectionChangeTimer: ReturnType<typeof setTimeout> | undefined;

function find(selector: string) {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error("Missing " + selector);
  return element;
}

async function run(action: () => void) {
  await act(async () => {
    action();
    await Promise.resolve();
  });
}

function editor() {
  const view = EditorView.findFromDOM(find(".cm-content"));
  if (!view) throw new Error("Missing CodeMirror");
  return view;
}

async function mount(
  content = "abc",
  assets: Awaited<ReturnType<typeof api.listAssets>> = [],
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const dispatch = document.dispatchEvent.bind(document);
  // Browsers schedule selectionchange after the current update. happy-dom
  // dispatches it synchronously, which can reenter a CodeMirror transaction.
  vi.spyOn(document, "dispatchEvent").mockImplementation((event) => {
    if (event.type !== "selectionchange") return dispatch(event);
    if (selectionChangeTimer === undefined) {
      selectionChangeTimer = setTimeout(() => {
        selectionChangeTimer = undefined;
        dispatch(event);
      }, 0);
    }
    return true;
  });
  window.history.replaceState(null, "", "/projects/docs/pages/intro");
  vi.spyOn(api, "listProjects").mockResolvedValue([project]);
  vi.spyOn(api, "getNavigation").mockResolvedValue({
    project,
    navigation: { schemaVersion: 1, items: [page, other] },
  });
  vi.spyOn(api, "listAssets").mockResolvedValue(assets);
  vi.spyOn(api, "getDocument").mockResolvedValue({
    ...page,
    content,
    revision: "r1",
  });
  let resolve!: (value: DocumentPayload) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<DocumentPayload>((accept, fail) => {
    resolve = accept;
    reject = fail;
  });
  const pending = { promise, resolve, reject };
  const save = vi
    .spyOn(api, "saveDocument")
    .mockReturnValueOnce(pending.promise);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await run(() => {
    root.render(createElement(App));
  });
  return { view: editor(), save, pending };
}

afterEach(async () => {
  await run(() => {
    root.unmount();
  });
  clearTimeout(selectionChangeTimer);
  selectionChangeTimer = undefined;
  document.body.replaceChildren();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function shortcut() {
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key: "s", ctrlKey: true }),
  );
}

it("saves a visual callout title without changing surrounding line endings", async () => {
  const source = "Before\r\n\r\n:::info\r\nBody\r\n:::\n\nAfter";
  const { save } = await mount(source);
  await run(() => {
    const input = find('[aria-label="Callout title"]') as HTMLInputElement;
    input.value = "Новости";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await run(shortcut);
  expect(save).toHaveBeenCalledWith(
    "docs",
    "intro",
    source.replace(":::info", ":::info[Новости]"),
    "r1",
  );
});

it("allows opening the paragraph selector and changing a heading back", async () => {
  const { view } = await mount();
  const select = find('[aria-label="Paragraph style"]') as HTMLSelectElement;
  expect(
    select.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    ),
  ).toBe(true);
  for (const level of ["2", "0"]) {
    await run(() => {
      select.value = level;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(view.state.doc.toString()).toBe(level === "2" ? "## abc" : "abc");
  }
});

it("leaves no empty link on blur or cancel and links the original selection", async () => {
  const { view } = await mount();
  const open = () =>
    run(() => {
      find('[title="Link"]').click();
    });
  await open();
  await run(() => {
    find('[aria-label="Link URL"]').blur();
  });
  expect(document.querySelector(".link-entry")).toBeNull();
  await open();
  await run(() => {
    find('[aria-label="Cancel link"]').click();
  });
  expect(view.state.doc.toString()).toBe("abc");
  await run(() => {
    view.dispatch({ selection: { anchor: 0, head: 2 } });
  });
  await open();
  await run(() => {
    (find('[aria-label="Link URL"]') as HTMLInputElement).value = "/docs";
    find(".link-entry").dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
  expect(view.state.doc.toString()).toBe("[ab](/docs)c");
});

it("submits a custom link label on Enter and cancels a second link on Escape", async () => {
  const { view } = await mount("");
  const open = async () => {
    await run(() => {
      find('[title="Link"]').click();
    });
    (find('[aria-label="Link URL"]') as HTMLInputElement).value =
      "https://example.org/a(b)";
    (find('[aria-label="Link text"]') as HTMLInputElement).value =
      "Read [more]";
  };
  for (const key of ["Enter", "Escape"]) {
    await open();
    await run(() => {
      find('[aria-label="Link text"]').dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });
    expect(document.querySelector(".link-entry")).toBeNull();
    expect(view.state.doc.toString()).toBe(
      "[Read \\[more\\]](https://example.org/a%28b%29)",
    );
  }
});

it("uses the URL as the visible text on checkmark submit", async () => {
  const { view } = await mount("");
  await run(() => {
    find('[title="Link"]').click();
  });
  await run(() => {
    (find('[aria-label="Link URL"]') as HTMLInputElement).value =
      "https://example.org";
    find('[aria-label="Insert link"]').click();
  });
  expect(view.state.doc.toString()).toBe(
    "[https://example.org](https://example.org)",
  );
  expect(find(".cm-content").textContent).toBe("https://example.org");
});

it("separates a freshly typed prefix without splitting an existing label", async () => {
  const { view } = await mount("[Test](/docs)");
  for (const text of ["a", "b", " "]) {
    await run(() => {
      view.dispatch({
        ...view.state.replaceSelection(text),
        userEvent: "input.type",
      });
    });
  }
  expect(view.state.doc.toString()).toBe("ab [Test](/docs)");
});

it.each([
  ["Backspace", 13, 13, "[Tes](/docs)"],
  ["Delete", 0, 0, "[est](/docs)"],
  ["Delete", 0, 3, "[st](/docs)"],
  ["Backspace", 13, 3, "[Te](/docs)"],
  ["Backspace", 1, 13, ""],
  ["Delete", 1, 5, ""],
  ["Backspace", 5, 1, ""],
] as const)(
  "handles %s across %i..%i in a visual link",
  async (key, anchor, head, expected) => {
    const { view } = await mount("[Test](/docs)");
    await run(() => {
      view.dispatch({ selection: { anchor, head } });
      view.contentDOM.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    });
    expect(view.state.doc.toString()).toBe(expected);
    await run(() => {
      undo(view);
    });
    expect(view.state.doc.toString()).toBe("[Test](/docs)");
  },
);

it("removes a link from the menu without deleting its label", async () => {
  const { view } = await mount("See [Test](/docs) here");
  await run(() => {
    find("[data-link-from]").click();
  });
  await clickButton(".unlink-button", "Remove link");
  expect(view.state.doc.toString()).toBe("See Test here");
});

const inlineMarkers = [
  ["**", "**"],
  ["*", "*"],
  ["~~", "~~"],
  ["~~***", "***~~"],
  ["**~~*", "*~~**"],
  ["`", "`"],
  ["**`", "`**"],
  ["*`", "`*"],
  ["~~`", "`~~"],
  ["~~***`", "`***~~"],
  ["``", "``"],
] as const;

it.each(inlineMarkers)(
  "keeps typed characters inside %s and separates surrounding words",
  async (open, close) => {
    const { view } = await mount(open + "Word" + close);
    const type = async (text: string) => {
      await run(() => {
        view.dispatch({
          ...view.state.replaceSelection(text),
          userEvent: "input.type",
        });
      });
    };
    for (const text of ["p", " ", "a"]) await type(text);
    await run(() => {
      view.dispatch({ selection: { anchor: view.state.doc.length } });
    });
    for (const text of ["b", " ", "x"]) await type(text);
    expect(view.state.doc.toString()).toBe(
      "p " + open + "aWordb" + close + " x",
    );
  },
);

it.each(inlineMarkers)(
  "deletes visible characters and removes all %s markers with the last one",
  async (open, close) => {
    const { view } = await mount("A " + open + "Word" + close + " B");
    const erase = async (key: string, anchor: number, head = anchor) => {
      await run(() => {
        view.dispatch({ selection: { anchor, head } });
        view.contentDOM.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
    };
    await erase("Backspace", view.state.doc.length - 2);
    expect(view.state.doc.toString()).toBe("A " + open + "Wor" + close + " B");
    await erase("Delete", 2, 2 + open.length + 2);
    expect(view.state.doc.toString()).toBe("A " + open + "r" + close + " B");
    await erase("Delete", 2);
    expect(view.state.doc.toString()).toBe("A  B");
    await run(() => {
      undo(view);
    });
    expect(view.state.doc.toString()).toContain(open);
  },
);

it("formats only the selected word in inline code and merges it back", async () => {
  const { view } = await mount("Before `Inline text here` after");
  await run(() => {
    view.dispatch({ selection: { anchor: 15, head: 19 } });
  });
  for (const [button, open, close] of [
    ["B", "**", "**"],
    ["I", "***", "***"],
    ["S", "~~***", "***~~"],
    ["B", "~~*", "*~~"],
    ["S", "*", "*"],
    ["I", "", ""],
  ] as const) {
    await clickButton(".toolbar button", button);
    expect(view.state.doc.toString()).toBe(
      open
        ? "Before `Inline `" + open + "`text`" + close + "` here` after"
        : "Before `Inline text here` after",
    );
    const range = view.state.selection.main;
    expect(view.state.sliceDoc(range.from, range.to)).toBe("text");
    expect(find(".cm-content").textContent).toBe(
      "Before Inline text here after",
    );
  }
});

it("keeps literal operators in code when styling the whole span", async () => {
  const { view } = await mount("`**literal**`");
  await run(() => {
    view.dispatch({ selection: { anchor: 1, head: 12 } });
  });
  await clickButton(".toolbar button", "B");
  expect(view.state.doc.toString()).toBe("**`**literal**`**");
  expect(find(".cm-md-strong").textContent).toContain("**literal**");
});

it("extends a visual link label on both edges and exits on a space", async () => {
  const { view } = await mount("[google.com2](google.com)");
  const type = async (text: string) => {
    await run(() => {
      view.dispatch({
        ...view.state.replaceSelection(text),
        userEvent: "input.type",
      });
    });
  };
  await run(() => {
    view.dispatch({ selection: { anchor: view.state.doc.length } });
  });
  await type("3");
  await type("4");
  await type(" ");
  await type("outside");
  expect(view.state.doc.toString()).toBe("[google.com234](google.com) outside");
  await run(() => {
    view.dispatch({ selection: { anchor: 0 } });
  });
  await type("www.");
  expect(view.state.doc.toString()).toBe(
    "[www.google.com234](google.com) outside",
  );
  await clickButton(".mode-switch button", "Source");
  await run(() => {
    view.dispatch({ selection: { anchor: 0 } });
  });
  await type("plain");
  expect(view.state.doc.toString()).toBe(
    "plain[www.google.com234](google.com) outside",
  );
});

it("edits only the clicked adjacent link and preserves its optional title", async () => {
  const first = "[google.com](google.com)";
  const source = first + '[google.com-text](google.com "Search")';
  const { view } = await mount(source);
  const open = async () => {
    await run(() => {
      find('[data-link-from="' + String(first.length) + '"]').click();
    });
  };
  await open();
  expect(find(".link-entry label:first-child").textContent).toBe("Link URL");
  expect(find(".link-entry label:nth-child(2)").textContent).toBe("Link text");
  const input = (name: string) =>
    find('.link-entry [name="' + name + '"]') as HTMLInputElement;
  expect(input("url").value).toBe("google.com");
  expect(input("label").value).toBe("google.com-text");
  await run(() => {
    input("label").value = "Discard";
    find('[aria-label="Cancel link"]').click();
  });
  expect(view.state.doc.toString()).toBe(source);
  await open();
  await run(() => {
    input("url").value = "https://example.org";
    input("label").value = "Example";
    find('[aria-label="Update link"]').click();
  });
  expect(view.state.doc.toString()).toBe(
    first + '[Example](https://example.org "Search")',
  );
  // happy-dom emits synchronous selectionchange during CodeMirror's undo.
  view.contentDOM.blur();
  await run(() => {
    undo(view);
  });
  expect(view.state.doc.toString()).toBe(source);
});

it("updates the existing link on Enter after save cleans up earlier Markdown", async () => {
  const { view, save } = await mount("[](old)\n\n[Original](/old)");
  await run(() => {
    find("[data-link-from]").click();
  });
  const url = find('[name="url"]') as HTMLInputElement;
  const label = find('[name="label"]') as HTMLInputElement;
  const enter = () => {
    label.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
  };
  await run(() => {
    url.value = "   ";
    enter();
  });
  expect(document.querySelector(".link-entry")).not.toBeNull();
  await run(() => {
    url.value = "/new";
    url.dispatchEvent(new Event("input", { bubbles: true }));
    label.value = "Updated";
    shortcut();
  });
  expect(save).toHaveBeenCalledWith(
    "docs",
    "intro",
    "\n\n[Original](/old)",
    "r1",
  );
  await run(enter);
  expect(view.state.doc.toString()).toBe("\n\n[Updated](/new)");
  expect(find(".cm-content").textContent).toBe("Updated");
});

it("unwraps links with missing destinations without deleting visible text or images", async () => {
  const { view } = await mount(
    "[one]()[two](  )[three](<>)[](url)[]() [ok](abc) ![photo]() [ref][id]",
  );
  await clickButton(".mode-switch button", "Source");
  expect(view.state.doc.toString()).toBe(
    "onetwothree [ok](abc) ![photo]() [ref][id]",
  );
});

it("saves the cleaned source and keeps the editor in sync", async () => {
  const { view, save } = await mount("before");
  await clickButton(".mode-switch button", "Source");
  await run(() => {
    view.dispatch({ changes: { from: 6, insert: "[](url) after" } });
  });
  await run(shortcut);
  expect(save).toHaveBeenCalledWith("docs", "intro", "before after", "r1");
  expect(view.state.doc.toString()).toBe("before after");
});

it("removes only unlabeled links when leaving Source and keeps the cleanup undoable", async () => {
  const kept =
    "[https://example.org]5\n\n![](image.png) [ok](/a) " +
    "\\[](literal)\n\n`[](code)`\n\n```md\n[](example)\n```";
  const source = "a[](url)b[  ](https://example.org/a(b))c\n\n" + kept;
  const { view } = await mount("");
  await clickButton(".mode-switch button", "Source");
  await run(() => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: source },
    });
  });
  await clickButton(".mode-switch button", "Visual");
  expect(view.state.doc.toString()).toBe("abc\n\n" + kept);
  expect(find(".cm-content").textContent).toContain("[https://example.org]5");
  await run(() => {
    undo(view);
  });
  expect(view.state.doc.toString()).toBe(source);
});

it("inserts an asset into the original cell after picker focus", async () => {
  const { view } = await mount("| A | B |\n| --- | --- |\n| x |  |", [
    {
      id: "a.png",
      name: "a.png",
      file: "assets/images/a.png",
      size: 10,
      mediaType: "image/png",
      createdAt: "",
    },
  ]);
  await run(() => {
    find("td[data-col='1']").focus();
  });
  await run(() => {
    find('[title="Image"]').click();
  });
  await clickButton(".image-insert-menu button", "Choose from assets");
  await run(() => {
    find(".asset-picker-item").click();
  });
  expect(view.state.doc.toString()).toContain(
    "| x | ![](../assets/images/a.png) |",
  );
  expect(find("td img").getAttribute("src")).toContain("/assets/a.png/file");
});

it("clears the image selection when the caret returns to text", async () => {
  const { view } = await mount("![A](a.png)\n\nafter");
  const image = find(".cm-md-image");
  await run(() => {
    find(".cm-md-image img").click();
  });
  expect(image.classList.contains("is-selected")).toBe(true);
  await run(() => {
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    view.contentDOM.focus();
  });
  await vi.waitFor(() => {
    expect(image.classList.contains("is-selected")).toBe(false);
  });
});

it("sizes against the editor and restores automatic height without shrinking width", async () => {
  const { view } = await mount("![A|800x400](a.png)");
  Object.defineProperty(view.contentDOM, "clientWidth", { value: 800 });
  const open = () =>
    run(() => {
      find('[aria-label="Resize"]').click();
    });
  await open();
  await run(() => {
    const slider = find('[aria-label="Image width"]') as HTMLInputElement;
    expect(slider.min).toBe("15");
    expect(slider.value).toBe("100");
    slider.value = "50";
    slider.dispatchEvent(new Event("input"));
    expect(find(".cm-md-image output").textContent).toContain("400 px");
    slider.dispatchEvent(new Event("change"));
  });
  expect(view.state.doc.toString()).toBe("![A|400x400](a.png)");
  await run(() => {
    const height = find('[aria-label="Image height"]') as HTMLInputElement;
    expect(height.min).toBe("15");
    expect(height.max).toBe("100");
    for (const ticks of document.querySelectorAll(".cm-md-image-ticks")) {
      expect(Array.from(ticks.children, (tick) => tick.textContent)).toEqual([
        "15",
        "30",
        "50",
        "75",
        "100",
      ]);
    }
    height.value = "30";
    height.dispatchEvent(new Event("input"));
    height.dispatchEvent(new Event("change"));
  });
  expect(view.state.doc.toString()).toBe("![A|400x240](a.png)");
  await run(() => {
    find(".cm-md-image input[type=checkbox]").click();
  });
  expect(view.state.doc.toString()).toBe("![A|400](a.png)");
  expect(find('[aria-label="Image height"]').hidden).toBe(true);
  await run(() => {
    find(".cm-md-image img").click();
  });
  expect(document.querySelector(".cm-md-image-resize-popover")).toBeNull();
});

it("keeps newer input and saves it against the acknowledged revision", async () => {
  const { view, save, pending } = await mount();
  await run(() => {
    view.dispatch({ changes: { from: 3, insert: "d" } });
  });
  await run(() => {
    shortcut();
  });
  await run(() => {
    view.dispatch({ changes: { from: 4, insert: "e" } });
  });
  await run(() => {
    shortcut();
  });
  expect(save).toHaveBeenCalledTimes(1);
  await run(() => {
    pending.resolve({ ...page, content: "abcd", revision: "r2" });
  });
  expect(editor()).toBe(view);
  expect(view.state.doc.toString()).toBe("abcde");
  expect(find(".document-save-button").hasAttribute("disabled")).toBe(false);
  save.mockResolvedValueOnce({ ...page, content: "abcde", revision: "r3" });
  await run(() => {
    shortcut();
  });
  expect(save).toHaveBeenLastCalledWith("docs", "intro", "abcde", "r2");
  await run(() => {
    expect(undo(view)).toBe(true);
  });
  expect(view.state.doc.toString()).toBe("abcd");
});

it("retains backwards selection, cursor and history across saves", async () => {
  const { view, pending, save } = await mount();
  await run(() => {
    view.dispatch({
      changes: { from: 3, insert: "d" },
      selection: { anchor: 4, head: 1 },
    });
  });
  await run(() => {
    find(".document-save-button").click();
  });
  await run(() => {
    pending.resolve({ ...page, content: "abcd", revision: "r2" });
  });
  expect(editor()).toBe(view);
  expect(view.state.selection.main).toMatchObject({ anchor: 4, head: 1 });
  await run(() => {
    expect(undo(view)).toBe(true);
  });
  expect(view.state.doc.toString()).toBe("abc");
  await run(() => {
    view.dispatch({ selection: { anchor: 2 } });
  });
  save.mockResolvedValueOnce({ ...page, content: "abc", revision: "r3" });
  await run(() => {
    shortcut();
  });
  expect(editor().state.selection.main.head).toBe(2);
  await run(() => {
    expect(redo(editor())).toBe(true);
  });
  expect(editor().state.doc.toString()).toBe("abcd");
});

it("saves the focused Visual cell without blur or a stale table replacement", async () => {
  const source = "| A | B |\n| --- | --- |\n| x\\|y | z |\n\nafter";
  const { view, pending, save } = await mount(source);
  const cell = find(".cm-md-table-td[data-col='1']");
  await run(() => {
    cell.focus();
  });
  for (const value of ["longer", "two ", "updated"]) {
    await run(() => {
      cell.textContent = value;
      cell.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
    expect(document.activeElement).toBe(cell);
    expect(view.state.doc.toString()).toBe(
      source.replace(" z ", " " + value + " "),
    );
  }
  const content = source.replace(" z ", " updated ");
  await run(() => {
    shortcut();
  });
  expect(save).toHaveBeenCalledWith("docs", "intro", content, "r1");
  await run(() => {
    pending.resolve({ ...page, content, revision: "r2" });
  });
  expect(document.activeElement).toBe(cell);
  expect(editor().state.doc.toString()).toBe(content);
});

async function clickButton(selector: string, label: string) {
  const button = Array.from(
    document.querySelectorAll<HTMLButtonElement>(selector),
  ).find((item) => item.textContent.trim() === label);
  if (!button) throw new Error("Missing " + label);
  await run(() => {
    button.click();
  });
}

it("ignores an old save after leaving the document", async () => {
  const { view, pending } = await mount();
  await run(() => {
    view.dispatch({ changes: { from: 3, insert: "d" } });
  });
  await run(shortcut);
  vi.mocked(api.getDocument).mockResolvedValueOnce({
    ...other,
    content: "other",
    revision: "v1",
  });
  await clickButton(".tree-title", "Next");
  await clickButton(".dialog-actions button", "Discard changes");
  expect(editor()).not.toBe(view);
  await run(() => {
    pending.resolve({ ...page, content: "abcd", revision: "r2" });
  });
  expect(editor().state.doc.toString()).toBe("other");
  expect(find(".save-pill").textContent).toContain("Saved");
});

it("guards navigation when undo returns to the old revision during a save", async () => {
  const { view, pending } = await mount();
  await run(() => {
    view.dispatch({ changes: { from: 3, insert: "d" } });
  });
  await run(shortcut);
  await run(() => {
    expect(undo(view)).toBe(true);
  });
  await clickButton(".tree-title", "Next");
  await clickButton(".dialog-actions button", "Cancel");
  await run(() => {
    pending.resolve({ ...page, content: "abcd", revision: "r2" });
  });
  expect(editor().state.doc.toString()).toBe("abc");
  expect(find(".save-pill").textContent).toContain("Unsaved");
  await run(() => {
    expect(redo(view)).toBe(true);
  });
  expect(find(".save-pill").textContent).toContain("Saved");
});

it("keeps both cell edits through Visual, Source and undo", async () => {
  const { view } = await mount("| A | B |\n| --- | --- |\n| x | y |");
  for (const [col, value] of ["first", "second"].entries()) {
    const cell = find(`.cm-md-table-td[data-col='${String(col)}']`);
    await run(() => {
      cell.focus();
      cell.textContent = value;
      cell.dispatchEvent(new InputEvent("input", { bubbles: true }));
    });
  }
  await clickButton(".mode-switch button", "Source");
  expect(editor().state.doc.toString()).toContain("| first | second |");
  await clickButton(".mode-switch button", "Visual");
  expect(editor()).toBe(view);
  await run(() => {
    expect(undo(view)).toBe(true);
  });
  expect(view.state.doc.toString()).toContain("| first | y |");
});

it("keeps the draft and history on a revision conflict in Source mode", async () => {
  const { view, pending } = await mount();
  await clickButton(".mode-switch button", "Source");
  await run(() => {
    view.dispatch({ changes: { from: 3, insert: "d" } });
  });
  await run(shortcut);
  await run(() => {
    pending.reject(new api.ApiError(409, "Conflict"));
  });
  expect(find(".save-pill").textContent).toContain("Conflict");
  await clickButton(".mode-switch button", "Visual");
  expect(editor()).toBe(view);
  expect(view.state.doc.toString()).toBe("abcd");
  await run(() => {
    expect(undo(view)).toBe(true);
  });
  expect(view.state.doc.toString()).toBe("abc");
});

it("wraps only the second matching word in the focused cell", async () => {
  const { view } = await mount("| A | B |\n| --- | --- |\n| same same | y |");
  const cell = find("td");
  await run(() => {
    cell.focus();
    const text = cell.firstChild;
    if (!text) throw new Error("Missing cell text");
    const range = document.createRange();
    range.setStart(text, 5);
    range.setEnd(text, 9);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  });
  await clickButton(".toolbar button", "B");
  expect(view.state.doc.toString()).toContain("| same **same** | y |");
  await clickButton(".toolbar button", "B");
  await clickButton(".toolbar button", "I");
  expect(view.state.doc.toString()).toContain("| same *same* | y |");
});

it("renders nested heading marks and removes them independently", async () => {
  const { view } = await mount("## Title");
  await run(() => {
    view.dispatch({ selection: { anchor: 3, head: 8 } });
  });
  for (const label of ["I", "S", "B"])
    await clickButton(".toolbar button", label);
  expect(view.state.doc.toString()).toBe("## **~~*Title*~~**");
  expect(find(".cm-md-strike").textContent).toContain("Title");
  expect(find(".cm-md-h2").textContent).toBe("Title");
  await clickButton(".toolbar button", "I");
  expect(view.state.doc.toString()).toBe("## **~~Title~~**");
  await clickButton(".toolbar button", "B");
  await clickButton(".toolbar button", "S");
  expect(view.state.doc.toString()).toBe("## Title");
});

it("toggles bold, italic and strike without losing the heading or selection", async () => {
  const { view } = await mount("### Empty table cells");
  // happy-dom normalizes backwards DOM selections on focus. Check the
  // direction of the CodeMirror transaction before that normalization.
  vi.spyOn(view, "focus").mockImplementation(() => undefined);
  await run(() => {
    view.dispatch({ selection: { anchor: view.state.doc.length, head: 0 } });
  });
  for (const [button, marker] of [
    ["B", "**"],
    ["B", ""],
    ["I", "*"],
    ["B", "***"],
    ["I", "**"],
    ["B", ""],
    ["S", "~~"],
    ["S", ""],
  ] as const) {
    await clickButton(".toolbar button", button);
    expect(view.state.doc.toString()).toBe(
      `### ${marker}Empty table cells${marker}`,
    );
    const range = view.state.selection.main;
    expect(view.state.sliceDoc(range.from, range.to)).toBe("Empty table cells");
    expect(range.anchor).toBeGreaterThan(range.head);
  }
});

it("inserts exactly the grid dimensions without extra controls or labels", async () => {
  const { view } = await mount("");
  await run(() => {
    find('button[title="Table"]').click();
  });
  const target = find('button[aria-label="4 columns, 3 rows"]');
  await run(() => {
    target.focus();
  });
  expect(find(".insert-table-menu").textContent).toBe("4 × 3");
  expect(
    document.querySelectorAll(".insert-table-cell.is-active"),
  ).toHaveLength(12);
  await run(() => {
    target.click();
  });
  expect(view.dom.querySelectorAll("tr")).toHaveLength(3);
  expect(view.dom.querySelectorAll("th")).toHaveLength(4);
  expect(view.state.doc.toString()).not.toContain("Column");
});

it("cancels new pages via Escape and the visible cancel button", async () => {
  await mount();
  const create = vi.spyOn(api, "createDocument");
  await clickButton("button", "+ Add page");
  await run(() => {
    find(".tree-inline-create-input").dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(document.querySelector(".tree-inline-create-input")).toBeNull();
  await run(() => {
    find(".tree-add-button").click();
  });
  await clickButton(".tree-cancel-create", "×");
  expect(document.querySelector(".tree-inline-create-input")).toBeNull();
  expect(create).not.toHaveBeenCalled();
});

it("moves Tab to the first cell of the new row and undoes the insertion", async () => {
  const content = "| A | B |\n| --- | --- |\n| x | y |";
  const { view } = await mount(content);
  const last = find("td[data-col='1']");
  await run(() => {
    last.focus();
    last.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  expect(document.activeElement).toBe(find("td[data-row='1'][data-col='0']"));
  await run(() => {
    expect(undo(view)).toBe(true);
  });
  expect(view.state.doc.toString()).toBe(content);
});

it("retains a backwards code selection through every mode", async () => {
  const content = "```js\nconst selected = 123;\n```";
  const { view } = await mount(content);
  const head = content.indexOf("selected");
  const anchor = head + "selected".length;
  await run(() => {
    view.dispatch({ selection: { anchor, head } });
  });
  for (const mode of ["Source", "Split", "Preview", "Visual"]) {
    await clickButton(".mode-switch button", mode);
    expect(editor()).toBe(view);
    expect(view.state.selection.main).toMatchObject({ anchor, head });
    expect(view.state.doc.toString()).toBe(content);
  }
  expect(view.dom.querySelector(".cm-selectionLayer")).toBeNull();
});

it("toggles the editor theme directly and preserves the document", async () => {
  const { view } = await mount();
  const toggle = find(".theme-toggle-button");
  expect(toggle.getAttribute("role")).toBe("switch");
  const initial = toggle.getAttribute("aria-checked");
  await run(() => {
    toggle.click();
  });
  expect(toggle.getAttribute("aria-checked")).not.toBe(initial);
  expect(document.querySelector(".theme-dropdown")).toBeNull();
  await run(() => {
    toggle.click();
  });
  expect(toggle.getAttribute("aria-checked")).toBe(initial);
  expect(editor()).toBe(view);
});
