import { expect, test } from "bun:test";
import { SENTRY_DSN } from "@repo/shared";
import { tunnelDestination } from "./sentry.ts";

const encode = (text: string) => new TextEncoder().encode(text);

test("Sentry tunnel accepts envelopes addressed to the web project and rejects foreign or malformed headers", () => {
  const valid = encode(`${JSON.stringify({ dsn: SENTRY_DSN.web })}\n{"type":"event"}\n{}`);
  expect(tunnelDestination(valid, SENTRY_DSN.web)).toBe(
    "https://o4512270794817536.ingest.us.sentry.io/api/4512645835718656/envelope/",
  );

  const workerDsn = encode(`${JSON.stringify({ dsn: SENTRY_DSN.worker })}\n{}`);
  expect(tunnelDestination(workerDsn, SENTRY_DSN.web)).toBeNull();

  const foreignHost = encode(
    `${JSON.stringify({ dsn: "https://5ae1eaf21ac9fe8cd6cddaa64b03d7eb@evil.example/4512645835718656" })}\n{}`,
  );
  expect(tunnelDestination(foreignHost, SENTRY_DSN.web)).toBeNull();

  expect(tunnelDestination(encode("not-json\n{}"), SENTRY_DSN.web)).toBeNull();
  expect(tunnelDestination(encode("{}\n{}"), SENTRY_DSN.web)).toBeNull();
});
