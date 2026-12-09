-- 11ª Vara, segunda parte (aplicada junto com a publicação da tela nova, porque a tela antiga grava a equipe da
-- Produtividade por nome_bi e deixaria de funcionar): a equipe da Produtividade passa a ser por vara, para a mesma
-- pessoa poder constar nas duas (por exemplo, quem mudou de vara). Migração "vara_11_chaves".
alter table public.produtividade_equipe drop constraint produtividade_equipe_pkey;
alter table public.produtividade_equipe add primary key (vara, nome_bi);

-- Para desfazer: alter table public.produtividade_equipe drop constraint produtividade_equipe_pkey, add primary key (nome_bi);
