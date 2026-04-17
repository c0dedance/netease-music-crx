process.env.NODE_ENV = "development";

module.exports = {
  root: true,
  ignorePatterns: ["build", "tmp", ".plasmo", "node_modules"],
  overrides: [
    {
      files: ["*.{js,jsx}"],
      parser: "@babel/eslint-parser",
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          presets: ["@babel/preset-react"],
        },
        ecmaVersion: 2022,
        sourceType: "module",
        ecmaFeatures: {
          jsx: true,
        },
      },
      extends: ["react-app", "plugin:prettier/recommended"],
      globals: {
        chrome: "readonly",
        globalThis: true,
      },
    },
    {
      files: ["*.{ts,tsx}"],
      env: {
        browser: true,
        es2022: true,
        node: true,
        webextensions: true,
      },
      parser: "@typescript-eslint/parser",
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: "module",
        ecmaFeatures: {
          jsx: true,
        },
        project: null,
      },
      plugins: ["@typescript-eslint"],
      extends: [
        "eslint:recommended",
        "plugin:react/recommended",
        "plugin:react-hooks/recommended",
        "plugin:import/typescript",
        "plugin:jsx-a11y/recommended",
        "plugin:prettier/recommended",
      ],
      settings: {
        react: {
          version: "detect",
        },
      },
      globals: {
        chrome: "readonly",
        globalThis: true,
      },
      rules: {
        "react/react-in-jsx-scope": "off",
        "react/prop-types": "off",
        "@typescript-eslint/no-unused-vars": [
          "warn",
          { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
        "no-unused-vars": "off",
      },
    },
  ],
};
