-- Setor "Um responsável (compartilhado)" (01/12/2026, decisão do Alberto). Sem nomes de pessoas.
-- Substitui o desenho de setor_compartilhado.sql / setor_compartilhado_eventual.sql (fila interna __setor_*, que nunca
-- chegou a ser usada): o setor tem um responsável, a lista fica na fila dele, e quem compartilha (servidores e servidores
-- eventuais) vê e trabalha os mesmos processos; as urgências de qualquer pessoa do grupo aparecem para todos.
-- Configuração: config 'geral' -> setores.<setor> = { modo: 'compartilhado', responsavel, pessoas: [quem compartilha] }.

-- 1. A pessoa atual e "a" estão no mesmo grupo de setor compartilhado (cada uma é o responsável ou alguém que compartilha).
create or replace function app.colegas(a text) returns boolean
language sql stable security definer set search_path = '' as $$
  select a is not null and app.pessoa_atual() is not null and exists (
    select 1
    from public.config c, jsonb_each(coalesce(c.valor -> 'setores', '{}'::jsonb)) e(k, v)
    where c.chave = 'geral'
      and v ->> 'modo' = 'compartilhado'
      and coalesce(v ->> 'responsavel', '') <> ''
      and (v ->> 'responsavel' = app.pessoa_atual() or coalesce(v -> 'pessoas', '[]'::jsonb) ? app.pessoa_atual())
      and (v ->> 'responsavel' = a or coalesce(v -> 'pessoas', '[]'::jsonb) ? a)
  );
$$;

revoke all on function app.colegas(text) from public, anon;
grant execute on function app.colegas(text) to authenticated;

-- 2. Quem pode agir (concluir, desfazer) no que pertence a "dono", além do próprio dono:
--    a) um colega de grupo de setor compartilhado;
--    b) o servidor eventual, nos processos dos setores marcados para ele (setor_item = item->>'s'), como antes.
create or replace function app.pode_agir_em(dono text, setor_item text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  g jsonb;
  eu text := app.pessoa_atual();
  perfil public.perfil_acesso := app.perfil_atual();
  ev jsonb;
begin
  if eu is null or perfil is null or dono is null then return false; end if;
  if app.colegas(dono) then return true; end if;
  if perfil = 'eventual' and setor_item is not null then
    select c.valor into g from public.config c where c.chave = 'geral';
    if g is null then return false; end if;
    select p into ev from jsonb_array_elements(coalesce(g -> 'pessoas', '[]'::jsonb)) p
      where p ->> 'id' = eu and p ->> 'tipo' = 'eventual' limit 1;
    return ev is not null and coalesce(ev -> 'setores', '["comunicacao", "pagamentos"]'::jsonb) ? setor_item;
  end if;
  return false;
end $$;

-- 3. Urgências: um colega de grupo conclui (e desfaz) a urgência de outro. Sai a política da fila interna do setor.
drop policy if exists urg_conclui_setor on public.urgencias;
drop policy if exists urg_conclui_grupo on public.urgencias;
create policy urg_conclui_grupo on public.urgencias for update to authenticated
  using (app.colegas(responsavel))
  with check (app.colegas(responsavel));

-- Continuam como estão: marcas_setor_ins/upd (usam app.pode_agir_em), urg_ins_envio com o eventual e o gatilho
-- urgencias_carimbar_autor (quem concluiu é gravado pelo banco). Sem tabela nova: os grants não mudam.

-- ============ Para desfazer ============
-- drop policy urg_conclui_grupo on public.urgencias;
-- reaplicar setor_compartilhado.sql (urg_conclui_setor) e setor_compartilhado_eventual.sql (app.pode_agir_em);
-- drop function app.colegas(text);
