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
    await expect(
      page.getByRole("img", { name: "Mermaid diagram" }),
    ).toBeVisible();
    const imageResponse = page.waitForResponse(
      origin + "/Lorendoc/assets/images/sample.png",
    );
    await page
      .locator("article")
      .getByRole("link", { name: "Installation", exact: true })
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
    expect(unexpected).toEqual([]);
  } finally {
    await app.close();
  }
});
