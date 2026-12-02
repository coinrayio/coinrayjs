// Publish the built library a second time as @altrady/data (Altrady Data, formerly
// Coinray). Same code and version as coinrayjs; only the package name and metadata
// differ. Run after `npm publish` of coinrayjs (which builds dist):
//
//   node scripts/publish-altrady-data.mjs            # publishes
//   node scripts/publish-altrady-data.mjs --dry-run  # shows what would be published
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stage = path.join(root, ".publish", "altrady-data");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

if (!existsSync(path.join(root, "dist", "types", "index.d.ts"))) {
  throw new Error("dist is missing: run `npm run build` first");
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(path.join(root, "dist"), path.join(stage, "dist"), { recursive: true });
for (const file of ["README.md", "LICENSE", "CHANGELOG.md"]) cpSync(path.join(root, file), path.join(stage, file));

const { scripts, devDependencies, ...rest } = pkg;
writeFileSync(path.join(stage, "package.json"), JSON.stringify({
  ...rest,
  name: "@altrady/data",
  description: "Official JavaScript SDK for the Altrady Data API (formerly coinrayjs)",
  author: "Altrady B.V.",
  homepage: "https://www.altrady.com/market-data",
  keywords: ["altrady", "altrady-data", "crypto", "market-data", "websocket", "candles"],
  publishConfig: { access: "public" },
}, null, 2) + "\n");

const args = ["publish", "--access", "public", ...process.argv.slice(2)];
console.log(`npm ${args.join(" ")}  (in ${path.relative(root, stage)})`);
execFileSync("npm", args, { cwd: stage, stdio: "inherit" });
