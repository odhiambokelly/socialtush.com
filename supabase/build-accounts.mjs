// Copies the tool list of assets/js/tools-registry.js into supabase/accounts.sql (between the two marker lines).
import fs from 'node:fs';
await import('../assets/js/tools-registry.js');
const f = new URL('./accounts.sql', import.meta.url), q = (s) => "'" + s.replace(/'/g, "''") + "'";
const rows = ST_TOOLS.tools.map((t, i) => `  (${q(t.id)}, ${q(t.name)}, ${q(t.cat)}, ${q(t.save)}, ${i + 1})`).join(',\n');
const s = fs.readFileSync(f, 'utf8');
fs.writeFileSync(f, s.replace(/(-- tools:start\n)[\s\S]*?(-- tools:end)/, (_, a, b) => a + rows + '\n' + b));
console.log(ST_TOOLS.tools.length + ' tools written');
