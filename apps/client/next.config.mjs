import path from "node:path";
import { fileURLToPath } from "node:url";
const directory = path.dirname(fileURLToPath(import.meta.url));
export default {
  outputFileTracingRoot: path.join(directory, "../.."),
  turbopack: { root: path.join(directory, "../..") },
  experimental: { cpus: 2 },
};
