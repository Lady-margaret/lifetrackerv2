-- Run once: Supabase > SQL Editor > New query > paste > Run
alter table entries add column task_id uuid references tasks on delete set null;
