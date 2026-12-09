-- 11ª Vara no painel (dezembro de 2026): dados totalmente separados dos da 2ª Vara.
-- A 11ª tem só Metas CNJ, Produtividade da Vara, Processos Parados e Inspeção Integrada; sem Fila, E-mails, JD, PJE1 nem
-- atribuição a servidores. Quem vê: Gestor (as duas), e Diretor, Magistrado(a) e Visitante marcados no cadastro de acesso.
--
-- Como a separação funciona no banco:
--   * acesso.varas diz que vara(s) cada pessoa vê ('2V', '11V'). Servidor, Estagiário, Residente e Servidor eventual: só a 2ª.
--   * app.perfil_atual() passa a devolver o perfil SÓ de quem tem a 2ª Vara (ou é o Gestor). Como quase todas as políticas das
--     tabelas da 2ª usam essa função, quem só tem a 11ª deixa de ler filas, conclusões, urgências, e-mails, config etc.
--     app.pessoa_atual() segue a mesma regra.
--   * app.perfil_conta() é o perfil da conta, com qualquer vara: usado nas tabelas comuns (preferências, Ajuda, placar).
--   * As tabelas das 4 áreas ganham a coluna vara (padrão '2V': os dados que já existem são da 2ª) e a leitura passa a
--     conferir a vara com app.ve_vara(). A gravação continua só do Gestor.
--   * vara_lista: lista do PJe+R da 11ª (sem filas), por processo (itens) e por processo e tarefa (parados).
-- Compatível com a versão anterior da tela (os dados atuais continuam '2V' e as chamadas antigas continuam valendo).
-- A troca da chave de produtividade_equipe, que a tela antiga não aceita, está em sql/vara_11_chaves.sql.
-- Sem nomes de pessoas. Aplicado pela ferramenta de SQL (MCP), migração "vara_11".

-- 1. Quem vê cada vara
alter table public.acesso add column varas text[] not null default '{2V}';
alter table public.acesso add constraint acesso_varas_ck check (cardinality(varas) >= 1 and varas <@ array['2V', '11V']);
alter table public.acesso add constraint acesso_varas_perfil_ck
  check (perfil in ('gestor', 'diretor', 'magistrado', 'visitante') or varas = '{2V}');
-- Diretor só da 11ª não tem fila (nem pessoa_id).
alter table public.acesso drop constraint acesso_fila_ck;
alter table public.acesso add constraint acesso_fila_ck check (
  (perfil in ('servidor', 'estagiario', 'residente', 'eventual') or (perfil = 'diretor' and '2V' = any (varas)))
  = (pessoa_id is not null)
);

-- Perfil da conta, com qualquer vara (era o antigo perfil_atual).
create or replace function app.perfil_conta() returns public.perfil_acesso
  language sql stable security definer set search_path = ''
as $$
  select a.perfil from public.acesso a
  where a.email = lower((select auth.jwt() ->> 'email'))
$$;

-- Perfil na 2ª Vara: nulo para quem só tem a 11ª (fecha todas as tabelas da 2ª).
create or replace function app.perfil_atual() returns public.perfil_acesso
  language sql stable security definer set search_path = ''
as $$
  select a.perfil from public.acesso a
  where a.email = lower((select auth.jwt() ->> 'email'))
    and (a.perfil = 'gestor' or '2V' = any (a.varas))
$$;

create or replace function app.pessoa_atual() returns text
  language sql stable security definer set search_path = ''
as $$
  select coalesce(a.pessoa_id, case when a.perfil = 'gestor' then '__gestor' end)
  from public.acesso a
  where a.email = lower((select auth.jwt() ->> 'email'))
    and (a.perfil = 'gestor' or '2V' = any (a.varas))
$$;

-- Varas da pessoa (Gestor: as duas).
create or replace function app.varas_atuais() returns text[]
  language sql stable security definer set search_path = ''
as $$
  select case when a.perfil = 'gestor' then array['2V', '11V'] else a.varas end
  from public.acesso a
  where a.email = lower((select auth.jwt() ->> 'email'))
$$;

-- A pessoa tem um destes perfis e vê esta vara?
create or replace function app.ve_vara(v text, perfis public.perfil_acesso[]) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select a.perfil = any (perfis) and (a.perfil = 'gestor' or v = any (a.varas))
    from public.acesso a
    where a.email = lower((select auth.jwt() ->> 'email'))
  ), false)
$$;

revoke all on function app.perfil_conta(), app.varas_atuais(), app.ve_vara(text, public.perfil_acesso[]) from public, anon;
grant execute on function app.perfil_conta(), app.varas_atuais(), app.ve_vara(text, public.perfil_acesso[]) to authenticated;

-- 2. Tabelas comuns às duas varas: passam a usar o perfil da conta.
alter policy ajuda_guias_le on public.ajuda_guias using ((select app.perfil_conta()) is not null);
alter policy painel_versoes_le on public.painel_versoes using ((select app.perfil_conta()) is not null);
alter policy preferencias_le on public.preferencias
  using (email = lower((select auth.jwt() ->> 'email')) and (select app.perfil_conta()) is not null);
