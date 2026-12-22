import { expect, test } from "bun:test";
import { envelopeUrl, parseDsn, parseSentryTarget, SENTRY_DSN } from "./sentry.ts";

test("Sentry DSN parsing accepts standard project URLs including ports and rejects malformed values", () => {
  const parsed = parseDsn(SENTRY_DSN.web);
  expect(parsed).not.toBeNull();
  expect(envelopeUrl(parsed!)).toBe(`https://${parsed!.host}/api/${parsed!.projectId}/envelope/`);

  const local = parseDsn("http://deadbeef@127.0.0.1:9000/42");
  expect(local).toEqual({ protocol: "http", publicKey: "deadbeef", host: "127.0.0.1:9000", projectId: "42" });
  expect(envelopeUrl(local!)).toBe("http://127.0.0.1:9000/api/42/envelope/");

  expect(parseDsn("")).toBeNull();
  expect(parseDsn("https://o1.ingest.sentry.io/42")).toBeNull();
  expect(parseDsn("https://key@o1.ingest.sentry.io/not-a-number")).toBeNull();
});

test("Sentry target requires a paired production environment and release and stays off in development or when unset", () => {
  expect(parseSentryTarget(SENTRY_DSN.web, { environment: undefined, release: undefined })).toEqual({
    target: null,
    problem: null,
  });
  expect(parseSentryTarget(SENTRY_DSN.web, { environment: "development", release: "abc123" })).toEqual({
    target: null,
    problem: null,
  });
  expect(parseSentryTarget(SENTRY_DSN.web, { environment: "production", release: "abc123" })).toEqual({
    target: { dsn: SENTRY_DSN.web, environment: "production", release: "abc123" },
    problem: null,
  });
  expect(parseSentryTarget(SENTRY_DSN.web, { environment: "production", release: "" }).problem).toBeTruthy();
  expect(parseSentryTarget(SENTRY_DSN.web, { environment: "", release: "abc123" }).problem).toBeTruthy();
  expect(parseSentryTarget(SENTRY_DSN.web, { environment: "staging", release: "abc123" }).problem).toBeTruthy();
  expect(parseSentryTarget("invalid", { environment: "production", release: "abc123" }).problem).toBeTruthy();
});
