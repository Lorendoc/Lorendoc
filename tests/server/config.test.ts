import { describe, expect, it } from "vitest";

import { createLoggerOptions, loadConfig } from "../../src/service/config.js";

describe("loadConfig", () => {
  it("uses safe development defaults", () => {
    expect(loadConfig({})).toEqual({
      NODE_ENV: "development",
      HOST: "127.0.0.1",
      PORT: 3000,
      LOG_LEVEL: "debug",
      DATA_DIR: "data",
      MAX_ASSET_BYTES: 5 * 1024 * 1024,
    });
  });

  it("defaults log level from NODE_ENV when LOG_LEVEL is omitted", () => {
    expect(loadConfig({ NODE_ENV: "production" }).LOG_LEVEL).toBe("info");
    expect(loadConfig({ NODE_ENV: "test" }).LOG_LEVEL).toBe("silent");
    expect(loadConfig({ NODE_ENV: "development" }).LOG_LEVEL).toBe("debug");
  });

  it("lets explicit LOG_LEVEL override NODE_ENV defaults", () => {
    expect(
      loadConfig({
        NODE_ENV: "production",
        LOG_LEVEL: "warn",
      }),
    ).toEqual({
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: 3000,
      LOG_LEVEL: "warn",
      DATA_DIR: "data",
      MAX_ASSET_BYTES: 5 * 1024 * 1024,
    });
  });

  it("parses supported environment values", () => {
    expect(
      loadConfig({
        NODE_ENV: "production",
        HOST: "0.0.0.0",
        PORT: "8080",
        LOG_LEVEL: "warn",
      }),
    ).toEqual({
      NODE_ENV: "production",
      HOST: "0.0.0.0",
      PORT: 8080,
      LOG_LEVEL: "warn",
      DATA_DIR: "data",
      MAX_ASSET_BYTES: 5 * 1024 * 1024,
    });
  });

  it.each(["0", "65536", "not-a-number"])("rejects invalid port %s", (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow();
  });

  it("does not require pino-pretty for production logger options", () => {
    const options = createLoggerOptions(
      loadConfig({
        NODE_ENV: "production",
        LOG_LEVEL: "info",
      }),
    );

    expect(options).toEqual({
      level: "info",
    });
    expect("transport" in options).toBe(false);
  });

  it("uses pino-pretty transport only in development", () => {
    const options = createLoggerOptions(
      loadConfig({
        NODE_ENV: "development",
        LOG_LEVEL: "debug",
      }),
    );

    expect(options.transport?.target).toBe("pino-pretty");
  });
});