alter policy preferencias_ins on public.preferencias
  with check (email = lower((select auth.jwt() ->> 'email')) and (select app.perfil_conta()) is not null);
alter policy preferencias_upd on public.preferencias
  using (email = lower((select auth.jwt() ->> 'email')) and (select app.perfil_conta()) is not null)
  with check (email = lower((select auth.jwt() ->> 'email')) and (select app.perfil_conta()) is not null);
alter policy negados_ins on public.acessos_negados
  with check (email = lower((select auth.jwt() ->> 'email')) and (select app.perfil_conta()) is null);
alter policy painel_versoes_canal on realtime.messages
  using (realtime.topic() = 'painel-versoes' and (select app.perfil_conta()) is not null);

-- Última vara escolhida (para quem tem as duas).
alter table public.preferencias add column vara text check (vara in ('2V', '11V'));

-- 3. Coluna vara nas tabelas das 4 áreas
alter table public.metas_envios add column vara text not null default '2V' check (vara in ('2V', '11V'));
alter table public.metas_pendentes add column vara text not null default '2V' check (vara in ('2V', '11V'));
alter table public.metas_pendentes drop constraint metas_pendentes_id_check;
alter table public.metas_pendentes add constraint metas_pendentes_id_check check ((id = 1 and vara = '2V') or (id = 11 and vara = '11V'));
alter table public.inspecao_envios add column vara text not null default '2V' check (vara in ('2V', '11V'));
alter table public.produtividade_equipe add column vara text not null default '2V' check (vara in ('2V', '11V'));
alter table public.produtividade_envios add column vara text not null default '2V' check (vara in ('2V', '11V'));
alter table public.produtividade_eventos add column vara text not null default '2V' check (vara in ('2V', '11V'));
alter table public.produtividade_dia add column vara text not null default '2V' check (vara in ('2V', '11V'));
alter table public.produtividade_processos_dia add column vara text not null default '2V' check (vara in ('2V', '11V'));
-- A chave do evento continua única na tabela toda: os eventos da 11ª têm a chave começada por "11V|".
alter table public.produtividade_dia drop constraint produtividade_dia_pkey, add primary key (vara, dia, pessoa, atividade);
alter table public.produtividade_processos_dia drop constraint produtividade_processos_dia_pkey, add primary key (vara, dia, pessoa);
create index produtividade_eventos_vara_data_idx on public.produtividade_eventos (vara, ocorreu_em);
drop index if exists public.inspecao_envios_carga_idx;
create index inspecao_envios_carga_idx on public.inspecao_envios (vara, carga_bi desc, id desc);
create index metas_envios_vara_carga_idx on public.metas_envios (vara, carga_bi desc);

-- Leitura por vara (os perfis de cada área continuam os de antes).
alter policy metas_envios_le on public.metas_envios
  using ((select app.ve_vara(vara, array['gestor', 'servidor', 'magistrado', 'diretor', 'eventual', 'visitante']::public.perfil_acesso[])));
alter policy metas_pend_le on public.metas_pendentes
  using ((select app.ve_vara(vara, array['gestor', 'servidor', 'magistrado', 'diretor', 'eventual', 'visitante']::public.perfil_acesso[])));
alter policy inspecao_envios_le on public.inspecao_envios
  using ((select app.ve_vara(vara, enum_range(null::public.perfil_acesso))));
do $$
declare t text;
begin
  foreach t in array array['produtividade_equipe', 'produtividade_envios', 'produtividade_eventos', 'produtividade_dia', 'produtividade_processos_dia'] loop
    execute format($f$alter policy %I on public.%I using (
      (select app.ve_vara(vara, array['gestor', 'diretor', 'magistrado']::public.perfil_acesso[]))
      or ((select app.ve_produtividade()) and array[vara] <@ (select app.varas_atuais())))$f$, t || '_le', t);
  end loop;
end $$;

-- Recalcular a produtividade de uma vara (p_vara opcional: a tela antiga chama sem ela, e então vale a 2ª).
drop function public.produtividade_recalcular(date, date);
create function public.produtividade_recalcular(p_ini date, p_fim date, p_vara text default '2V')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select app.perfil_atual()) is distinct from 'gestor'::public.perfil_acesso then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  if p_vara not in ('2V', '11V') then
    raise exception 'Vara inválida.' using errcode = '22023';
  end if;
  delete from public.produtividade_dia where vara = p_vara and dia between p_ini and p_fim;
  insert into public.produtividade_dia (vara, dia, pessoa, atividade, atividades)
    select p_vara, ocorreu_em::date, pessoa, atividade, sum(total)::integer
    from public.produtividade_eventos
    where vara = p_vara and ocorreu_em >= p_ini::timestamp and ocorreu_em < (p_fim + 1)::timestamp
    group by 2, 3, 4;
  delete from public.produtividade_processos_dia where vara = p_vara and dia between p_ini and p_fim;
  insert into public.produtividade_processos_dia (vara, dia, pessoa, processos)
    select p_vara, ocorreu_em::date, pessoa, count(distinct processo)::integer
    from public.produtividade_eventos
    where vara = p_vara and ocorreu_em >= p_ini::timestamp and ocorreu_em < (p_fim + 1)::timestamp
    group by 2, 3;
