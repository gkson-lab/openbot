// Builds the engine into one executable for the desktop app to run as its sidecar. Tauri looks for it as
// app/src-tauri/binaries/openbot-engine-<target triple>, so the name carries the platform it was built for.
//
//   bun scripts/sidecar.ts            for this computer
//   bun scripts/sidecar.ts --target bun-windows-x64   to cross-compile (see `bun build --help` for targets)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { $ } from 'bun';

const TRIPLES: Record<string, string> = {
  'bun-windows-x64': 'x86_64-pc-windows-msvc',
  'bun-linux-x64': 'x86_64-unknown-linux-gnu',
  'bun-linux-arm64': 'aarch64-unknown-linux-gnu',
  'bun-darwin-x64': 'x86_64-apple-darwin',
  'bun-darwin-arm64': 'aarch64-apple-darwin',
};

function hostTarget(): string {
  const os = process.platform === 'win32' ? 'windows' : process.platform;
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  return `bun-${os}-${arch}`;
}

const i = process.argv.indexOf('--target');
const target = i > 0 ? process.argv[i + 1]! : hostTarget();
const triple = TRIPLES[target];
if (!triple) throw new Error(`Unknown target ${target}. Known: ${Object.keys(TRIPLES).join(', ')}`);

const root = join(import.meta.dir, '..');
const outDir = join(root, '..', 'app', 'src-tauri', 'binaries');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, `openbot-engine-${triple}${target.includes('windows') ? '.exe' : ''}`);
await $`bun build ${join(root, 'src', 'main.ts')} --compile --minify --target ${target} --outfile ${out}`;
console.log(`Built ${out}`);
