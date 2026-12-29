-- Animações da Dica do dia (dicas-ui.js): vídeos curtos, sem som, guardados no Storage do Supabase.
-- O repositório é público; por isso os vídeos (que mostram passos dos sistemas do tribunal) ficam aqui, em área privada.
-- Cada dica em config (chave 'dicas') passa a poder ter "video": nome do arquivo nesta área.
-- Permissões iguais às das dicas em config: lê quem tem a 2ª Vara no acesso; só o Gestor inclui e apaga. Nada para anon.
-- Não há política de UPDATE: trocar a animação grava um arquivo com nome novo e apaga o antigo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dicas', 'dicas', false, 3145728, array['video/mp4'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy dicas_animacoes_le on storage.objects for select to authenticated
  using (bucket_id = 'dicas' and (select app.perfil_atual()) is not null);
create policy dicas_animacoes_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'dicas' and (select app.perfil_atual()) = 'gestor');
create policy dicas_animacoes_del on storage.objects for delete to authenticated
  using (bucket_id = 'dicas' and (select app.perfil_atual()) = 'gestor');
