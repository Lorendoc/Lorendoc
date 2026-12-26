import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { integrationPrefix, operations, splitOperationPath } from "./routes.js";

export function createMcpServer(origin: URL, token: string): McpServer {
  const server = new McpServer({ name: "lorendoc", version: "1.0.0" });
  for (const op of operations) {
    const pathNames = splitOperationPath(op.path);
    server.registerTool(
      op.name,
      {
        description: op.description,
        inputSchema: op.schema,
        annotations: {
          readOnlyHint: op.access === "read",
          destructiveHint: [
            "update_page",
            "delete_page",
            "delete_asset",
            "move_page",
            "rename_project",
            "update_page_metadata",
            "build_site",
          ].includes(op.name),
          openWorldHint: false,
        },
      },
      async (input) => {
        const args: Record<string, unknown> = input;
        const path = op.path.replace(/:(\w+)/gu, (_, name: string) =>
          encodeURIComponent(String(args[name])),
        );
        const values = Object.entries(args).filter(
          ([name]) => !pathNames.includes(name),
        );
        const url = new URL(integrationPrefix + path, origin);
        const usesQuery = op.method === "GET" || op.method === "DELETE";
        if (usesQuery) {
          for (const [key, value] of values)
            url.searchParams.set(key, String(value));
        }
        try {
          const response = await fetch(url, {
            method: op.method,
            redirect: "error",
            signal: AbortSignal.timeout(
              op.name === "build_site" ? 300_000 : 60_000,
            ),
            headers: {
              Authorization: `Bearer ${token}`,
              ...(usesQuery ? {} : { "Content-Type": "application/json" }),
            },
            ...(usesQuery
              ? {}
              : { body: JSON.stringify(Object.fromEntries(values)) }),
          });
          const result: unknown = await response.json();
          return {
            content: [{ type: "text", text: JSON.stringify(result) }],
            ...(response.ok ? {} : { isError: true }),
          };
        } catch {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: "Lorendoc API did not return a usable response. Check its address and build status before retrying.",
              },
            ],
          };
        }
      },
    );
  }
  return server;
}
