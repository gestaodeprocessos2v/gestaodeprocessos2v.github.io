-- Minutas: leitura para todos os perfis da 2ª Vara (15/12/2026, pedido do Alberto). O botão "Minuta" aparece na
-- visão Geral da Fila de Trabalho para todo perfil que lê minutas; agora Diretor, Magistrado(a) e Servidor eventual
-- também leem. Quem só tem a 11ª Vara continua sem leitura (app.perfil_atual() é nulo para essa pessoa).
-- Escrita continua só do Gestor (minutas_ins/upd/del); gatilhos e cron de 90 dias não mudam. Sem GRANT novo
-- (o authenticated já tem select). No código: PERFIS_MINUTAS (minutas-ui.js).
-- Já aplicado no banco (migração minutas_leitura_geral); este arquivo é o registro. Sem nomes de pessoas.

alter policy minutas_le on public.minutas_residente
  using ((select app.perfil_atual()) = any (array['gestor','servidor','estagiario','residente','visitante','diretor','magistrado','eventual']::perfil_acesso[]));

-- ============ Para desfazer ============
-- alter policy minutas_le on public.minutas_residente
--   using ((select app.perfil_atual()) = any (array['gestor','servidor','estagiario','residente','visitante']::perfil_acesso[]));
