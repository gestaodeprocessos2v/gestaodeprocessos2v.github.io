-- Setor compartilhado: o servidor eventual também pode ser membro (01/12/2026, pedido do Alberto). Sem nomes de pessoas.
-- Substitui app.pode_agir_em de sql/setor_compartilhado.sql: na fila do setor (__setor_<setor>), age quem está marcado
-- como membro, seja servidor ou servidor eventual; o eventual que não é membro continua agindo pelos setores dele.
-- As políticas e o gatilho de setor_compartilhado.sql não mudam.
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
    -- Membro do setor: servidor ou servidor eventual marcado.
    if perfil in ('servidor', 'eventual')
       and coalesce(g -> 'setores' -> setor ->> 'modo', '') = 'compartilhado'
       and coalesce(g -> 'setores' -> setor -> 'pessoas', '[]'::jsonb) ? eu then
      return true;
    end if;
    if perfil = 'servidor' then return false; end if;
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

-- Para desfazer: reaplicar a função de sql/setor_compartilhado.sql (o eventual volta a agir só pelos setores dele).
