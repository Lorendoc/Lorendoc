import { describe, expect, it } from "vitest";

import { enhanceViewerHtml } from "../../src/service/viewer/enhance.js";

describe("viewer HTML enhance", () => {
  it("wraps code blocks with language and copy control", () => {
    const html = enhanceViewerHtml(
      '<pre class="language-bash"><code>npm ci</code></pre>',
    );
    expect(html).toContain('class="code-block"');
    expect(html).toContain("bash");
    expect(html).toContain('class="code-copy"');
    expect(html).toContain('<pre class="language-bash">');
  });

  it("attaches heading anchors without changing ids", () => {
    const html = enhanceViewerHtml('<h2 id="requirements">Requirements</h2>');
    expect(html).toContain('id="requirements"');
    expect(html).toContain('href="#requirements"');
    expect(html).toContain('class="heading-anchor"');
  });

  it("marks missing images", () => {
    const html = enhanceViewerHtml('<img src="" alt="Dashboard">');
    expect(html).toContain('class="missing-asset"');
    expect(html).not.toContain("<img");
  });
});
