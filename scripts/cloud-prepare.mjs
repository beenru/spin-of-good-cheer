import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
const must=['package.json','src/main.tsx','src/core.ts','src/sync.ts','src/style.css','index.html','cloud/worker.ts','wrangler.jsonc'];
for(const file of must)if(!existsSync(file)){console.error('Missing '+file+'. Extract this upgrade into a COPY of the full v1.2 project, not an empty folder.');process.exit(1);}
if(!['src/Wheel.tsx','src/Wheel.ts','src/Wheel.jsx','src/Wheel.js'].some(existsSync)){console.error('Missing original Wheel component. Keep the complete v1.2 project.');process.exit(1);}
const pkg=JSON.parse(readFileSync('package.json','utf8'));
pkg.version='1.3.0';pkg.scripts={...pkg.scripts,'build:cloud':'vite build --config vite.cloud.config.ts && node scripts/cloud-sw.mjs','deploy:cloud':'npm run build:cloud && wrangler deploy','dev:cloud':'npm run build:cloud && wrangler dev','test:cloud':'node --experimental-strip-types --test tests/cloud.test.mjs'};
pkg.devDependencies={...pkg.devDependencies,wrangler:'^4.0.0'};
writeFileSync('package.json',JSON.stringify(pkg,null,2)+'\n');
if(!existsSync('.gitignore')||!readFileSync('.gitignore','utf8').includes('# Cloud Edition:'))appendFileSync('.gitignore','\n# Cloud Edition: never commit credentials, database or event data\nnode_modules/\ndist/\n.wrangler/\n.dev.vars*\n.env*\ndata/\n*.sqlite\n*.sqlite-*\n*.db\n*.db-*\n*.log\n');
console.log('Cloud Edition prepared. Run npm install, then follow CLOUD-SETUP.md.');
