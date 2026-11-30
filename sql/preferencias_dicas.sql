-- Dica do dia (dicas-ui.js): a última dica que a pessoa viu (id da dica em config, chave 'dicas') e se ela pediu para não
-- mostrar as dicas ao entrar. As dicas em si ficam em config (chave 'dicas', valor { lista: [{ id, texto }] }), com a RLS de
-- config (todos leem, só o Gestor grava).
-- A tabela já tem RLS e grants (sql/preferencias.sql): cada pessoa lê e grava só a própria linha. Nada novo para anon.
alter table public.preferencias add column if not exists dica_ultima text;
alter table public.preferencias add column if not exists dicas_ocultar boolean not null default false;
