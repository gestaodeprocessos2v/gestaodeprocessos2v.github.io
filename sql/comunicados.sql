-- Comunicado instantâneo do Gestor a pessoas escolhidas (comunicados-ui.js).
-- O Gestor grava um comunicado com a lista de pessoas (pessoa_id); a tela de cada destinatário recebe o INSERT pelo
-- Supabase Realtime (postgres_changes, que respeita a RLS) e mostra o aviso na hora. Quem não estiver com o painel aberto
-- vê os pendentes ao entrar. "Entendi" grava uma leitura em comunicados_leituras.
-- Leitura: o Gestor lê tudo; cada pessoa, só os comunicados em que está na lista. Gravação: só o Gestor cria comunicado;
-- cada pessoa grava só a própria leitura, e só de comunicado que lhe foi enviado. Sem update nem delete pelo painel.
-- Nada para anon. Já aplicado no banco (migração "comunicados"); este arquivo é o registro. Sem nomes de pessoas.

create table public.comunicados (
  id          bigint generated always as identity primary key,
  criado_em   timestamptz not null default now(),
  criado_por  text not null,
  para        text[] not null check (cardinality(para) between 1 and 200),
  texto       text not null check (length(btrim(texto)) between 1 and 600)
);

create table public.comunicados_leituras (
  comunicado_id  bigint not null references public.comunicados (id) on delete cascade,
  pessoa         text not null,
  lido_em        timestamptz not null default now(),
  primary key (comunicado_id, pessoa)
);

alter table public.comunicados enable row level security;
alter table public.comunicados_leituras enable row level security;

create policy comunicados_le on public.comunicados for select to authenticated using (
  (select app.perfil_atual()) = 'gestor'
  or (select app.pessoa_atual()) = any (para)
);
create policy comunicados_ins on public.comunicados for insert to authenticated with check (
  (select app.perfil_atual()) = 'gestor'
  and criado_por = lower((select auth.jwt() ->> 'email'))
);

create policy comunicados_leituras_le on public.comunicados_leituras for select to authenticated using (
  (select app.perfil_atual()) = 'gestor'
  or pessoa = (select app.pessoa_atual())
);
create policy comunicados_leituras_ins on public.comunicados_leituras for insert to authenticated with check (
  pessoa = (select app.pessoa_atual())
  and exists (
    select 1 from public.comunicados c
    where c.id = comunicado_id and (select app.pessoa_atual()) = any (c.para)
  )
);

revoke all on public.comunicados, public.comunicados_leituras from anon, authenticated;
grant select, insert on public.comunicados to authenticated;
grant select, insert on public.comunicados_leituras to authenticated;

-- Realtime: só o comunicado vai para a publicação (a leitura não precisa de tempo real).
alter publication supabase_realtime add table public.comunicados;

-- Para desfazer: alter publication supabase_realtime drop table public.comunicados; drop table public.comunicados_leituras; drop table public.comunicados;
