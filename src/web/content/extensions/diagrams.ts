import { renderDiagram } from "./mermaid";

// Keep just one Mermaid frame alive at a time, including in Preview mode.
let queue = Promise.resolve();

export function mountDiagram(
  host: HTMLElement,
  source: string,
  fallback: HTMLElement,
  onResize?: () => void,
) {
  const preview = document.createElement("div");
  preview.className = "ld-diagram";
  host.before(preview);
  let controller: AbortController | undefined;
  let objectUrl: string | undefined;
  let previousTheme: string | undefined;
  let disposed = false;
  const themeRoot =
    host.closest<HTMLElement>(".viewer") ?? document.documentElement;
  const release = () => {
    controller?.abort();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  };
  function update() {
    if (
      disposed ||
      !preview.isConnected ||
      !preview.clientWidth ||
      preview.closest("[hidden],details:not([open])")
    )
      return;
    const theme = themeRoot.dataset.theme ?? "dark";
    if (previousTheme === theme) return;
    previousTheme = theme;
    release();
    controller = new AbortController();
    const { signal } = controller;
    const cancelled = () => signal.aborted || !preview.isConnected;
    queue = queue.then(async () => {
      if (cancelled()) return;
      try {
        const svg = await renderDiagram(source, theme === "dark", signal);
        if (cancelled()) return;
        const image = document.createElement("img");
        image.alt = "Mermaid diagram";
        objectUrl = URL.createObjectURL(
          new Blob([svg], { type: "image/svg+xml" }),
        );
        image.src = objectUrl;
        await image.decode();
        if (cancelled()) return;
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "ld-diagram-toggle";
        toggle.textContent = "Show source";
        toggle.setAttribute("aria-expanded", "false");
        toggle.onclick = () => {
          fallback.hidden = !fallback.hidden;
          toggle.textContent = fallback.hidden ? "Show source" : "Hide source";
          toggle.setAttribute("aria-expanded", String(!fallback.hidden));
          onResize?.();
        };
        fallback.hidden = true;
        preview.replaceChildren(image, toggle);
      } catch (error) {
        if (cancelled()) return;
        fallback.hidden = false;
        const warning = document.createElement("div");
        warning.className = "ld-diagram-warning";
        warning.setAttribute("role", "status");
        warning.textContent =
          error instanceof Error ? error.message : "Unable to render diagram.";
        preview.replaceChildren(warning);
      }
      onResize?.();
    });
  }
  const resize =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
  resize?.observe(preview);
  const theme = new MutationObserver(update);
  theme.observe(themeRoot, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  document.addEventListener("toggle", update, true);
  queueMicrotask(update);
  return () => {
    disposed = true;
    release();
    resize?.disconnect();
    theme.disconnect();
    document.removeEventListener("toggle", update, true);
    preview.remove();
    fallback.hidden = false;
  };
}

export function initializeDiagrams(root: HTMLElement) {
  const cleanup: (() => void)[] = [];
  for (const code of root.querySelectorAll("pre.ld-mermaid > code")) {
    if (code.closest(".ld-code-tabs")) continue;
    const pre = code.parentElement;
    if (!pre) continue;
    const block = pre.closest<HTMLElement>(".code-block") ?? pre;
    cleanup.push(mountDiagram(block, code.textContent, block));
  }
  return () => {
    for (const dispose of cleanup) dispose();
  };
}
