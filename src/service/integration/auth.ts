import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { AppError } from "../storage/fs.js";
import { isValidProjectSlug } from "../storage/ids.js";

const grantSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/u),
  projects: z.union([
    z.literal("*"),
    z.array(z.string().refine(isValidProjectSlug)).min(1),
  ]),
  access: z.enum(["read", "write"]),
});
type Grant = Pick<z.infer<typeof grantSchema>, "access" | "projects">;
export type Access = "read" | "write" | "admin";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

export function createIntegrationAuth(configuration: string | undefined) {
  let records: Array<Grant & { hash: Buffer }> = [];
  if (configuration !== undefined) {
    try {
      const entries = z
        .array(grantSchema)
        .min(1)
        .max(100)
        .parse(JSON.parse(configuration));
      if (new Set(entries.map(({ token }) => token)).size !== entries.length)
        throw new Error();
      records = entries.map(({ token, ...grant }) => ({
        ...grant,
        hash: digest(token),
      }));
    } catch {
      throw new Error("Invalid LORENDOC_INTEGRATION_GRANTS configuration");
    }
  }
  return (authorization: string | undefined): Grant => {
    const token = /^Bearer ([A-Za-z0-9_-]{43,128})$/iu.exec(
      authorization ?? "",
    )?.[1];
    let match: Grant | undefined;
    if (token !== undefined) {
      const hash = digest(token);
      for (const record of records) {
        if (timingSafeEqual(hash, record.hash)) match = record;
      }
    }
    if (match === undefined)
      throw new AppError(
        401,
        "UNAUTHORIZED",
        "A valid bearer token is required",
      );
    return match;
  };
}

export function canReadProject(grant: Grant, slug: string): boolean {
  return grant.projects === "*" || grant.projects.includes(slug);
}

export function authorize(grant: Grant, access: Access, slug?: string): void {
  if (slug !== undefined && !canReadProject(grant, slug)) {
    throw new AppError(404, "PROJECT_NOT_FOUND", "Project not found");
  }
  if (
    (access !== "read" && grant.access !== "write") ||
    (access === "admin" && grant.projects !== "*")
  ) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "This operation requires additional permissions",
    );
  }
}
