-- Product catalogue photos: public read-only assets, uploaded only by the authenticated Edge API.
alter table public.products
  add column if not exists image_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  2097152,
  array['image/jpeg','image/png','image/webp']::text[]
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- No client upload policies are added. Only the server-side Edge Function
-- uses the Supabase secret key to upload/delete objects after checking the
-- organisation session and manageInventory permission.
