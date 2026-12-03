-- Register remote CPU renders in the project library and permit owners to upload only into their own private render folder.
alter table public.project_assets
  add column if not exists storage_bucket text not null default 'video-assets';

insert into storage.buckets (id, name, public, file_size_limit)
values ('video-renders', 'video-renders', false, 5368709120)
on conflict (id) do update set public = false;

drop policy if exists "Users can upload their own rendered videos" on storage.objects;
create policy "Users can upload their own rendered videos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'video-renders'
    and split_part(name, '/', 1) = auth.uid()::text
  );

-- Keep the project asset record and the storage object under the same owner/project boundary.
