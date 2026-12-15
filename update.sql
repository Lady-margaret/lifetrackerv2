-- Run once in Supabase: SQL Editor > New query > paste > Run
create table tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users,
  title text not null,
  area text not null default 'Personal',
  due date not null,
  done_on date
);
create table journal (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users,
  day date not null,
  body text not null,
  created_at timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['tasks','journal'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy own_rows on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
