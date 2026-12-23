import { sign } from "node:crypto";
import type { Bindings } from "./api.ts";

// Public identifiers of the iOS app. The signing key is a Worker secret.
const team = "FNYFHG5SV7";
const topic = "com.stefan.speakeasy";

/** `badge` is whether this device shows a count on the app icon. */
export type AppleDevice = { apple: string; sandbox: boolean; badge?: boolean };
/** With only a badge, it changes the app icon without showing anything. */
export type AppleNotification = {
  aps: { alert?: { title: string; body: string }; "thread-id"?: string; sound?: "default"; badge?: number };
  url?: string | null;
  seq?: number;
};

export function appleReady(env: Bindings) {
  return !!(env.APNS_KEY_ID && env.APNS_PRIVATE_KEY_B64);
}

let issued: { key: string; at: number; token: string } | undefined;
// Apple refuses a token older than an hour and throttles new ones made more often than every 20 minutes.
function providerToken(env: Bindings) {
  const key = env.APNS_KEY_ID!;
  if (issued?.key === key && Date.now() - issued.at < 40 * 60_000) return issued.token;
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = `${encode({ alg: "ES256", kid: key })}.${encode({ iss: team, iat: Math.floor(Date.now() / 1000) })}`;
  const signature = sign("sha256", Buffer.from(claims), {
    // Workers reject a KeyObject here, though Node and Bun take one.
    key: Buffer.from(env.APNS_PRIVATE_KEY_B64!, "base64").toString("utf8"),
    dsaEncoding: "ieee-p1363",
  });
  issued = { key, at: Date.now(), token: `${claims}.${signature.toString("base64url")}` };
  return issued.token;
}

/** Resolves to whether Apple says the device no longer has the app. */
export async function sendApple(env: Bindings, device: AppleDevice, notification: AppleNotification) {
  const host = device.sandbox ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  const response = await fetch(`https://${host}/3/device/${device.apple}`, {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: {
      authorization: `bearer ${providerToken(env)}`,
      "apns-topic": topic,
      "apns-push-type": "alert",
      "apns-expiration": String(Math.floor(Date.now() / 1000) + 3600),
    },
    body: JSON.stringify(notification),
  });
  if (response.ok) {
    await response.body?.cancel();
    return false;
  }
  const { reason } = await response.json<{ reason?: string }>().catch(() => ({ reason: undefined }));
  if (response.status === 410 || reason === "BadDeviceToken") return true;
  throw new Error(`Apple refused a notification: ${response.status} ${reason ?? ""}`);
}
