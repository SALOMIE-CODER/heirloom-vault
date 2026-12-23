import { defineConfig } from "vite";

export default defineConfig({
  base: "/heirloom-vault/",
  build: {
    outDir: "dist",
    target: "es2022",
  },
  test: {
    environment: "jsdom",
    globals: true,
  },
});
