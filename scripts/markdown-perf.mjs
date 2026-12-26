import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  compileMarkdown,
  warmupHighlighter,
} from "../src/service/markdown/index.ts";

function makeDoc(targetBytes, withCode) {
  const parts = ["# Perf Document\n\n"];
  if (withCode) {
    parts.push("```typescript\n");
    parts.push(
      "export function hello(name: string): string {\n  return `hi ${name}`\n}\n",
    );
    parts.push("```\n\n");
    parts.push('```rust\nfn main(){ println!("hi"); }\n```\n\n');
    parts.push("```bash\necho hi\n```\n\n");
  }

  const filler =
    "Follow this guide to configure the application and verify the installation.\n\n";
  while (Buffer.byteLength(parts.join(""), "utf8") < targetBytes) {
    parts.push(`## Section ${String(parts.length)}\n\n${filler}`);
    parts.push(
      "- item\n- [link](https://example.com)\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n",
    );
  }

  let source = parts.join("");
  while (Buffer.byteLength(source, "utf8") > targetBytes) {
    source = source.slice(0, Math.floor(source.length * 0.95));
  }
  while (Buffer.byteLength(source, "utf8") < targetBytes) {
    source += "x";
  }
  return source;
}

await warmupHighlighter();

const sizes = [1024, 10 * 1024, 50 * 1024, 100 * 1024];
const rows = [];

for (const size of sizes) {
  for (const withCode of [false, true]) {
    const source = makeDoc(size, withCode);
    const actual = Buffer.byteLength(source, "utf8");
    const t0 = performance.now();
    await compileMarkdown(source);
    const first = performance.now() - t0;
    const t1 = performance.now();
    await compileMarkdown(source);
    const second = performance.now() - t1;
    rows.push({
      sizeBytes: actual,
      withCode,
      firstMs: Number(first.toFixed(2)),
      secondMs: Number(second.toFixed(2)),
    });
  }
}

const memory = process.memoryUsage();
const report = {
  env: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  },
  memoryRssMb: Number((memory.rss / 1024 / 1024).toFixed(1)),
  memoryHeapUsedMb: Number((memory.heapUsed / 1024 / 1024).toFixed(1)),
  rows,
};

console.log(JSON.stringify(report, null, 2));
writeFileSync(
  join(tmpdir(), "lorendoc-markdown-perf.json"),
  JSON.stringify(report, null, 2),
);
