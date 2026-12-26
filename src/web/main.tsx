import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import {
  applyEditorTheme,
  loadEditorThemePreference,
  resolveEditorTheme,
} from "./editor/theme";
import { RootApp } from "./RootApp";
import { isViewerPath } from "./viewer/routes";
import "./styles.css";
import bundleUrl from "mermaid/dist/mermaid.min.js?url";
import { setDiagramBundle } from "./content/extensions/mermaid";

setDiagramBundle(bundleUrl);

const rootElement = document.querySelector("#root");

if (rootElement === null) {
  throw new Error("The Lorendoc root element is missing");
}

// Apply the editor theme before the first paint so the workspace does not flash.
if (!isViewerPath(window.location.pathname)) {
  applyEditorTheme(resolveEditorTheme(loadEditorThemePreference()));
}

createRoot(rootElement).render(
  <StrictMode>
    <RootApp />
  </StrictMode>,
);
