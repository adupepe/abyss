import { defineConfig } from "vite";

// Relative base so the build works at the domain root and in a repo subdirectory
// such as https://adupepe.github.io/abyss/.
export default defineConfig({
  base: "./",
});
