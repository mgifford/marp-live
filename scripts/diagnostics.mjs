#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import process from 'node:process';
import { createServer } from 'vite';

const args = process.argv.slice(2);
if (args.length !== 1 || args[0] === '--help' || args[0] === '-h') {
  console.error('Usage: node scripts/diagnostics.mjs <deck.md>');
  process.exit(args.length === 1 && (args[0] === '--help' || args[0] === '-h') ? 0 : 1);
}

const file = args[0];
let server;
try {
  server = await createServer({
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true },
  });
  const { diagnoseMarkdown } = await server.ssrLoadModule('/src/lib/diagnostics/index.ts');
  const markdown = await readFile(file, 'utf8');
  const report = await diagnoseMarkdown(markdown);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} catch (error) {
  console.error(`Diagnostics failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await server?.close();
}
