import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { $ } from "bun";

const root = fileURLToPath(new URL("..", import.meta.url));
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
const deployToken = process.env.CLOUDFLARE_DEPLOY_TOKEN?.trim();
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN?.trim();

if (!accountId || !deployToken) {
  throw new Error("Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_DEPLOY_TOKEN.");
}
if (!sentryAuthToken) {
  throw new Error("Missing SENTRY_AUTH_TOKEN. Sync it with 'bun run secrets:github' or run via 'bun run deploy'.");
}

const release =
  process.env.SENTRY_RELEASE?.trim() || (await $`git rev-parse HEAD`.cwd(root).text()).trim();
const sentryEnv = {
  ...process.env,
  SENTRY_ORG: "self-uo7",
  SENTRY_AUTH_TOKEN: sentryAuthToken,
  SENTRY_ENVIRONMENT: "production",
  SENTRY_RELEASE: release,
};
const cloudflareEnv = {
  ...process.env,
  CLOUDFLARE_ACCOUNT_ID: accountId,
  CLOUDFLARE_API_TOKEN: deployToken,
  WRANGLER_SEND_METRICS: "false",
};

const deployDir = `${root}/.wrangler/deploy`;
await rm(deployDir, { recursive: true, force: true });

try {
  await $`bun run web:build`.cwd(root).env(sentryEnv);
  // Bundle first and deploy with --no-bundle so the debug IDs injected into the Worker match what runs.
  await $`bunx wrangler deploy --dry-run --outdir .wrangler/deploy`.cwd(root).env(cloudflareEnv);

  await $`bunx sentry-cli releases new -p speakeasy-web -p speakeasy-worker ${release}`.cwd(root).env(sentryEnv);
  await $`bunx sentry-cli releases set-commits ${release} --auto --ignore-missing`.cwd(root).env(sentryEnv);
  await $`bunx sentry-cli sourcemaps inject apps/web/build .wrangler/deploy`.cwd(root).env(sentryEnv);
  await $`bunx sentry-cli sourcemaps upload -p speakeasy-web --release ${release} apps/web/build`.cwd(root).env(sentryEnv);
  await $`bunx sentry-cli sourcemaps upload -p speakeasy-worker --release ${release} .wrangler/deploy`.cwd(root).env(sentryEnv);

  // Delete web source maps before publishing static assets so they are never served publicly.
  for await (const map of new Bun.Glob("**/*.map").scan({ cwd: `${root}/apps/web/build`, absolute: true })) {
    await rm(map, { force: true });
  }

  await $`bunx wrangler deploy -c wrangler.pages.jsonc`.cwd(root).env(cloudflareEnv);
  await $`bunx wrangler deploy -c wrangler.jsonc --no-bundle .wrangler/deploy/worker.js --var SENTRY_ENVIRONMENT:production --var ${`SENTRY_RELEASE:${release}`}`
    .cwd(root)
    .env(cloudflareEnv);

  await $`bunx sentry-cli releases finalize ${release}`.cwd(root).env(sentryEnv);
  await $`bunx sentry-cli deploys new --release ${release} -e production`.cwd(root).env(sentryEnv);
} finally {
  await rm(deployDir, { recursive: true, force: true });
}
