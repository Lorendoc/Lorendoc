import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createMcpServer } from "./integration/mcp.js";

function configuredOrigin(value: string): URL {
  const url = new URL(value);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Provide an HTTPS origin or a loopback HTTP origin");
  }
  return url;
}

async function start(): Promise<void> {
  const origin = configuredOrigin(
    process.env.LORENDOC_API_ORIGIN ?? "http://127.0.0.1:3000",
  );
  const token = process.env.LORENDOC_API_TOKEN;
  if (token === undefined || !/^[A-Za-z0-9_-]{43,128}$/u.test(token)) {
    throw new Error(
      "LORENDOC_API_TOKEN must contain an integration bearer token",
    );
  }
  const server = createMcpServer(origin, token);
  await server.connect(new StdioServerTransport());
}

void start().catch(() => {
  process.stderr.write(
    "Unable to start Lorendoc MCP. Check LORENDOC_API_ORIGIN and LORENDOC_API_TOKEN.\n",
  );
  process.exitCode = 1;
});
