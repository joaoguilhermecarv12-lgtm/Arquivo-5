create extension if not exists pgcrypto;

create table if not exists public.sectors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  x double precision not null default 0,
  y double precision not null default 0,
  r double precision not null default 200 check (r between 40 and 2000),
  created_at timestamptz not null default now()
);

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code text not null,
  name text not null check (char_length(name) between 1 and 80),
  dob date,
  sector_id uuid references public.sectors (id) on delete set null,
  photo_path text,
  notes text not null default '',
  x double precision not null default 0,
  y double precision not null default 0,
  boxes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, code)
);

create table if not exists public.connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  a uuid not null references public.contacts (id) on delete cascade,
  b uuid not null references public.contacts (id) on delete cascade,
  label text not null default '',
  created_at timestamptz not null default now(),
  check (a <> b)
);

create table if not exists public.occasions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  occurred_on date not null,
  created_at timestamptz not null default now()
);

create index if not exists sectors_user_idx on public.sectors (user_id);
create index if not exists contacts_user_idx on public.contacts (user_id);
create index if not exists contacts_sector_idx on public.contacts (sector_id);
create index if not exists connections_user_idx on public.connections (user_id);
create index if not exists connections_a_idx on public.connections (a);
create index if not exists connections_b_idx on public.connections (b);
create index if not exists occasions_user_idx on public.occasions (user_id);
create index if not exists occasions_contact_idx on public.occasions (contact_id);

alter table public.sectors enable row level security;
alter table public.contacts enable row level security;
alter table public.connections enable row level security;
alter table public.occasions enable row level security;

alter table public.sectors force row level security;
alter table public.contacts force row level security;
alter table public.connections force row level security;
alter table public.occasions force row level security;

drop policy if exists "sectors_owner_all" on public.sectors;
create policy "sectors_owner_all" on public.sectors
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "contacts_owner_all" on public.contacts;
create policy "contacts_owner_all" on public.contacts
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "connections_owner_all" on public.connections;
create policy "connections_owner_all" on public.connections
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "occasions_owner_all" on public.occasions;
create policy "occasions_owner_all" on public.occasions
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.sectors, public.contacts, public.connections, public.occasions from anon;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portraits', 'portraits', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "portraits_owner_select" on storage.objects;
create policy "portraits_owner_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'portraits' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "portraits_owner_insert" on storage.objects;
create policy "portraits_owner_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'portraits' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "portraits_owner_update" on storage.objects;
create policy "portraits_owner_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'portraits' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'portraits' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "portraits_owner_delete" on storage.objects;
create policy "portraits_owner_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'portraits' and (storage.foldername(name))[1] = auth.uid()::text);

-- Operador único: desative novos cadastros em Authentication > Providers > Email > "Allow new users to sign up".
