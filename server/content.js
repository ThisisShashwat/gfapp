// Content loader for server/content. Spoilers: never log what is inside these files.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONTENT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'content');

// Only the file name and error code, never the parse message: it can quote file contents.
function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`Content ${label} unreadable (${err.code ?? err.name})`);
    return null;
  }
}

function readDir(path, label) {
  let files;
  try {
    files = readdirSync(path).filter((file) => file.endsWith('.json')).sort();
  } catch {
    return null;
  }
  return files.map((file) => readJson(join(path, file), label + file)).filter((data) => data !== null);
}

export function createContentLoader(dir = CONTENT_DIR) {
  const cache = new Map();
  return (file) => {
    if (typeof file !== 'string' || !file) return null;
    if (!cache.has(file)) cache.set(file, file.endsWith('/') ? readDir(join(dir, file), file) : readJson(join(dir, file), file));
    return cache.get(file);
  };
}
