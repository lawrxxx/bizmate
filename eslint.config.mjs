import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/**", "contracts/**", "next-env.d.ts", "test-results/**", "playwright-report/**"] },
  ...next, ...ts,
  // Images come from short-lived private links, which the image optimiser cannot use.
  { rules: { "@next/next/no-img-element": "off" } },
];
export default config;
