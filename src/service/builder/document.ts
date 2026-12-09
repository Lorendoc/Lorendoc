import { escapeHtml } from "./html-escape.js";

export interface StaticDocumentOptions {
  language?: string;
  title: string;
  bodyHtml: string;
  cssHref: string;
  jsHref: string;
  themeBootScript?: string;
}

const DEFAULT_THEME_BOOT = `(function(){try{var k="lorendoc.viewer.theme";var t=localStorage.getItem(k);var d=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches;var r=t==="light"||t==="dark"?t:(d?"dark":"light");document.documentElement.setAttribute("data-theme",r);}catch(e){document.documentElement.setAttribute("data-theme","dark");}})();`;

export function wrapStaticHtml(options: StaticDocumentOptions): string {
  const language = options.language ?? "en";
  const boot = options.themeBootScript ?? DEFAULT_THEME_BOOT;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(options.title)}</title>
<script>${boot}</script>
<link rel="stylesheet" href="${escapeHtml(options.cssHref)}">
</head>
<body>
${options.bodyHtml}
<script src="${escapeHtml(options.jsHref)}" defer></script>
</body>
</html>
`;
}

export function buildRootRedirectHtml(
  firstPageHref: string,
  projectTitle: string,
): string {
  const href = escapeHtml(firstPageHref);
  const title = escapeHtml(projectTitle);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${href}">
<title>${title}</title>
</head>
<body>
<p><a href="${href}">${title}</a></p>
</body>
</html>
`;
}
