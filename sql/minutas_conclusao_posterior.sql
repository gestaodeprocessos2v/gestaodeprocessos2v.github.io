-- Minutas: a conclusão só conta se for posterior à gravação da minuta (17/12/2026).
-- Antes, a minuta nascia marcada com qualquer conclusão antiga do mesmo processo e o prazo de 90 dias
-- (limpar_minutas_residente) corria sem ela ter sido usada. Substitui as regras de minutas_residente.sql.

create or replace function app.minutas_carimbar_conclusao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.minutas_residente
     set concluida_em = case when new.desfeito is true then null else new.em end
   where numero = split_part(new.chave, '|', 1)
     and (new.desfeito is true or new.em >= enviado_em);
  return new;
end $$;

-- Gravar ou regravar a minuta começa sem conclusão.
create or replace function app.minutas_conclusao_inicial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.concluida_em := null;
  return new;
end $$;

drop trigger if exists minutas_conclusao_inicial on public.minutas_residente;
create trigger minutas_conclusao_inicial before insert or update of texto, enviado_em on public.minutas_residente
  for each row execute function app.minutas_conclusao_inicial();

-- Marcas herdadas de conclusões anteriores à gravação.
update public.minutas_residente set concluida_em = null where concluida_em < enviado_em;
