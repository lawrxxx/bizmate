import { type KeyObject, createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";

/**
 * A passkey in software. It produces the same bytes a phone or laptop would,
 * signed with a real key, so nothing on the server side has to be faked. The
 * overrides let tests play a dishonest browser.
 */
export class Authenticator {
  readonly id = randomBytes(20);
  private key: KeyObject;
  private point: Buffer;
  private handle: string | undefined;
  counter = 0;
  constructor(public origin = process.env.APP_URL!, public counts = false) {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.key = privateKey;
    const j = publicKey.export({ format: "jwk" });
    this.point = Buffer.concat([Buffer.from(j.x!, "base64url"), Buffer.from(j.y!, "base64url")]);
  }
  private authData(flags: number, rpId: string, extra = Buffer.alloc(0)) {
    if (this.counts) this.counter++;
    const n = Buffer.alloc(4); n.writeUInt32BE(this.counter);
    return Buffer.concat([createHash("sha256").update(rpId).digest(), Buffer.from([flags]), n, extra]);
  }
  private client(type: string, challenge: string, o: Overrides) {
    return Buffer.from(JSON.stringify({ type, challenge, origin: o.origin ?? this.origin, crossOrigin: o.crossOrigin ?? false }));
  }
  create(options: { challenge: string; rp: { id?: string }; user: { id: string } }, o: Overrides = {}): RegistrationResponseJSON {
    this.handle = options.user.id;
    const head = (major: number, n: number) => n < 24 ? Buffer.from([major << 5 | n]) : n < 256 ? Buffer.from([major << 5 | 24, n]) : Buffer.from([major << 5 | 25, n >> 8, n & 255]);
    const text = (s: string) => Buffer.concat([head(3, s.length), Buffer.from(s)]), bytes = (b: Buffer) => Buffer.concat([head(2, b.length), b]);
    const cose = Buffer.concat([Buffer.from([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21]), bytes(this.point.subarray(0, 32)), Buffer.from([0x22]), bytes(this.point.subarray(32))]);
    const data = this.authData(o.flags ?? 0x5d, o.rpId ?? options.rp.id!, Buffer.concat([Buffer.alloc(16), Buffer.from([0, this.id.length]), this.id, cose]));
    const attestation = Buffer.concat([head(5, 3), text("fmt"), text("none"), text("attStmt"), head(5, 0), text("authData"), bytes(data)]);
    const id = this.id.toString("base64url");
    return { id, rawId: id, type: "public-key", clientExtensionResults: {}, authenticatorAttachment: "platform", response: {
      clientDataJSON: this.client("webauthn.create", options.challenge, o).toString("base64url"), attestationObject: attestation.toString("base64url"), transports: ["internal"],
    } };
  }
  get(options: { challenge: string; rpId?: string }, o: Overrides = {}): AuthenticationResponseJSON {
    const data = this.authData(o.flags ?? 0x1d, o.rpId ?? options.rpId!), client = this.client("webauthn.get", options.challenge, o);
    const id = this.id.toString("base64url");
    return { id, rawId: id, type: "public-key", clientExtensionResults: {}, response: {
      clientDataJSON: client.toString("base64url"), authenticatorData: data.toString("base64url"), userHandle: this.handle,
      signature: sign("sha256", Buffer.concat([data, createHash("sha256").update(client).digest()]), this.key).toString("base64url"),
    } };
  }
}
interface Overrides { origin?: string; rpId?: string; flags?: number; crossOrigin?: boolean }
