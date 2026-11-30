import { readFile } from "node:fs/promises";
import { parsePublicScript } from "../public-schema.mjs";

const data = parsePublicScript(await readFile(new URL("../data.js", import.meta.url), "utf8"));
const marker = JSON.parse(await readFile(new URL("../public-dashboard.json", import.meta.url), "utf8"));
if (marker.publicSourcesOnly !== true || marker.schemaVersion !== 1) throw new Error("Missing public dashboard marker");
console.log(`Public whitelist validated: ${data.listings.length} source records; generated ${data.generatedAt}`);
for (const row of data.coverage) console.log(JSON.stringify(row));
