import { afterEach, describe, expect, test } from "bun:test";
import {
  createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify,
} from "node:crypto";
import {
  encryptPushPayload, generateOwnerToken, generateVapidKeys, hashOwnerToken,
  mapWithConcurrency, ownerTokenMatches, sendWebPush, validPushEndpoint,
  type PushTarget,
} from "../src/push";

const realFetch = globalThis.fetch;
let fetchCalls: Array<{ url: string; init?: RequestInit }> = [];

afterEach(() => {
  globalThis.fetch = realFetch;
  fetchCalls = [];
});

function fakeFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): void {
  fetchCalls = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    fetchCalls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
}

function makeSubscription() {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const authSecret = randomBytes(16);
  return {
    ua,
    authSecret,
    p256dh: ua.getPublicKey().toString("base64url"),
    auth: authSecret.toString("base64url"),
  };
}

function decryptRecord(
  body: Buffer,
  uaPrivate: Uint8Array,
  uaPublic: Buffer,
  authSecret: Buffer,
): Buffer {
  const salt = body.subarray(0, 16);
  const asPublic = body.subarray(21, 86);
  const encrypted = body.subarray(86);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(uaPrivate));
  const shared = ecdh.computeSecret(asPublic);
  const prkKey = createHmac("sha256", authSecret).update(shared).digest();
  const ikm = createHmac("sha256", prkKey)
    .update(Buffer.from("WebPush: info\0", "utf8"))
    .update(uaPublic)
    .update(asPublic)
    .update(Buffer.from([1]))
    .digest()
    .subarray(0, 32);
  const prk = createHmac("sha256", salt).update(ikm).digest();
  const cek = createHmac("sha256", prk)
    .update(Buffer.from("Content-Encoding: aes128gcm\0", "utf8"))
    .update(Buffer.from([1]))
    .digest()
    .subarray(0, 16);
  const nonce = createHmac("sha256", prk)
    .update(Buffer.from("Content-Encoding: nonce\0", "utf8"))
    .update(Buffer.from([1]))
    .digest()
    .subarray(0, 12);
  const tag = encrypted.subarray(encrypted.length - 16);
  const ciphertext = encrypted.subarray(0, encrypted.length - 16);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

