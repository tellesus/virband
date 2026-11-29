import { build } from "esbuild";
import fs from "node:fs";

fs.mkdirSync("dist", { recursive: true });
await build({
  entryPoints: ["client/main.ts"],
  bundle: true,
  outfile: "dist/app.js",
  target: "es2020",
  sourcemap: true,
  logLevel: "info",
});
fs.copyFileSync("client/index.html", "dist/index.html");
fs.copyFileSync("client/soundcheck.html", "dist/soundcheck.html");
console.log("Built client -> dist/");
