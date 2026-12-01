import { defineConfig } from "vite";

export default defineConfig({
  build: {
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: () => "verify-proof.js",
    },
    target: "es2022",
    minify: "esbuild",
    sourcemap: true,
  },
});
