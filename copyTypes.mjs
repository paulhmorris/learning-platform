/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable no-undef */
import fs from "fs";
import path from "path";

const cmsRoot = path.join(import.meta.dirname, "../learning-platform-cms");
const destinationFolder = path.join(import.meta.dirname, "app/types/generated");

/**
 * Strapi 4.21's typegen emits `Attribute.Media` for every media field, dropping `multiple: true`,
 * so multi-media fields would be typed as a single file. Recover it from the CMS schema JSON.
 */
function getMultipleMediaFields() {
  const schemaFiles = fs
    .readdirSync(path.join(cmsRoot, "src"), { recursive: true })
    .filter((file) => file.endsWith(".json"))
    .map((file) => path.join(cmsRoot, "src", file));

  return schemaFiles.flatMap((file) => {
    const schema = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!schema.collectionName || !schema.attributes) return [];
    return Object.entries(schema.attributes)
      .filter(([, attribute]) => attribute.type === "media" && attribute.multiple)
      .map(([name]) => ({ collectionName: schema.collectionName, name }));
  });
}

function fixMultipleMedia(content, fields) {
  let result = content;
  for (const { collectionName, name } of fields) {
    const start = result.search(new RegExp(`collectionName: ['"]${collectionName}['"]`));
    if (start === -1) continue;
    const end = result.indexOf("\n}", start);
    const block = result
      .slice(start, end)
      .replace(new RegExp(`(\\n\\s+${name}: Attribute\\.Media)(?!<)`), "$1<undefined, true>");
    result = result.slice(0, start) + block + result.slice(end);
  }
  return result;
}

const multipleMediaFields = getMultipleMediaFields();

for (const fileName of ["contentTypes.d.ts", "components.d.ts"]) {
  const src = path.join(cmsRoot, "types/generated", fileName);
  if (!fs.existsSync(src)) {
    console.error(`Source file does not exist: ${src}`);
    process.exit(1);
  }

  const content = fs
    .readFileSync(src, "utf8")
    .replace(/from ["']@strapi\/strapi["']/g, 'from "@strapi/types"')
    .replace(/\bexport module\b/g, "export namespace");

  fs.mkdirSync(destinationFolder, { recursive: true });
  fs.writeFileSync(path.join(destinationFolder, fileName), fixMultipleMedia(content, multipleMediaFields));
  console.log(`Copied ${fileName}`);
}
