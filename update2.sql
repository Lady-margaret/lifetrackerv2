-- Run once, AFTER update.sql: Supabase > SQL Editor > New query > paste > Run
create table thoughts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users,
  day date not null,
  kind text not null default 'Thought',
  body text not null,
  tags text not null default '',
  created_at timestamptz not null default now()
);
create table moods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users,
  day date not null,
  score int not null check (score between 1 and 5),
  feelings text not null default '',
  factors text not null default '',
  note text not null default '',
  created_at timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['thoughts','moods'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
