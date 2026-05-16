import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      {
        find: /^react\/jsx-runtime$/,
        replacement: resolve(__dirname, "./node_modules/react/jsx-runtime.js"),
      },
      {
        find: /^react\/jsx-dev-runtime$/,
        replacement: resolve(__dirname, "./node_modules/react/jsx-dev-runtime.js"),
      },
      {
        find: /^react-dom\/client$/,
        replacement: resolve(__dirname, "./node_modules/react-dom/client.js"),
      },
      {
        find: /^react-dom$/,
        replacement: resolve(__dirname, "./node_modules/react-dom/index.js"),
      },
      {
        find: /^react$/,
        replacement: resolve(__dirname, "./node_modules/react/index.js"),
      },
      {
        find: "@nrohan09/assistant-agent-ui/styles.css",
        replacement: resolve(
          __dirname,
          "../../packages/assistant-agent-ui/src/styles.css",
        ),
      },
      {
        find: "@nrohan09/assistant-agent-ui",
        replacement: resolve(
          __dirname,
          "../../packages/assistant-agent-ui/src/index.ts",
        ),
      },
      {
        find: /^@assistant-ui\/core\/react$/,
        replacement: resolve(
          __dirname,
          "./node_modules/@assistant-ui/core/dist/react/index.js",
        ),
      },
      {
        find: /^@assistant-ui\/core$/,
        replacement: resolve(
          __dirname,
          "./node_modules/@assistant-ui/core/dist/index.js",
        ),
      },
      {
        find: /^@assistant-ui\/react-langgraph$/,
        replacement: resolve(
          __dirname,
          "./node_modules/@assistant-ui/react-langgraph/dist/index.js",
        ),
      },
      {
        find: /^@assistant-ui\/react$/,
        replacement: resolve(
          __dirname,
          "./node_modules/@assistant-ui/react/dist/index.js",
        ),
      },
      {
        find: /^@assistant-ui\/store$/,
        replacement: resolve(
          __dirname,
          "./node_modules/@assistant-ui/store/dist/index.js",
        ),
      },
      {
        find: /^@langchain\/langgraph-sdk$/,
        replacement: resolve(
          __dirname,
          "./node_modules/@langchain/langgraph-sdk/dist/index.js",
        ),
      },
    ],
    dedupe: [
      "react",
      "react-dom",
      "@assistant-ui/core",
      "@assistant-ui/react",
      "@assistant-ui/react-langgraph",
      "@assistant-ui/store",
      "@langchain/langgraph-sdk",
    ],
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "@assistant-ui/core",
      "@assistant-ui/react",
      "@assistant-ui/react-langgraph",
      "@assistant-ui/store",
      "@langchain/langgraph-sdk",
    ],
  },
});
