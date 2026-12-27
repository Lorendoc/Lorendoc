import { resolve } from "node:path";

import fastifyStatic from "@fastify/static";
import { expect, test } from "@playwright/test";
import Fastify from "fastify";

const output = process.env.LORENDOC_PAGES_OUTPUT;

test("serves the public guide below the repository path", async ({ page }) => {
  test.skip(
    output === undefined,
    "Build the Pages artifact and set LORENDOC_PAGES_OUTPUT",
  );
  if (output === undefined) return;

  const app = Fastify();
  await app.register(fastifyStatic, {
    root: resolve(output),
    prefix: "/Lorendoc/",
  });

  try {
    const origin = await app.listen({ host: "127.0.0.1", port: 0 });
    const unexpected: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (
        url.protocol === "http:" &&
        url.origin === origin &&
        !url.pathname.startsWith("/Lorendoc/")
      ) {
        unexpected.push(url.pathname);
      }
    });

    await page.goto(origin + "/Lorendoc/");
    await expect(
      page.getByRole("heading", { name: /Getting Started$/u, level: 1 }),
    ).toBeVisible();
    const logo = page.locator(".viewer-nav-brand img");
    await expect(logo).toBeVisible();
    const brandUrl = await logo.getAttribute("src");
    const faviconUrl = await page
      .locator('link[rel="icon"]')
      .getAttribute("href");
    expect(brandUrl).toContain("lorendoc-logo.png");
    expect(faviconUrl).toContain("lorendoc-favicon.png");
    for (const asset of [brandUrl, faviconUrl]) {
      if (asset === null) throw new Error("Missing brand asset URL");
      expect(
        (await page.request.get(new URL(asset, page.url()).href)).ok(),
      ).toBe(true);
    }
    await expect(
      page.getByRole("img", { name: "Mermaid diagram" }),
    ).toBeVisible();
    const imageResponse = page.waitForResponse(
      origin + "/Lorendoc/assets/images/sample.png",
    );
    await page
      .locator("article")
      .getByRole("link", { name: "Install Lorendoc", exact: true })
      .click();
    await expect(page).toHaveURL(
      /\/Lorendoc\/getting-started\/installation\/#system-requirements$/u,
    );
    const image = page.getByRole("img", { name: "Sample image" });
    await image.scrollIntoViewIfNeeded();
    expect((await imageResponse).ok()).toBe(true);
    await expect(image).toBeVisible();

    await page.getByRole("button", { name: "Search documentation" }).click();
    const search = page.getByRole("searchbox");
    await search.fill("Getting Started");
    await expect(
      page.getByRole("option", { name: /Getting Started/u }).first(),
    ).toBeVisible();
    await search.press("Enter");
    await expect(page).toHaveURL(/\/Lorendoc\/getting-started\/$/u);
    await page
      .getByRole("link", { name: "Markdown Examples", exact: true })
      .filter({ visible: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/Lorendoc\/markdown-examples\/$/u);
    await expect(page.locator("article").getByRole("table")).toBeVisible();
    await page.goto(origin + "/Lorendoc/api-and-mcp/");
    await page
      .locator("article")
      .getByRole("link", { name: "REST API Guide", exact: true })
      .click();
    await expect(page).toHaveURL(/\/Lorendoc\/api-and-mcp\/rest-api\/$/u);
    await expect(page.locator("article")).toContainText(
      "request --output website.zip",
    );
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
      "href",
      "../../assets/images/lorendoc-favicon.png",
    );
    await page
      .locator("article")
      .getByRole("link", { name: "REST API Reference", exact: true })
      .click();
    await expect(page).toHaveURL(/\/Lorendoc\/api-and-mcp\/rest-reference\/$/u);
    await expect(page.locator("article").getByRole("table")).toHaveCount(2);
    expect(unexpected).toEqual([]);
  } finally {
    await app.close();
  }
});
