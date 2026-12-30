import esbuild from "esbuild";

const production = process.argv.includes("production");
const options = {
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian"],
  format: "cjs",
  target: "es2021",
  outfile: "main.js",
  sourcemap: production ? false : "inline",
  logLevel: "info",
};

if (production) {
  await esbuild.build(options);
} else {
  const context = await esbuild.context(options);
  await context.watch();
}