end;
$$;
revoke all on function public.produtividade_recalcular(date, date, text) from public, anon;
grant execute on function public.produtividade_recalcular(date, date, text) to authenticated;

-- Gravar a Inspeção de uma vara; guarda os 20 envios mais novos de cada vara.
drop function public.gravar_inspecao(timestamptz, text, jsonb, jsonb, integer, integer, integer, text, jsonb);
create function public.gravar_inspecao(
  p_carga timestamptz, p_trimestre text, p_arquivos jsonb, p_itens jsonb,
  p_n_criticos integer, p_n_semmov integer, p_n_conclusao integer, p_email text, p_visao jsonb default null, p_vara text default '2V'
) returns bigint
language plpgsql
set search_path = ''
as $$
declare
  novo bigint;
begin
  if (select app.perfil_atual()) is distinct from 'gestor' then
    raise exception 'Só o Gestor pode gravar a Inspeção Integrada.' using errcode = '42501';
  end if;
  if p_vara is null or p_vara not in ('2V', '11V') then
    raise exception 'Vara inválida.' using errcode = '22023';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Lote vazio ou inválido.' using errcode = '22023';
  end if;
  if p_carga is null then
    raise exception 'Informe a data e hora da carga do BI.' using errcode = '22023';
  end if;
  if p_visao is not null and (jsonb_typeof(p_visao) <> 'object' or jsonb_typeof(p_visao -> 'meses') <> 'array' or jsonb_typeof(p_visao -> 'series') <> 'object') then
    raise exception 'Visão geral inválida.' using errcode = '22023';
  end if;
  insert into public.inspecao_envios (vara, carga_bi, enviado_por, trimestre, n_criticos, n_semmov, n_conclusao, arquivos, itens, visao)
    values (p_vara, p_carga, p_email, nullif(trim(p_trimestre), ''), coalesce(p_n_criticos, 0), coalesce(p_n_semmov, 0), coalesce(p_n_conclusao, 0),
            coalesce(p_arquivos, '[]'::jsonb), p_itens, p_visao)
    returning id into novo;
  delete from public.inspecao_envios
    where vara = p_vara
      and id not in (select id from public.inspecao_envios where vara = p_vara order by carga_bi desc, id desc limit 20);
  return novo;
end;
$$;
revoke all on function public.gravar_inspecao(timestamptz, text, jsonb, jsonb, integer, integer, integer, text, jsonb, text) from public, anon;
grant execute on function public.gravar_inspecao(timestamptz, text, jsonb, jsonb, integer, integer, integer, text, jsonb, text) to authenticated;

-- 4. Lista do PJe+R da 11ª (sem filas: os processos não são atribuídos a ninguém).
--    itens: um por processo ({ n, t, ch, m, sg, st: setor }); parados: um por processo e tarefa ({ n, c, t, ch, sg, m, st }).
--    O setor (st) é um dos 4 da 11ª, gravado na importação conforme o cadastro "Tarefas do PJe: 11ª Vara" (config tarefas_11v).
create table public.vara_lista (
  vara          text primary key check (vara in ('11V')),
  itens         jsonb not null default '[]'::jsonb check (jsonb_typeof(itens) = 'array'),
  parados       jsonb not null default '[]'::jsonb check (jsonb_typeof(parados) = 'array'),
  importado_em  timestamptz not null default now(),
  atualizado_por text
);
alter table public.vara_lista enable row level security;
create policy vara_lista_le on public.vara_lista for select to authenticated
  using ((select app.ve_vara(vara, array['gestor', 'diretor', 'magistrado', 'visitante']::public.perfil_acesso[])));
create policy vara_lista_ins on public.vara_lista for insert to authenticated
  with check ((select app.perfil_atual()) = 'gestor');
create policy vara_lista_upd on public.vara_lista for update to authenticated
  using ((select app.perfil_atual()) = 'gestor') with check ((select app.perfil_atual()) = 'gestor');
revoke all on public.vara_lista from anon, authenticated;
grant select, insert, update on public.vara_lista to authenticated;

create trigger vara_lista_versao after insert or update or delete on public.vara_lista
  for each statement execute function app.subir_versao('vara_lista');
insert into public.painel_versoes (chave) values ('vara_lista') on conflict do nothing;

-- Para desfazer (resumo): drop table public.vara_lista; voltar as funções de sql/produtividade.sql e sql/inspecao_visao.sql;
-- tirar a coluna vara das tabelas (e as chaves primárias antigas dos agregados); voltar perfil_atual/pessoa_atual sem a
-- condição da vara e as políticas comuns para app.perfil_atual(); drop function app.perfil_conta, app.varas_atuais, app.ve_vara;
-- alter table public.acesso drop column varas (e o acesso_fila_ck antigo).
