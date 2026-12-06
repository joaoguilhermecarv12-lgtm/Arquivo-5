# ARCHIVE-05

SPA estática (HTML, CSS e ES Modules) pronta para Vercel + Supabase.

## Rodar localmente
`python3 -m http.server 8000` e abra http://localhost:8000. Sem chaves do Supabase o app entra em modo demonstração (localStorage, login com qualquer credencial).

## Supabase
1. Crie o projeto e execute `supabase/schema.sql` no SQL Editor (tabelas, RLS, bucket privado `portraits`).
2. Crie o único usuário operador em Authentication > Users e desative "Allow new users to sign up".
3. Preencha as duas chaves em `js/env.js`.

## Vercel
Configure as duas variáveis no projeto e faça o deploy. O site é estático e não precisa de build. Para ligar o Supabase, edite `js/env.js` e preencha `SUPABASE_URL` e `SUPABASE_ANON_KEY` (a anon key é pública; a proteção dos dados é o RLS do `schema.sql`).

## Atalhos
`Ctrl/Cmd K` busca, `1` ou `Esc` camuflagem, `2` aniversários, `3` árvore, `4` isolar teia, `5` slot livre (Shift+clique reconfigura).


Importante: na Vercel, o Root Directory deve ser a pasta que contém `index.html` e `vercel.json`. Framework Preset: Other.
