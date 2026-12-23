import "server-only";
import { z } from "zod";
import { isTestIssuer, isTestnetUrl } from "@/lib/testnet";

/** An empty value in a .env file means "not set". */
const opt = z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().optional());
const secretKey = z.string().regex(/^S[A-Z2-7]{55}$/, "must be a Stellar secret key (S...)");
const address = z.string().regex(/^[GC][A-Z2-7]{55}$/, "must be a Stellar address");
const testnetUrl = z.url().refine(isTestnetUrl, "must be a Stellar testnet address. This prototype does not run on the public network");
const testIssuer = address.refine(isTestIssuer, "is the issuer of real USDC. Use a testnet issuer");
const contractId = z.string().regex(/^C[A-Z2-7]{55}$/, "must be a contract address (C...)");
const withDefault = <T extends z.ZodType<string>>(s: T, d: string) => z.preprocess((v) => (v === "" || v === undefined ? d : v), s);
const optional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === "" ? undefined : v), s.optional());

function group<T extends z.ZodRawShape>(name: string, shape: T) {
  const schema = z.object(shape);
  let cached: z.infer<typeof schema> | undefined;
  const read = () => {
    if (cached) return cached;
    const r = schema.safeParse(process.env);
    if (!r.success) {
      const problems = r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`${name} is not set up. ${problems}`);
    }
    return (cached = r.data);
  };
  return { read, ready: () => schema.safeParse(process.env).success };
}

export const supabaseEnv = group("Supabase", {
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
});

export const appEnv = group("The app", {
  APP_URL: z.url(),
  CRON_SECRET: z.string().min(24, "must be at least 24 characters"),
});

export const stellarEnv = group("Stellar testnet", {
  STELLAR_RPC_URL: withDefault(testnetUrl, "https://soroban-testnet.stellar.org"),
  STELLAR_HORIZON_URL: withDefault(testnetUrl, "https://horizon-testnet.stellar.org"),
  STELLAR_FRIENDBOT_URL: withDefault(testnetUrl, "https://friendbot.stellar.org"),
  USDC_ISSUER: withDefault(testIssuer, "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"),
  ESCROW_CONTRACT_ID: contractId,
  OPERATOR_SECRET_KEY: secretKey,
  ARBITER_SECRET_KEY: secretKey,
  SPENDER_SECRET_KEY: secretKey,
  TEST_FLOAT_SECRET_KEY: optional(secretKey),
  WALLET_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i, "must be 64 hex characters (openssl rand -hex 32)"),
});

/** Passkey accounts. Without these, only email sign-in can work, if it is switched on. */
export const passkeyEnv = group("Passkey sign-in", {
  // Opens customers' accounts and pays the network fees. Holds no customer money.
  SPONSOR_SECRET_KEY: secretKey,
  // May only announce a replacement passkey, which then waits out the contract's delay.
  RECOVERY_SECRET_KEY: secretKey,
  RECOVERY_CONTRACT_ID: contractId,
  // OpenZeppelin's shared passkey checker on testnet.
  WEBAUTHN_VERIFIER_ID: withDefault(contractId, "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F"),
});
export const passkeysReady = () => appEnv.ready() && supabaseEnv.ready() && stellarEnv.ready() && passkeyEnv.ready();

/**
 * Email sign-up, sign-in and recovery. Off unless asked for: it needs a real
 * email sender, and without one people would wait for messages that never come.
 */
export const emailOn = () => process.env.EMAIL_SIGN_IN === "on";

/** The one web address passkeys belong to. */
export const appOrigin = () => new URL(appEnv.read().APP_URL).origin;

export const x402Env = group("The page check service", {
  X402_SELLER_ADDRESS: address,
  X402_FACILITATOR_URL: optional(z.url()),
  X402_FACILITATOR_SECRET_KEY: optional(secretKey),
  X402_PAGE_CHECK_PRICE: withDefault(z.string(), "0.05"),
});

export const llmEnv = group("The AI model", {
  LLM_PROVIDER: z.enum(["google", "groq", "anthropic", "openai-compatible"]),
  LLM_API_KEY: z.string().min(1),
  LLM_MODEL: opt,
  LLM_BASE_URL: optional(z.url()),
});

export const searchEnv = group("Web search", { TAVILY_API_KEY: opt });

export function setupStatus() {
  return {
    app: appEnv.ready(),
    payments: stellarEnv.ready(),
    passkeys: passkeyEnv.ready(),
    model: llmEnv.ready(),
    search: Boolean(process.env.TAVILY_API_KEY),
    pageCheck: x402Env.ready(),
  };
}
/** We never take money for work we could not start. */
export const canTakeWork = () => appEnv.ready() && stellarEnv.ready() && llmEnv.ready();
