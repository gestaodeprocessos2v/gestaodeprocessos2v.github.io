-- Tipo da minuta (sentença, decisão, despacho, certidão ou ato ordinatório), para o botão da fila dizer o tipo
-- sem baixar o texto (17/12/2026). Coluna gerada: vale para as minutas já gravadas e para as novas, sem mudar o envio.
-- A regra é a de AVISOS_MINUTA / tipoDaMinuta em regras.js: o primeiro aviso "INÍCIO DA …" do texto decide.
-- Mudou lá, mudar aqui (e o contrário). Já aplicado no banco (migração "minutas_tipo"); este arquivo é o registro.

create or replace function app.tipo_minuta(texto text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case
    when g ~* '^S' then 'sentenca'
    when g ~* '^DES' then 'despacho'
    when g ~* '^DEC' then 'decisao'
    when g ~* '^C' then 'certidao'
    when g ~* '^A' then 'ato'
  end
  from (select substring(texto from '(?i)IN[ÍíIi]CIO (?:DA|DO) (SENTEN[ÇçCc]A|DESPACHO|DECIS[ÃãAa]O|CERTID[ÃãAa]O|ATO ORDINAT[ÓóOo]RIO)') as g) s
$$;

alter table public.minutas_residente
  add column tipo text generated always as (app.tipo_minuta(texto)) stored;

-- Para desfazer:
-- alter table public.minutas_residente drop column tipo;
-- drop function app.tipo_minuta(text);
