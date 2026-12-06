import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, 'js', 'env.js');

const env = {
  SUPABASE_URL: (process.env.SUPABASE_URL || '').trim(),
  SUPABASE_ANON_KEY: (process.env.SUPABASE_ANON_KEY || '').trim()
};

mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `window.__ENV__ = Object.freeze(${JSON.stringify(env)});\n`, 'utf8');

console.log(env.SUPABASE_URL && env.SUPABASE_ANON_KEY
  ? 'js/env.js gerado com Supabase configurado'
  : 'js/env.js gerado sem chaves: modo demonstração (localStorage)');
