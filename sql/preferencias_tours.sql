-- Tour "Como usar" por área (tour-ui.js): preferencias.tours_vistos guarda { área: quando a pessoa viu }.
-- Área sem registro: o passeio dela abre sozinho na próxima visita (todos os perfis, menos o Gestor).
-- Quem já viu o passeio antigo (tour_visto, que atravessava todas as áreas) não o recebe de novo.
-- A tabela já tem RLS e grants (sql/preferencias.sql): cada pessoa lê e grava só a própria linha. Nada novo para anon.
alter table public.preferencias add column if not exists tours_vistos jsonb not null default '{}'::jsonb;
update public.preferencias
   set tours_vistos = jsonb_build_object('fila', tour_visto, 'metas', tour_visto, 'produtividade', tour_visto,
       'parados', tour_visto, 'inspecao', tour_visto, 'emails', tour_visto, 'ajuda', tour_visto)
 where tour_visto is not null and tours_vistos = '{}'::jsonb;
