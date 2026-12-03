import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["dist/", "config.js"] },
  js.configs.recommended,
  {
    files: ["app.js", "config.example.js", "google.js"],
    languageOptions: {
      globals: { ...globals.browser, L: "readonly", google: "readonly" },
    },
  },
  {
    files: ["sw.js"],
    languageOptions: {
      globals: globals.serviceworker,
    },
  },
  {
    files: ["scripts/**/*.mjs", "tests/**/*.js"],
    languageOptions: {
      globals: globals.node,
    },
  },
];
