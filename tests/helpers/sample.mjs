// Loads the bundled raccoon project (cached) for tests.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { readProject, loadTextures, alphaProvider } from '../../src/project.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SAMPLE = path.join(ROOT, 'output');
let cache;
export async function sample() {
  if (!cache) {
    const p = await readProject(SAMPLE);
    const { textures } = await loadTextures(p.dir, p.model);
    cache = { json: JSON.stringify(p.model), textures, alphaOf: alphaProvider(textures) };
  }
  return { model: JSON.parse(cache.json), textures: cache.textures, alphaOf: cache.alphaOf };
}
export async function legacySample() {
  return JSON.parse(await readFile(path.join(SAMPLE, 'model.v0.3-original.json'), 'utf8'));
}
