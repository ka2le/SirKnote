import { mkdir, cp, readFile, writeFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, sep } from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, "dist");
// Only remove this project's resolved build output, regardless of caller cwd.
if (output !== resolve(root, "dist") || !output.startsWith(resolve(root) + sep))
  throw new Error("Invalid build output");
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(resolve(root, "web"), output, { recursive: true });
await writeFile(resolve(output, ".nojekyll"), "");
const pkg = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
console.log(`Built SirKnote ${pkg.version} into dist/`);
