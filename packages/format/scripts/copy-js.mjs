// tsc does not emit the generated .js validators (they have .d.ts siblings); copy them into dist.
import { cp } from "node:fs/promises";
import { pkgPath } from "./common.mjs";

await cp(pkgPath("src/generated"), pkgPath("dist/src/generated"), {
  recursive: true,
  filter: (src) => !src.endsWith(".ts") || src.endsWith(".d.ts"),
});
