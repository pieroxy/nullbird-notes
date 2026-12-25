/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from "fs";
import { dirname, join, relative, resolve, sep } from "path";

/** src: a folder per app, and common. */
const SRC = resolve(__dirname, "../..");

function sources(folder: string): string[] {
  return readdirSync(folder).map((name) => join(folder, name))
    .flatMap((path) => (statSync(path).isDirectory() ? sources(path) : /\.ts$/.test(path) ? [path] : []));
}

/** "file -> what it imports", for each import {@code from} has no right to: only its own files, and common's. */
function forbidden(from: string): string[] {
  return sources(join(SRC, from)).flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/(?:\bfrom|\bimport|\bjest\.\w+(?:<.*>)?)\s*\(?\s*["'](\.[^"']+)["']/g)]
      .map((match) => relative(SRC, resolve(dirname(file), match[1])))
      .filter((target) => ![from, "common"].includes(target.split(sep)[0]))
      .map((target) => relative(SRC, file) + " -> " + target));
}

describe("Imports", () => {
  test.each(readdirSync(SRC))("%s imports only its own files and common's", (folder) => {
    expect(sources(join(SRC, folder)).length).toBeGreaterThan(0);
    expect(forbidden(folder)).toEqual([]);
  });
});
