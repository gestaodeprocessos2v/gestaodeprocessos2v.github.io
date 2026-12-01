-- Setor compartilhado e setores do servidor eventual (01/12/2026). Sem nomes de pessoas.
--
-- Setor compartilhado: dois ou mais servidores recebem a mesma lista de um setor, sem divisão por dígito. A lista fica
-- numa fila do setor, com dono interno fixo "__setor_<setor>" (como o "__gestor"), em filas, marcas, anotacoes e
-- urgencias (urgência enviada a "todos do setor"). Os membros ficam em config 'geral' -> setores.<setor>.pessoas
-- (modo 'compartilhado'). Servidor eventual: setores em config 'geral' -> pessoas[].setores; sem o campo (cadastro
-- anterior), Comunicação e Pagamentos, como antes.

-- 1. Quem pode agir (concluir, desfazer) no que pertence a "dono":
--    a) dono = fila de um setor compartilhado: os servidores membros dele e o eventual que tem esse setor;
--    b) dono = fila pessoal de um servidor: o eventual, nos processos dos setores dele (setor_item = item->>'s').
--    O dono continua agindo pelas políticas de sempre (pessoa = pessoa_atual).
create or replace function app.pode_agir_em(dono text, setor_item text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  g jsonb;
  eu text := app.pessoa_atual();
  perfil public.perfil_acesso := app.perfil_atual();
  setor text;
  ev jsonb;
begin
  if eu is null or perfil is null or dono is null then return false; end if;
  select c.valor into g from public.config c where c.chave = 'geral';
  if g is null then return false; end if;
  if dono like '\_\_setor\_%' then
    setor := substr(dono, 9);
    if perfil = 'servidor' then
      return coalesce(g -> 'setores' -> setor ->> 'modo', '') = 'compartilhado'
        and coalesce(g -> 'setores' -> setor -> 'pessoas', '[]'::jsonb) ? eu;
    end if;
  else
    setor := setor_item;
  end if;
  if perfil = 'eventual' and setor is not null then
    select p into ev from jsonb_array_elements(coalesce(g -> 'pessoas', '[]'::jsonb)) p
      where p ->> 'id' = eu and p ->> 'tipo' = 'eventual' limit 1;
    return ev is not null and coalesce(ev -> 'setores', '["comunicacao", "pagamentos"]'::jsonb) ? setor;
  end if;
  return false;
end $$;

revoke all on function app.pode_agir_em(text, text) from public, anon;
grant execute on function app.pode_agir_em(text, text) to authenticated;

-- 2. Marcas (conclusão de processo da lista): substitui as políticas do eventual, que tinham os setores fixos.
--    O gatilho marcas_carimbar_autor não muda: na fila do setor, concluida_por sempre fica preenchido.
drop policy if exists marcas_eventual_ins on public.marcas;
drop policy if exists marcas_eventual_upd on public.marcas;
create policy marcas_setor_ins on public.marcas for insert to authenticated
  with check (app.pode_agir_em(pessoa, item ->> 's'));
create policy marcas_setor_upd on public.marcas for update to authenticated
  using (app.pode_agir_em(pessoa, item ->> 's'))
  with check (app.pode_agir_em(pessoa, item ->> 's'));

-- 3. Urgências: o eventual também envia; e quem pode agir na fila do setor conclui (e desfaz) a urgência enviada a todos do setor.
drop policy if exists urg_ins_envio on public.urgencias;
create policy urg_ins_envio on public.urgencias for insert to authenticated
  with check ((select app.perfil_atual()) = any (array['servidor', 'diretor', 'eventual']::public.perfil_acesso[])
    and origem = 'envio' and remetente = (select app.pessoa_atual()) and responsavel <> remetente);
create policy urg_conclui_setor on public.urgencias for update to authenticated
  using (responsavel like '\_\_setor\_%' and app.pode_agir_em(responsavel, item ->> 's'))
  with check (responsavel like '\_\_setor\_%' and app.pode_agir_em(responsavel, item ->> 's'));

-- 4. Quem concluiu a urgência: carimbado pelo banco (antes vinha da tela). Com vários podendo concluir a mesma urgência,
--    o nome não pode ser escolhido pelo navegador.
create or replace function app.urgencias_carimbar_autor() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.concluida_em is not null and old.concluida_em is null then
    new.concluida_por := coalesce(app.pessoa_atual(), new.concluida_por);
  end if;
  return new;
end $$;

drop trigger if exists urgencias_carimbar_autor on public.urgencias;
create trigger urgencias_carimbar_autor before update on public.urgencias
  for each row execute function app.urgencias_carimbar_autor();

-- Sem tabela nova: os grants não mudam.

-- ============ Para desfazer ============
-- drop trigger urgencias_carimbar_autor on public.urgencias; drop function app.urgencias_carimbar_autor();
-- drop policy urg_conclui_setor on public.urgencias;
-- drop policy urg_ins_envio on public.urgencias;
-- create policy urg_ins_envio on public.urgencias for insert to authenticated
--   with check ((select app.perfil_atual()) = any (array['servidor', 'diretor']::public.perfil_acesso[])
--     and origem = 'envio' and remetente = (select app.pessoa_atual()) and responsavel <> remetente);
-- drop policy marcas_setor_ins on public.marcas; drop policy marcas_setor_upd on public.marcas;
-- (recriar marcas_eventual_ins/upd como em sql/servidor_eventual.sql)
-- drop function app.pode_agir_em(text, text);
