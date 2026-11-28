import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Retained upstream screens predate the compiler-oriented lint rules.
  // Their behavior is protected by the original financial/browser regressions;
  // migrate these effects separately from the local-runtime conversion.
  {
    files: [
      "app/investor/InvestorClient.tsx",
      "app/portfolio/**/*.tsx",
      "components/dashboard/**/*.tsx",
      "components/portfolio/**/*.tsx",
    ],
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
