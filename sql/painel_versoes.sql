-- Atualização "ao vivo" do painel (atualizacao.js), para reduzir o Egress do Supabase (dezembro de 2026).
-- Antes, cada aba aberta relia quase todas as tabelas a cada 60 s (cerca de 2,3 MB por vez). Agora:
--   1. painel_versoes: um "placar" com uma linha por grupo de dados (chave) e um número de versão;
--   2. um gatilho por comando (FOR EACH STATEMENT) em cada tabela sobe a versão da chave e manda um aviso curto
--      ({ chave, versao }, sem dados de processo) pelo canal privado "painel-versoes" do Supabase Realtime;
--   3. a tela recebe o aviso e relê só aquela parte; e confere o placar (menos de 2 KB) a cada 5 min, ao voltar à aba e
--      ao reconectar, para não perder aviso. Sem tempo real, confere o placar a cada 1 min.
-- Conclusões (marcas): coluna alterado_em, carimbada a cada gravação, para a tela ler só as linhas novas ou alteradas.
-- A falha do aviso nunca impede a gravação (realtime.send já engole o erro; o bloco abaixo protege também o placar).
-- Leitura do placar e do canal: quem tem perfil no painel. Nada para anon. Ninguém grava o placar pela API (só os gatilhos,
-- com security definer). Sem nomes de pessoas.

-- 1. Placar
create table public.painel_versoes (
  chave        text primary key,
  versao       bigint not null default 1,
  alterado_em  timestamptz not null default now()
);
alter table public.painel_versoes enable row level security;
create policy painel_versoes_le on public.painel_versoes for select to authenticated using (
  (select app.perfil_atual()) is not null
);
revoke all on public.painel_versoes from anon, authenticated;
grant select on public.painel_versoes to authenticated;

-- 2. Sobe a versão da chave (TG_ARGV[0]) e avisa pelo canal privado.
create or replace function app.subir_versao() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  k text := tg_argv[0];
  v bigint;
begin
  begin
    insert into public.painel_versoes as p (chave, versao, alterado_em) values (k, 1, now())
      on conflict (chave) do update set versao = p.versao + 1, alterado_em = now()
      returning p.versao into v;
    perform realtime.send(jsonb_build_object('chave', k, 'versao', v), 'versao', 'painel-versoes', true);
  exception when others then
    raise warning 'painel_versoes (%): %', k, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function app.subir_versao() from public, anon, authenticated;

-- 3. Gatilhos por comando (um aviso por comando, não por linha).
do $$
declare
  par text[];
  pares text[][] := array[
    ['config', 'config'], ['filas', 'filas'], ['fora_vara', 'fora_vara'],
    ['urgencias', 'urgencias'], ['devolucoes', 'devolucoes'], ['marcas', 'marcas'],
    ['anotacoes', 'anotacoes'], ['anotacoes_dispensa', 'anotacoes'],
    ['acesso', 'acesso'], ['acessos_negados', 'acesso'],
    ['metas_envios', 'metas'], ['metas_pendentes', 'metas'],
    ['jd_requisicoes', 'jd'], ['pje1_requisicoes', 'pje1'], ['inspecao_envios', 'inspecao'],
    ['produtividade_envios', 'produtividade'], ['produtividade_equipe', 'produtividade'],
    ['emails_resumo', 'emails'], ['emails_conclusao', 'emails_acoes'], ['emails_notas', 'emails_acoes'],
    ['minutas_residente', 'minutas'], ['analises_ia', 'analises'], ['analises_juiza', 'recomendacoes'],
    ['comunicados', 'comunicados'], ['comunicados_leituras', 'comunicados'],
    ['classe_processual', 'classes']
  ];
begin
  foreach par slice 1 in array pares loop
    execute format('create trigger %I after insert or update or delete on public.%I for each statement execute function app.subir_versao(%L)',
      par[1] || '_versao', par[1], par[2]);
    insert into public.painel_versoes (chave) values (par[2]) on conflict do nothing;
  end loop;
end;
$$;

-- 4. Conclusões: carimbo de alteração para a leitura incremental. O preenchimento das linhas existentes roda com os gatilhos
--    da tabela desligados: o marcas_carimbar_autor apagaria o concluida_por (no psql não há pessoa logada), o
--    marcas_minutas_conclusao regravaria a conclusão das minutas e o marcas_versao avisaria à toa.
alter table public.marcas add column alterado_em timestamptz not null default now();
alter table public.marcas disable trigger user;
update public.marcas set alterado_em = coalesce(em, now());
alter table public.marcas enable trigger user;
create index marcas_alterado_em on public.marcas (alterado_em);
create or replace function app.marcas_carimbar_alteracao() returns trigger
  language plpgsql set search_path = ''
as $$
begin
  new.alterado_em := now();
  return new;
end;
$$;
create trigger marcas_carimbar_alteracao before insert or update on public.marcas
  for each row execute function app.marcas_carimbar_alteracao();

-- 5. Canal privado "painel-versoes": só quem tem perfil escuta.
create policy painel_versoes_canal on realtime.messages for select to authenticated using (
  realtime.topic() = 'painel-versoes' and (select app.perfil_atual()) is not null
);

-- Para desfazer:
--   drop policy painel_versoes_canal on realtime.messages;
--   drop trigger marcas_carimbar_alteracao on public.marcas; drop function app.marcas_carimbar_alteracao();
--   drop index public.marcas_alterado_em; alter table public.marcas drop column alterado_em;
--   (um por tabela) drop trigger <tabela>_versao on public.<tabela>;
--   drop function app.subir_versao(); drop table public.painel_versoes;
