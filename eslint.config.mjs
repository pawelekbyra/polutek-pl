import compat from "eslint-plugin-compat";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

const eslintConfig = [
  // Build output of the admin panel (apps/admin, a second Next.js app in this repo).
  { ignores: ["apps/admin/.next/**", "apps/admin/next-env.d.ts", "odoo/**", "docs/audit/**"] },
  ...nextCoreWebVitals,
  {
    // These rules are new "error"-level defaults as of eslint-config-next 16
    // (react-hooks v7). They flag ~58 pre-existing call sites across the codebase
    // that predate this upgrade. Downgraded to warn so `npm run lint` reflects the
    // real pre-upgrade baseline instead of failing CI on unrelated legacy code;
    // see docs/tickets for the follow-up to actually fix these call sites.
    // Same file set as the "next" config object that registers the react-hooks plugin: without it ESLint
    // also applies these rules to .cjs files (scripts/dev) where the plugin is not loaded and aborts.
    files: ["**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/globals": "warn",
      "react-hooks/error-boundaries": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/refs": "warn",
    },
  },
  {
    // Regex lookbehind needs Safari 16.4: older Safari rejects the WHOLE script at parse time, so the page
    // never hydrates. Code that can reach the browser must test the preceding character another way.
    files: ["{app,lib,components,hooks}/**/*.{js,jsx,mjs,ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[regex.pattern=/\\(\\?<(=|!)/]",
          message: "Regex lookbehind breaks Safari < 16.4 (whole script rejected). Capture the preceding character instead.",
        },
        {
          selector: "NewExpression[callee.name='RegExp'] > Literal[value=/\\(\\?<(=|!)/]",
          message: "Regex lookbehind breaks Safari < 16.4 (whole script rejected). Capture the preceding character instead.",
        },
      ],
    },
  },
  {
    // Web APIs the browser code uses must exist in every engine of the support floor (package.json "browserslist" =
    // tier 2 of docs/operations/DEVICE-SUPPORT-POLICY.md). Server-only code under lib/ and app/api is not shipped to browsers,
    // so only client-reachable folders are checked. A genuine exception goes on the line as
    // "// eslint-disable-next-line compat/compat -- <why it is safe: feature-detected, polyfilled, optional>".
    ...compat.configs["flat/recommended"],
    files: ["{app,components,lib}/**/*.{js,jsx,mjs,ts,tsx}"],
    ignores: ["app/api/**", "lib/**/*.server.*", "**/route.{ts,js}", "**/*.test.*"],
  },
];

export default eslintConfig;
