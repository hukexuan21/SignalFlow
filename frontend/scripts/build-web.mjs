import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const viteBin = path.join(
  root,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "vite.cmd" : "vite",
);
const res = spawnSync(
  viteBin,
  ["build", "--outDir", "dist-web", "--emptyOutDir", "true"],
  {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, VITE_EDITION: "web" },
  },
);
process.exit(res.status ?? 1);
