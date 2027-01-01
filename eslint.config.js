import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";

/**
 * The module layers of ARCHITECTURE.md, lowest first. A folder may not import
 * from any folder in a later row. Test files are exempt.
 */
const LAYERS = [
  ["src/types"],
  ["src/lib/shared", "src/lib/platform"],
  ["src/lib/packs", "src/stores"],
  ["src/lib/security", "src/lib/models", "src/lib/history", "src/lib/knowledge", "src/lib/ui"],
  ["src/lib/tools"],
  ["src/lib/cli"],
  ["src/lib/engine"],
  ["src/lib/channelRuntime"],
  ["src/lib/routines"],
  ["src/hooks"],
  ["src/components"],
  ["src/views", "src/site"],
];
/** Pure files the stores and packs may use although their module sits higher. */
const LEAVES = ["lib/models/catalog", "lib/models/aiConfig", "lib/history/record"];

const layerRules = LAYERS.slice(0, -1).map((dirs, i) => {
  const higher = LAYERS.slice(i + 1)
    .flat()
    .map((dir) => dir.replace("src/", ""));
  const allowed = i === 2 ? `(?!(${LEAVES.join("|")})$)` : "";
  return {
    files: dirs.map((dir) => `${dir}/**/*.{ts,tsx}`),
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: `^@/${allowed}(${higher.join("|")})(/|$)`,
              message: "This module is in a higher layer. See ARCHITECTURE.md.",
            },
          ],
        },
      ],
    },
  };
});

export default tseslint.config(
  { ignores: ["dist", "docs", "src-tauri", "node_modules", "public", "coverage"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": ["error", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "smart"],
    },
  },
  ...layerRules,
  {
    // Each screen folder stands alone; what two of them need lives in components/.
    files: ["src/views/*/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(@/views|(\\.\\./)+(agent|settings|workshop))/",
              message: "Move what two screens share to src/components. See ARCHITECTURE.md.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/__tests__/**", "src/test/**"],
    rules: { "@typescript-eslint/no-explicit-any": "off", "no-console": "off" },
  },
);
