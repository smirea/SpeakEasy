/**
 * Sentry projects in org `self-uo7`. A DSN is public, so it is committed here.
 * `web` is `speakeasy-web`, `worker` is `speakeasy-worker`, and `ios` is `speakeasy-ios`.
 */
export const SENTRY_DSN = {
  web: "https://5ae1eaf21ac9fe8cd6cddaa64b03d7eb@o4512270794817536.ingest.us.sentry.io/4512645835718656",
  worker: "https://767e1385b1cbdb83028cfa04c3bc920a@o4512270794817536.ingest.us.sentry.io/4512645835849728",
  ios: "https://84e2e88a2eeb89c1b1c2aa597b663a9c@o4512270794817536.ingest.us.sentry.io/4512651359551488",
} as const;

/** The browser posts its envelopes to its own origin here, and the Worker forwards them. */
export const SENTRY_TUNNEL_PATH = "/api/sentry";

export const SENTRY_ENVIRONMENTS = ["production", "development"] as const;
export type SentryEnvironment = (typeof SENTRY_ENVIRONMENTS)[number];

/** Where and as what a runtime reports. Null wherever no `SENTRY_ENVIRONMENT` is set: PR CI, tests, a fresh checkout. */
export type SentryTarget = { dsn: string; environment: SentryEnvironment; release: string };

export type Dsn = { protocol: "http" | "https"; publicKey: string; host: string; projectId: string };

/** `https://<key>@<host>/<projectId>`, the only shape Sentry hands out. `host` keeps its port. */
export function parseDsn(dsn: string): Dsn | null {
  const match = /^(https?):\/\/([0-9a-f]+)@([^/@\s]+)\/(\d+)$/.exec(dsn.trim());
  if (!match) return null;
  const [, protocol, publicKey, host, projectId] = match;
  return { protocol: protocol as Dsn["protocol"], publicKey, host, projectId };
}

export const envelopeUrl = ({ protocol, host, projectId }: Dsn) => `${protocol}://${host}/api/${projectId}/envelope/`;

/**
 * Reporting is production-only, with both `SENTRY_ENVIRONMENT` and `SENTRY_RELEASE`. Half a pair, an unknown environment,
 * or an environment for a project whose DSN is not provisioned is a problem, so the build or the Worker fails.
 */
export function parseSentryTarget(
  dsn: string,
  raw: { environment: string | null | undefined; release: string | null | undefined },
): { target: SentryTarget | null; problem: null } | { target: null; problem: string } {
  const environment = raw.environment?.trim() || null;
  const release = raw.release?.trim() || null;
  if (environment === "development") return { target: null, problem: null };
  if (!environment && !release) return { target: null, problem: null };
  if (!environment || !release) {
    return { target: null, problem: "Set both SENTRY_ENVIRONMENT and SENTRY_RELEASE or neither" };
  }
  if (!SENTRY_ENVIRONMENTS.includes(environment as SentryEnvironment)) {
    return {
      target: null,
      problem: `SENTRY_ENVIRONMENT must be ${SENTRY_ENVIRONMENTS.join(" or ")}, not "${environment}"`,
    };
  }
  if (!parseDsn(dsn)) {
    return { target: null, problem: "SENTRY_ENVIRONMENT is set, but the Sentry DSN is not provisioned" };
  }
  return { target: { dsn, environment: environment as SentryEnvironment, release }, problem: null };
}