describe("push endpoints", () => {
  test("accepts known HTTPS push service hosts and normalizes the URL", () => {
    expect(validPushEndpoint("https://web.push.apple.com/abc")).toBe("https://web.push.apple.com/abc");
    expect(validPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"))
      .toBe("https://updates.push.services.mozilla.com/wpush/v2/abc");
    expect(validPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"))
      .toBe("https://fcm.googleapis.com/fcm/send/abc");
    expect(validPushEndpoint("https://android.googleapis.com/gcm/send/abc"))
      .toBe("https://android.googleapis.com/gcm/send/abc");
    expect(validPushEndpoint("https://wns2-bl2p.notify.windows.com/w/?token=abc"))
      .toBe("https://wns2-bl2p.notify.windows.com/w/?token=abc");
    expect(validPushEndpoint("https://WEB.PUSH.APPLE.COM/abc")).toBe("https://web.push.apple.com/abc");
    expect(validPushEndpoint("https://web.push.apple.com:443/abc")).toBe("https://web.push.apple.com/abc");
  });

  test("rejects non-HTTPS, credentialed, odd-port, and unknown hosts", () => {
    const rejected: Array<string | undefined> = [
      undefined,
      "",
      "not a url",
      "http://web.push.apple.com/abc",
      "https://user:pass@web.push.apple.com/abc",
      "https://web.push.apple.com:8443/abc",
      "https://example.com/push",
      "https://web.push.apple.com.evil.example/abc",
      "https://evilpush.apple.com/abc",
      "https://fcm.googleapis.com.evil.example/abc",
      "https://fcm.googleapis.com@evil.example/push",
      "https://[::1]/push",
      "https://evil.push.apple.com:9999/abc",
    ];
    for (const value of rejected) expect(validPushEndpoint(value)).toBeNull();
    expect(validPushEndpoint(`https://web.push.apple.com/${"a".repeat(2000)}`)).toBeNull();
  });
});

describe("push encryption and VAPID keys", () => {
  test("generateVapidKeys returns an uncompressed P-256 public point and 32-byte scalar", () => {
    const keys = generateVapidKeys();
    const publicKey = Buffer.from(keys.publicKey, "base64url");
    const privateKey = Buffer.from(keys.privateKey, "base64url");
    expect(publicKey.length).toBe(65);
    expect(publicKey[0]).toBe(4);
    expect(privateKey.length).toBe(32);
    expect(generateVapidKeys().privateKey).not.toBe(keys.privateKey);
  });

  test("encryptPushPayload writes the RFC 8291 header and decrypts to the original payload", () => {
    const sub = makeSubscription();
    const uaPublic = sub.ua.getPublicKey();
    const as = createECDH("prime256v1");
    as.generateKeys();
    const salt = randomBytes(16);
    const plaintext = Buffer.from(JSON.stringify({ title: "Kronos", body: "Call locked" }), "utf8");

    const body = encryptPushPayload(plaintext, sub.p256dh, sub.auth, {
      salt,
      asPrivate: as.getPrivateKey(),
    });

    expect(body.subarray(0, 16).equals(salt)).toBe(true);
    expect(body.readUInt32BE(16)).toBe(4096);
    expect(body.readUInt8(20)).toBe(65);
    expect(body.subarray(21, 86).equals(as.getPublicKey())).toBe(true);
    expect(body.length).toBe(86 + plaintext.length + 1 + 16);

    const record = decryptRecord(body, sub.ua.getPrivateKey(), uaPublic, sub.authSecret);
    expect(record.at(-1)).toBe(2);
    expect(record.subarray(0, record.length - 1).equals(plaintext)).toBe(true);

    const randomBody = encryptPushPayload(plaintext, sub.p256dh, sub.auth);
    expect(randomBody.equals(body)).toBe(false);
    expect(randomBody.subarray(0, 16).equals(body.subarray(0, 16))).toBe(false);
  });

  test("encryptPushPayload rejects malformed subscription keys and salt", () => {
    const sub = makeSubscription();
    const plaintext = Buffer.from("hello", "utf8");
    const shortKey = Buffer.alloc(10).toString("base64url");
    const shortAuth = Buffer.alloc(8).toString("base64url");
    expect(() => encryptPushPayload(plaintext, shortKey, sub.auth)).toThrow("invalid p256dh key");
    expect(() => encryptPushPayload(plaintext, sub.p256dh, shortAuth)).toThrow("invalid auth secret");
    expect(() => encryptPushPayload(plaintext, sub.p256dh, sub.auth, { salt: Buffer.alloc(8) }))
      .toThrow("invalid salt");
  });
});

describe("sendWebPush", () => {
  const payload = { title: "Kronos", body: "Test alert" };

  test("posts encrypted bytes with a signed VAPID header", async () => {
    const sub = makeSubscription();
    const keys = generateVapidKeys();
    const target: PushTarget = {
      endpoint: "https://web.push.apple.com/test/abc",
      p256dh: sub.p256dh,
      auth: sub.auth,
    };
    fakeFetch(async () => new Response(null, { status: 201 }));

    const now = Math.floor(Date.now() / 1000);
    const result = await sendWebPush(target, payload, keys);
    expect(result).toEqual({ ok: true, status: 201, gone: false });
    expect(fetchCalls.length).toBe(1);
    const call = fetchCalls[0]!;
    expect(call.url).toBe(target.endpoint);
    expect(call.init?.method).toBe("POST");
    expect(call.init?.redirect).toBe("error");
    const headers = call.init?.headers as Record<string, string>;
    expect(headers["content-encoding"]).toBe("aes128gcm");
    expect(headers["content-type"]).toBe("application/octet-stream");
    expect(headers.ttl).toBe("3600");
    expect(headers.urgency).toBe("high");
    expect((call.init?.body as Uint8Array).byteLength).toBeGreaterThan(86 + payload.body.length);

    const auth = headers.authorization ?? "";
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(auth);
    expect(match).not.toBeNull();
    const token = match![1]!;
    expect(match![2]).toBe(keys.publicKey);
    const parts = token.split(".");
    expect(parts.length).toBe(3);
    const [headerPart, claimsPart, signaturePart] = parts as [string, string, string];
    expect(JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8")))
      .toEqual({ typ: "JWT", alg: "ES256" });
    const claims = JSON.parse(Buffer.from(claimsPart, "base64url").toString("utf8")) as {
      aud: string; exp: number; sub: string;
    };
    expect(claims.aud).toBe("https://web.push.apple.com");
    expect(claims.sub).toBe("https://github.com/BrxthaKnxwledge/kronos");
    expect(claims.exp - now).toBeGreaterThanOrEqual(12 * 3600 - 5);
    expect(claims.exp - now).toBeLessThanOrEqual(12 * 3600 + 5);

    const publicKey = Buffer.from(keys.publicKey, "base64url");
    const verifyKey = createPublicKey({
      key: {
        kty: "EC", crv: "P-256",
        x: publicKey.subarray(1, 33).toString("base64url"),
        y: publicKey.subarray(33, 65).toString("base64url"),
      },
      format: "jwk",
    });
    const signature = Buffer.from(signaturePart, "base64url");
    expect(signature.length).toBe(64);
    expect(verify(
      "sha256",
      Buffer.from(`${headerPart}.${claimsPart}`, "ascii"),
      { key: verifyKey, dsaEncoding: "ieee-p1363" },
      signature,
    )).toBe(true);
  });

  test("reports gone subscriptions and other HTTP failures without throwing", async () => {
    const sub = makeSubscription();
    const keys = generateVapidKeys();
    const target: PushTarget = {
      endpoint: "https://web.push.apple.com/test/gone",
      p256dh: sub.p256dh,
      auth: sub.auth,
    };

    fakeFetch(async () => new Response(null, { status: 404 }));
    expect(await sendWebPush(target, payload, keys)).toEqual({ ok: false, status: 404, gone: true });

    fakeFetch(async () => new Response(null, { status: 410 }));
    expect(await sendWebPush(target, payload, keys)).toEqual({ ok: false, status: 410, gone: true });

    fakeFetch(async () => new Response(null, { status: 503 }));
    expect(await sendWebPush(target, payload, keys)).toEqual({ ok: false, status: 503, gone: false });

    fakeFetch(async () => { throw new Error("network down"); });
    expect(await sendWebPush(target, payload, keys)).toEqual({ ok: false, status: 0, gone: false });
  });

  test("rejects bad endpoints, oversized payloads, and bad keys before calling fetch", async () => {
    const sub = makeSubscription();
    const keys = generateVapidKeys();
    const target: PushTarget = {
      endpoint: "https://web.push.apple.com/test/abc",
      p256dh: sub.p256dh,
      auth: sub.auth,
    };
    fakeFetch(async () => new Response(null, { status: 201 }));

    expect(await sendWebPush({ ...target, endpoint: "https://evil.example/push" }, payload, keys))
      .toEqual({ ok: false, status: 0, gone: false });
    expect(await sendWebPush(target, { ...payload, body: "x".repeat(4000) }, keys))
      .toEqual({ ok: false, status: 0, gone: false });
    expect(await sendWebPush({ ...target, p256dh: "invalid" }, payload, keys))
      .toEqual({ ok: false, status: 0, gone: false });
    expect(fetchCalls.length).toBe(0);
  });
});

describe("owner tokens and bounded fan-out", () => {
  test("owner token hashes match only the issued token", () => {
    const token = generateOwnerToken();
    expect(token.length).toBeGreaterThan(20);
    expect(generateOwnerToken()).not.toBe(token);
    const hash = hashOwnerToken(token);
    expect(hash).not.toContain(token);
    expect(ownerTokenMatches(token, hash)).toBe(true);
    expect(ownerTokenMatches("wrong", hash)).toBe(false);
    expect(ownerTokenMatches(undefined, hash)).toBe(false);
    expect(ownerTokenMatches(token, null)).toBe(false);
  });

  test("mapWithConcurrency caps in-flight work and keeps order", async () => {
    let inFlight = 0;
    let peak = 0;
    const items = Array.from({ length: 50 }, (_, i) => i);
    const results = await mapWithConcurrency(items, 20, async (item) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return item * 2;
    });
    expect(peak).toBeLessThanOrEqual(20);
    expect(peak).toBeGreaterThan(1);
    expect(results).toEqual(items.map((i) => i * 2));
    expect(await mapWithConcurrency([], 20, async (x: number) => x)).toEqual([]);
  });
});
