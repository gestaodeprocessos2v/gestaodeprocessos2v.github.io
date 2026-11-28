-- Tour "Como usar" da Fila de Trabalho (tour-ui.js): quando a pessoa viu o tour pela primeira vez (ou o pulou).
-- Vazio: o tour abre sozinho na próxima entrada (todos os perfis, menos o Gestor). Depois, só pelo botão "Como usar".
-- A tabela já tem RLS e grants (sql/preferencias.sql): cada pessoa lê e grava só a própria linha. Nada novo para anon.
alter table public.preferencias add column if not exists tour_visto timestamptz;
