import { lazy, Suspense } from "react";
import { isViewerPath } from "./viewer/routes";

const App = lazy(async () => ({ default: (await import("./App")).App }));
const ViewerApp = lazy(async () => ({
  default: (await import("./viewer/ViewerApp")).ViewerApp,
}));

export function RootApp() {
  const viewer = isViewerPath(window.location.pathname);
  return (
    <Suspense fallback={<main role="status">Loading Lorendoc…</main>}>
      {viewer ? <ViewerApp /> : <App />}
    </Suspense>
  );
}
