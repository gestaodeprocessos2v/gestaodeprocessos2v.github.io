-- Equipe da Produtividade: mesma pessoa com dois nomes no BI (14/12/2026).
-- A linha do segundo nome guarda em "mesmo_que" o nome_bi principal (mesma vara). Os eventos continuam gravados
-- com o nome que veio do BI; a tela (Produtividade.agregar) soma os dois na linha do principal.
-- Sem tabela nova: os grants e a RLS de produtividade_equipe continuam valendo.
alter table public.produtividade_equipe add column if not exists mesmo_que text;

-- Para desfazer: alter table public.produtividade_equipe drop column mesmo_que;
