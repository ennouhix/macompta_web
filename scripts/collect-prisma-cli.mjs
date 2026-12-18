// Assemble les paquets nécessaires au CLI Prisma (`migrate deploy`) dans prisma-cli/node_modules,
// afin de les copier dans l'image finale sans embarquer toutes les dépendances de développement.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('node_modules');
const out = path.resolve('prisma-cli/node_modules');
const seen = new Set();

function dirOf(name) {
  return path.join(root, ...name.split('/'));
}

function visit(name) {
  if (seen.has(name)) return;
  if (!fs.existsSync(path.join(dirOf(name), 'package.json'))) return;
  seen.add(name);
  const pkg = JSON.parse(fs.readFileSync(path.join(dirOf(name), 'package.json'), 'utf8'));
  for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) visit(dep);
}

for (const start of ['prisma', '@prisma/client', '@prisma/config', '@prisma/engines']) visit(start);

fs.rmSync(path.resolve('prisma-cli'), { recursive: true, force: true });
for (const name of seen) {
  const dest = path.join(out, ...name.split('/'));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(dirOf(name), dest, { recursive: true, dereference: true });
}
console.log(`Prisma CLI: ${seen.size} paquets copiés dans prisma-cli/node_modules`);
