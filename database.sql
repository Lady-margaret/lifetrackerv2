-- Run once in Supabase: SQL Editor > New query > paste > Run
create table entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users,
  area text not null,
  label text not null,
  block_key text,
  started_at timestamptz not null default now(),
  ended_at timestamptz check (ended_at is null or ended_at >= started_at)
);
-- only one timer can run at a time
create unique index one_running_timer on entries (user_id) where ended_at is null;

create table days (
  user_id uuid not null default auth.uid() references auth.users,
  day date not null,
  sleep_hours numeric check (sleep_hours between 0 and 24),
  exercised boolean not null default false,
  primary key (user_id, day)
);

create table money (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users,
  day date not null,
  kind text not null check (kind in ('income','expense','savings','investment')),
  category text not null,
  amount numeric not null check (amount > 0)
);

create table reviews (
  user_id uuid not null default auth.uid() references auth.users,
  week date not null,
  applications int not null default 0,
  replies text,
  next_change text,
  primary key (user_id, week)
);

-- lock every table: a signed-in person sees only their own rows
do $$
declare t text;
begin
  foreach t in array array['entries','days','money','reviews'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
