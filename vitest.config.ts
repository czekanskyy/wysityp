import { paraglideVitePlugin } from "@inlang/paraglide-js";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The Svelte plugin compiles components and `.svelte.ts` modules for the
  // few component and session tests. Paraglide resolves the message module
  // those components import. Component tests opt into jsdom with a
  // `@vitest-environment jsdom` comment, so the rest stay on plain node.
  plugins: [paraglideVitePlugin({ project: "./project.inlang" }), svelte()],
  // Svelte must load its browser build, or `mount` is not available.
  resolve: { conditions: ["browser"] },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
