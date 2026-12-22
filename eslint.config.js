// Lint for mistakes that tests can miss: undefined names (a missing import after a file
// split) and unused imports. Run with `npm run lint`, in a container like the tests.
import globals from "globals";
import react from "eslint-plugin-react";

export default [
  { ignores: ["dist/", "node_modules/"] },
  {
    files: ["**/*.{js,jsx,mjs}"],
    plugins: { react },
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": ["error", { args: "none", ignoreRestSiblings: true }],
      "react/jsx-uses-vars": "error",
      "react/jsx-no-undef": "error",
    },
  },
];
