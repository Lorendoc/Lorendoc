import { expect, test, type Page } from "@playwright/test";

async function checkSearchKeyboard(page: Page) {
  const trigger = page.getByRole("button", { name: "Search" });
  const search = page.getByRole("searchbox", {
    name: "Search pages and headings",
  });
  await trigger.press("Enter");
  await expect(search).toBeFocused();
  await search.fill("1. Setup");
  const option = page.getByRole("option", { name: /1\. Setup/ });
  await expect(option).toBeVisible();
  await expect(search).toHaveAttribute(
    "aria-activedescendant",
    "viewer-search-option-0",
  );
  await search.press("Shift+Tab");
  await expect(option.getByRole("button")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(search).toBeFocused();
  await search.press("Escape");
  await expect(search).toBeHidden();
  await expect(trigger).toBeFocused();
}

test("preserves Markdown across editor modes and publishes the saved revision", async ({
  page,
  request,
}) => {
  const project = "release-guide";
  const api = "/api/v1/projects/" + project;
  const created = await request.post("/api/v1/projects", {
    data: { title: "Release Guide", slug: project },
  });
  expect(created.status()).toBe(201);
  const added = await request.post(api + "/documents", {
    data: { title: "Installation", parentId: null },
  });
  expect(added.status()).toBe(201);
  const initial = (await added.json()) as { id: string; revision: string };
  const path = api + "/documents/" + initial.id;
  const source =
    "# Installation\n\n## 1. Setup\n\n:::tip[Quick start]\nInstall the application.\n:::\n\n```mermaid\nflowchart LR\nA[Install] --> B[Verify]\n```\n";
  const seeded = await request.put(path, {
    data: { content: source, baseRevision: initial.revision },
  });
  expect(seeded.ok()).toBe(true);

  await page.goto(`/projects/${project}/pages/${initial.id}`);
  const editorLogo = page.locator(".logo-mark");
  await expect(editorLogo).toBeVisible();
  await expect(editorLogo).toHaveAttribute("src", /^data:image\/svg\+xml/u);
  expect((await request.get("/favicon.ico")).ok()).toBe(true);
  const modes = page.getByRole("group", { name: "Editor modes" });
  await modes.getByRole("button", { name: "Preview", exact: true }).click();
  const editor = page.locator(".cm-content");
  await expect(editor).toContainText(":::tip[Quick start]");
  await modes.getByRole("button", { name: "Visual", exact: true }).click();
  await modes.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(editor).toContainText(":::tip[Quick start]");
  expect(await (await request.get(path)).json()).toMatchObject({
    content: source,
  });

  await editor.press("Control+End");
  await editor.press("Enter");
  await page.keyboard.insertText("Verify the installation.");
  const viewDocs = page.getByRole("button", { name: "View documentation" });
  await viewDocs.press("Enter");
  const prompt = page.getByRole("dialog", { name: "Unsaved changes" });
  const cancel = prompt.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await cancel.press("Escape");
  await expect(prompt).toBeHidden();
  await expect(viewDocs).toBeFocused();
  await expect(editor).toContainText("Verify the installation.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect
    .poll(
      async () =>
        ((await (await request.get(path)).json()) as { content: string })
          .content,
    )
    .toContain("Verify the installation.");
  await page.reload();
  await modes.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(editor).toContainText("Verify the installation.");

  const appearance = await request.put(api + "/appearance", {
    data: { title: "Release Handbook", theme: "light", width: "wide" },
  });
  expect(appearance.ok()).toBe(true);

  const sidebarResize = page.getByRole("separator", {
    name: "Resize project sidebar",
  });
  const handle = await sidebarResize.boundingBox();
  if (!handle) throw new Error("Missing sidebar resize handle");
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 100);
  await page.mouse.down();
  await page.mouse.move(handle.x + 250, handle.y + 100);
  await page.mouse.up();
  await expect(sidebarResize).toHaveAttribute("aria-valuenow", "420");
  await sidebarResize.press("Home");
  await expect(sidebarResize).toHaveAttribute("aria-valuenow", "220");

  await page.reload();
  await expect(sidebarResize).toHaveAttribute("aria-valuenow", "220");
  const projectSettings = page.getByRole("button", {
    name: "Project settings",
  });
  await projectSettings.click();
  await page
    .getByLabel("Logo", { exact: true })
    .setInputFiles(
      "documentation-data/projects/lorendoc-guide/assets/images/lorendoc-logo.png",
    );
  await expect(
    page.getByText("Logo uploaded. Save appearance to apply."),
  ).toBeVisible();
  await page
    .getByLabel("Favicon", { exact: true })
    .setInputFiles("src/web/public/favicon.ico");
  await expect(
    page.getByText("Favicon uploaded. Save appearance to apply."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
  await page.reload();
  await projectSettings.click();
  await expect(
    page.getByText("lorendoc-logo.png", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("favicon.ico", { exact: true })).toBeVisible();
  await expect(page.locator(".project-switcher-trigger img")).toHaveAttribute(
    "src",
    /lorendoc-logo\.png\/file$/u,
  );
  await expect(page.locator('head link[rel="icon"]')).toHaveAttribute(
    "href",
    "/favicon.ico",
  );
  await page.locator(".project-switcher-trigger").click();
  await expect(
    page.getByRole("option", { name: /Release Guide/u }).locator("img"),
  ).toBeVisible();

  await page.goto(`/view/${project}/installation`);
  await expect(page).toHaveTitle("Release Handbook");
  await expect(page.locator(".viewer")).toHaveAttribute("data-width", "wide");
  await expect(page.locator(".viewer-nav-brand img")).toHaveAttribute(
    "src",
    /lorendoc-logo\.png\/file$/u,
  );
  await expect(page.locator('head link[rel="icon"]').last()).toHaveAttribute(
    "href",
    /\/assets\/favicon\.ico\/file$/u,
  );
  await page.getByRole("button", { name: "Dark theme", exact: true }).click();
  await expect(page.locator(".viewer")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "Dark theme", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByText("Verify the installation.", { exact: true }),
  ).toBeVisible();
  expect(
    await page.locator("h2").filter({ hasText: "1. Setup" }).getAttribute("id"),
  ).toBe("1-setup");

  await checkSearchKeyboard(page);
  await page.getByRole("button", { name: "Search" }).click();
  const query = page.getByRole("searchbox");
  await query.fill("1. Setup");
  await expect(page.getByRole("option", { name: /1\. Setup/ })).toBeVisible();
  await query.press("Enter");
  await expect(page).toHaveURL(/#1-setup$/u);
  await expect(
    page.getByRole("img", { name: "Mermaid diagram" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const navigation = page.getByRole("button", { name: "Open navigation" });
  await navigation.press("Enter");
  await expect(
    page.getByRole("navigation", { name: "Documentation" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close navigation" }).press("Enter");

  const build = await request.post(api + "/build");
  expect(await build.json()).toMatchObject({ status: "success" });
  await page.goto(`/preview-build/${project}/installation/`);
  await expect(page).toHaveTitle("Installation | Release Handbook");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    "../assets/images/favicon.ico",
  );
  await page.getByRole("button", { name: "Light theme", exact: true }).click();
  await expect(page.locator(".viewer")).toHaveAttribute("data-theme", "light");
  await checkSearchKeyboard(page);
  await expect(
    page.getByText("Verify the installation.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Mermaid diagram" }),
  ).toBeVisible();
});
