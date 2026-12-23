import { readFileSync, readdirSync } from "node:fs";
import { Networks } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { explorerAddress, explorerTx, isTestIssuer, isTestnetUrl } from "@/lib/testnet";

const REAL = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

describe("staying on testnet", () => {
  it.each(["https://soroban-testnet.stellar.org", "https://horizon-testnet.stellar.org", "https://friendbot.stellar.org", "https://stellar-testnet.example.com/key", "http://localhost:8000/rpc"])("accepts %s", (u) => expect(isTestnetUrl(u)).toBe(true));
  it.each(["https://horizon.stellar.org", "https://mainnet.sorobanrpc.com", "https://rpc.example.com/testnet", "https://nottestnet.example.com", "https://evil.com/?x=soroban-testnet.stellar.org", "http://soroban-testnet.stellar.org", "https://localhost.example.com", "nonsense", ""])("refuses %j", (u) => expect(isTestnetUrl(u)).toBe(false));
  it("refuses the issuer of real USDC", () => {
    expect(isTestIssuer(REAL)).toBe(false);
    expect(isTestIssuer("GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5")).toBe(true);
  });
  it("only links to the testnet explorer", () => {
    expect(explorerTx("ab")).toBe("https://stellar.expert/explorer/testnet/tx/ab");
    expect(explorerAddress("CABC")).toBe("https://stellar.expert/explorer/testnet/contract/CABC");
    expect(explorerAddress("GABC")).toBe("https://stellar.expert/explorer/testnet/account/GABC");
  });
});

describe("settings", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  const load = async (extra: Record<string, string> = {}) => {
    vi.resetModules();
    const key = `S${"A".repeat(55)}`;
    const env = { STELLAR_RPC_URL: "", STELLAR_HORIZON_URL: "", STELLAR_FRIENDBOT_URL: "", USDC_ISSUER: "", ESCROW_CONTRACT_ID: `C${"A".repeat(55)}`, OPERATOR_SECRET_KEY: key, ARBITER_SECRET_KEY: key, SPENDER_SECRET_KEY: key, TEST_FLOAT_SECRET_KEY: "", WALLET_ENCRYPTION_KEY: "0".repeat(64), ...extra };
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    return (await import("@/server/env")).stellarEnv;
  };
  it("defaults to testnet", async () => {
    const e = await load();
    expect(e.ready()).toBe(true);
    expect([e.read().STELLAR_RPC_URL, e.read().STELLAR_HORIZON_URL, e.read().STELLAR_FRIENDBOT_URL].every(isTestnetUrl)).toBe(true);
  });
  it.each([["STELLAR_RPC_URL", "https://mainnet.sorobanrpc.com"], ["STELLAR_HORIZON_URL", "https://horizon.stellar.org"], ["USDC_ISSUER", REAL]])("switches payments off when %s points at the public network", async (k, v) => {
    const e = await load({ [k]: v });
    expect(e.ready()).toBe(false);
    expect(() => e.read()).toThrow(k);
  });
  it("signs for testnet only", async () => {
    await load();
    const c = await import("@/server/stellar/config");
    expect(c.NETWORK_PASSPHRASE).toBe(Networks.TESTNET);
    expect(c.X402_NETWORK).toBe("stellar:testnet");
  });
});

it("nothing in the app names the public network", () => {
  const files = ["src", "scripts"].flatMap((d) => readdirSync(d, { recursive: true, encoding: "utf8" }).map((f) => `${d}/${f}`)).filter((f) => /\.tsx?$/.test(f));
  expect(files.length).toBeGreaterThan(50);
  for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/Networks\.PUBLIC|stellar:pubnet|stellar:mainnet|explorer\/public|\/\/horizon\.stellar\.org|Public Global Stellar Network/);
});
