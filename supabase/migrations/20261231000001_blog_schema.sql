-- Skema blog POS Basic
-- Konten dikelola lewat Supabase Studio (tanpa admin panel di aplikasi).
-- RLS: publik hanya boleh membaca artikel yang sudah published = true.

create extension if not exists pgcrypto;

create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  excerpt text not null,
  content text not null,
  category text not null check (
    category in ('Panduan', 'Operasional', 'Arsitektur', 'Pembayaran', 'Studi Kasus')
  ),
  author text not null default 'Tim Produk',
  reading_minutes integer not null default 5 check (reading_minutes between 1 and 120),
  published boolean not null default false,
  featured boolean not null default false,
  cover_url text,
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.blog_posts is
  'Artikel blog POS Basic. Konten dikelola lewat Supabase Studio / service role.';
comment on column public.blog_posts.cover_url is
  'URL publik gambar cover di bucket Storage blog-covers (opsional).';

create index if not exists blog_posts_published_at_idx
  on public.blog_posts (published, published_at desc);

create index if not exists blog_posts_category_idx
  on public.blog_posts (category)
  where published = true;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists blog_posts_set_updated_at on public.blog_posts;
create trigger blog_posts_set_updated_at
  before update on public.blog_posts
  for each row
  execute function public.set_updated_at();

alter table public.blog_posts enable row level security;

drop policy if exists "Published posts are readable by everyone" on public.blog_posts;
create policy "Published posts are readable by everyone"
  on public.blog_posts
  for select
  to anon, authenticated
  using (published = true);

-- Sengaja tidak ada policy INSERT/UPDATE/DELETE untuk anon/authenticated.
-- Semua perubahan konten dilakukan lewat Supabase Studio atau kredensial server.

-- Bucket cover artikel (public read, upload hanya lewat Studio / service role).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'blog-covers',
  'blog-covers',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Blog covers are publicly readable" on storage.objects;
create policy "Blog covers are publicly readable"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'blog-covers');
