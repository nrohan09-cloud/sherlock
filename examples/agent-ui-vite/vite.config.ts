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
        find: /^@langchain\/langgraph-sdk\/react$/,
        replacement: resolve(
          __dirname,
          "./node_modules/@langchain/langgraph-sdk/dist/react/index.js",
        ),
      },
      {
        find: /^@langchain\/langgraph-sdk$/,
        replacement: resolve(
          __dirname,
          "./node_modules/@langchain/langgraph-sdk/dist/index.js",
        ),
      },
      {
        find: "@deep-analyst-agent/agent-ui/styles.css",
        replacement: resolve(__dirname, "../../packages/agent-ui/src/styles.css"),
      },
      {
        find: "@deep-analyst-agent/agent-ui",
        replacement: resolve(__dirname, "../../packages/agent-ui/src/index.ts"),
      },
    ],
  },
  optimizeDeps: {
    include: ["react", "react-dom", "@langchain/langgraph-sdk", "@langchain/langgraph-sdk/react"],
  },
});
