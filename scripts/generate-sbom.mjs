/**
 * Generate a CycloneDX 1.5 software bill of materials from the installed
 * pnpm dependency graph. Usage: pnpm sbom [--output <file>]
 */
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputIndex = process.argv.indexOf('--output');
const outputPath = path.resolve(
  root,
  outputIndex === -1 ? 'artifacts/marp-live.cdx.json' : process.argv[outputIndex + 1],
);

const raw = execFileSync('pnpm', ['list', '--json', '--depth', 'Infinity'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const [project] = JSON.parse(raw);

function collect(entry, scope, refs, edges) {
  for (const [name, info] of Object.entries(entry ?? {})) {
    const version = info.version ?? 'unknown';
    const ref = `${name}@${version}`;
    refs[scope].add(ref);
    const component = components.get(ref) ?? {
      type: 'library',
      'bom-ref': ref,
      name,
      version,
      purl: `pkg:npm/${name.startsWith('@') ? `%40${name.slice(1).replace('/', '%2F')}` : name}@${version}`,
      properties: [],
    };
    component.properties = [
      { name: 'pnpm:scope', value: refs.production.has(ref) ? 'production' : 'development' },
    ];
    components.set(ref, component);
    const childRefs = [];
    for (const [childName, childInfo] of Object.entries(info.dependencies ?? {})) {
      const childRef = `${childName}@${childInfo.version ?? 'unknown'}`;
      childRefs.push(childRef);
      if (!refs[scope].has(childRef)) collect({ [childName]: childInfo }, scope, refs, edges);
    }
    edges.set(ref, new Set([...(edges.get(ref) ?? []), ...childRefs]));
  }
}

const components = new Map();
const edges = new Map();
const refs = { production: new Set(), development: new Set() };

// Walk production first: a package reachable from both scopes is production.
for (const [scope, entry] of [
  ['production', project.dependencies],
  ['development', project.devDependencies],
]) {
  for (const [name, info] of Object.entries(entry ?? {})) {
    const ref = `${name}@${info.version}`;
    if (scope === 'development' && refs.production.has(ref)) continue;
    collect({ [name]: info }, scope, refs, edges);
  }
}

// Re-evaluate scope labels now that both reachability sets are populated.
for (const component of components.values()) {
  const ref = component['bom-ref'];
  component.properties = [{
    name: 'pnpm:scope',
    value: refs.production.has(ref) ? 'production' : 'development',
  }];
}

const sorted = [...components.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const bom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: [{ vendor: 'marp-live', name: 'scripts/generate-sbom.mjs', version: '1.0.0' }],
    component: {
      type: 'application',
      name: project.name,
      version: project.version,
      purl: `pkg:npm/${project.name}@${project.version}`,
    },
  },
  components: sorted,
  dependencies: [
    {
      ref: `${project.name}@${project.version}`,
      dependsOn: ['dependencies', 'devDependencies'].flatMap(scope =>
        Object.keys(project[scope] ?? {}).map(
          name => `${name}@${project[scope][name].version}`,
        ),
      ),
    },
    ...sorted.map(component => ({
      ref: component['bom-ref'],
      dependsOn: [...(edges.get(component['bom-ref']) ?? [])].sort(),
    })),
  ],
};

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(bom, null, 2)}\n`);
console.log(`Wrote ${path.relative(root, outputPath)} (${sorted.length} components: ${refs.production.size} production, ${sorted.length - refs.production.size} development-only)`);
