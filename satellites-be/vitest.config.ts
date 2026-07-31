import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    server: {
      // @wasmer/sgp4 is imported both via its package entry ("@wasmer/sgp4")
      // and via a deep subpath ("@wasmer/sgp4/src/bindings/sgp4/sgp4") that
      // resolve to the same file on disk. If Vitest transforms one path
      // through Vite and lets Node's native `require` load the other, the
      // WASM binding classes (Elements/Constants) end up defined twice,
      // and `instanceof` checks between them fail. Externalizing the whole
      // package forces both specifiers through the same native require.
      deps: {
        external: [/wasmer-sgp4/],
      },
    },
  },
});
