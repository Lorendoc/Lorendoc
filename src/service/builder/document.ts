import { escapeHtml } from "./html-escape.js";

export interface StaticDocumentOptions {
  language?: string;
  title: string;
  bodyHtml: string;
  cssHref: string;
  jsHref: string;
  description?: string | undefined;
  canonical?: string | undefined;
  faviconHref?: string | undefined;
  themeBootScript?: string;
}

export function wrapStaticHtml(options: StaticDocumentOptions): string {
  const language = options.language ?? "en";

  return `<!DOCTYPE html>
<html lang="${escapeHtml(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(options.title)}</title>
${options.faviconHref ? `<link rel="icon" href="${escapeHtml(options.faviconHref)}">` : ""}
${
  options.description
    ? `<meta name="description" content="${escapeHtml(options.description)}">
<meta property="og:description" content="${escapeHtml(options.description)}">`
    : ""
}
${
  options.canonical
    ? `<link rel="canonical" href="${escapeHtml(options.canonical)}">
<meta property="og:url" content="${escapeHtml(options.canonical)}">`
    : ""
}
${options.description || options.canonical ? `<meta property="og:title" content="${escapeHtml(options.title)}">` : ""}
${options.themeBootScript ? `<script>${options.themeBootScript}</script>` : ""}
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
  faviconHref?: string,
): string {
  const href = escapeHtml(firstPageHref);
  const title = escapeHtml(projectTitle);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=${href}">
${faviconHref ? `<link rel="icon" href="${escapeHtml(faviconHref)}">` : ""}
<title>${title}</title>
</head>
<body>
<p><a href="${href}">${title}</a></p>
</body>
</html>
`;
}
