import { expect, test, type Page } from "@playwright/test";

async function checkSearchKeyboard(page: Page) {
  const trigger = page.getByRole("button", { name: "Search documentation" });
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
  const modes = page.getByRole("tablist", { name: "Editor modes" });
  await modes.getByRole("button", { name: "Source", exact: true }).click();
  const editor = page.locator(".cm-content");
  await expect(editor).toContainText(":::tip[Quick start]");
  await modes.getByRole("button", { name: "Visual", exact: true }).click();
  await modes.getByRole("button", { name: "Source", exact: true }).click();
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
  await modes.getByRole("button", { name: "Source", exact: true }).click();
  await expect(editor).toContainText("Verify the installation.");

  const appearance = await request.put(api + "/appearance", {
    data: { title: "Release Handbook", theme: "light", width: "wide" },
  });
  expect(appearance.ok()).toBe(true);

  await page.goto(`/view/${project}/installation`);
  await expect(page).toHaveTitle("Release Handbook");
  await expect(page.locator(".viewer")).toHaveAttribute("data-width", "wide");
  await expect(
    page.getByText("Verify the installation.", { exact: true }),
  ).toBeVisible();
  expect(
    await page.locator("h2").filter({ hasText: "1. Setup" }).getAttribute("id"),
  ).toBe("1-setup");

  await checkSearchKeyboard(page);
  await page.getByRole("button", { name: "Search documentation" }).click();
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
  await checkSearchKeyboard(page);
  await expect(
    page.getByText("Verify the installation.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Mermaid diagram" }),
  ).toBeVisible();
});
