-- Lala Boutique · Supabase setup
-- Paste all of this into Supabase → SQL Editor → New query → Run. Running it again is safe.

-- Products the owner adds from the admin page
create table if not exists public.products (
  id             text primary key,
  category       text not null check (category in ('croptops', 'anarkali', 'sarees', 'shortkurtis', 'kurtisets', 'pants')),
  name           text not null,
  name_ta        text not null default '',
  price          integer not null default 0 check (price >= 0),
  mrp            integer not null default 0 check (mrp >= 0),
  fabric         text not null default '',
  color          text not null default '',
  swatch         text not null default '#8e1b3a',
  accent         text not null default '#d9aa55',
  sizes          text[] not null default '{}',
  stock          integer not null default 0 check (stock >= 0),
  is_new         boolean not null default false,
  description    text not null default '',
  description_ta text not null default '',
  images         text[] not null default '{}',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists products_category_idx on public.products (category);

-- Orders placed from the billing counter
create table if not exists public.orders (
  id         text primary key,
  items      jsonb not null,
  customer   jsonb not null,
  total      integer not null,
  lang       text not null default 'en',
  status     text not null default 'new' check (status in ('new', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  created_at timestamptz not null default now()
);
create index if not exists orders_created_idx on public.orders (created_at desc);

-- Shop settings ('settings') and the admin password hash ('admin')
create table if not exists public.shop_config (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- Lock the tables: only the website's server (service-role key) may read or write them.
-- No policies are created on purpose, so the public "anon" key can do nothing.
alter table public.products    enable row level security;
alter table public.orders      enable row level security;
alter table public.shop_config enable row level security;

-- Photo bucket: anyone can view the photos (they are shown in the shop),
-- only the server can upload or delete them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos', 'product-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
