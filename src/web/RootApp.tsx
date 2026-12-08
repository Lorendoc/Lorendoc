import { App } from "./App";
import { isViewerPath } from "./viewer/routes";
import { ViewerApp } from "./viewer/ViewerApp";

export function RootApp() {
  if (isViewerPath(window.location.pathname)) {
    return <ViewerApp />;
  }
  return <App />;
}
