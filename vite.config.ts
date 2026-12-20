import { defineConfig, type Plugin } from "vite";
import solid from "vite-plugin-solid";
import { packGrammars } from "./src/lib/grammar";
// WebKit's inline workers cannot resolve module-relative imports. Pack the
// prepared grammar as data so neither pattern compilation nor parsing runs
// on the editing thread. Structured cloning alone drops emulation options.
function packedGrammars(): Plugin {
  const prefix = "virtual:kern-grammar/";
  return {
    name: "kern-grammars",
    resolveId(id) {
      if (id.startsWith(prefix)) return "\0" + id;
      return undefined;
    },
    async load(id) {
      if (!id.startsWith("\0" + prefix)) return;
      const name = id.slice(prefix.length + 1);
      if (!/^[a-z]+$/.test(name)) throw Error("Invalid grammar");
      const module: unknown = await import(
        "@shikijs/langs-precompiled/" + name
      );
      if (!module || typeof module !== "object" || !("default" in module))
        throw new Error("Missing bundled grammar");
      const grammar: unknown = module.default;
      const data = packGrammars(grammar);
      return "export default " + JSON.stringify(data);
    },
  };
}
export default defineConfig({
  plugins: [packedGrammars(), solid()],
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/target/**"] },
  },
  build: { target: "es2022" },
  worker: { format: "iife" },
});
