-- pave-db. It runs before every start of the API, as the administrator of the database (`tables/main.ts`).
-- So every line may run again, and it only adds: `if not exists`, `or replace`. A column that comes later is a line of its own, `alter table … add column if not exists`.
-- The API comes in as `app`, which owns nothing here. So it can add an entry and read it, and never change one.
-- The database itself belongs to `app`, and whoever owns the schema may throw any table away. So the schema gets another owner first.
alter schema public owner to postgres;
grant usage on schema public to app;

create sequence if not exists seq_r start 1001;
create sequence if not exists seq_p;
create sequence if not exists seq_e;
create sequence if not exists seq_inc;
-- Partners stood in `security-guardrails` before Pave ran, with numbers up to P-18. Pave never gives one of those again.
select setval('seq_p', 100) from pg_sequences where schemaname = 'public' and sequencename = 'seq_p' and coalesce(last_value, 0) < 100;

create table if not exists records (
  record text primary key check (record ~ '^(R|P|E|INC)-[1-9][0-9]*$'),
  ask text not null,
  app text,
  team text,
  person text not null,
  reason text,
  state text not null default 'open' check (state in ('open', 'done', 'refused', 'taken-back', 'failed', 'gone-back')),
  asked_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists records_of_app on records (app, asked_at);
create index if not exists records_open on records (state) where state = 'open';

-- What happened, one line each. `before` is the digest of the line before, so a line that somebody changed or took out shows.
create table if not exists entries (
  record text not null references records,
  n integer not null,
  at timestamptz not null,
  who text not null,
  what text not null,
  data jsonb not null default '{}',
  before text,
  digest text not null,
  primary key (record, n)
);

-- What is still to do. Each step looks first whether its work is there already, so a restart does nothing twice.
create table if not exists steps (
  record text not null references records,
  n integer not null,
  name text not null,
  state text not null default 'waiting' check (state in ('waiting', 'running', 'done', 'failed')),
  input jsonb not null default '{}',
  result jsonb,
  tries integer not null default 0,
  not_before timestamptz not null default now(),
  primary key (record, n)
);
create index if not exists steps_to_do on steps (not_before) where state in ('waiting', 'running');

-- One key of a caller is done once. `ask_digest` tells the same ask from another one, whoever types it. `request` is what came in with the key, and `answer` what Pave said.
create table if not exists keys (
  caller text not null,
  key text not null,
  ask_digest text not null,
  record text not null references records,
  request text,
  answer jsonb,
  primary key (caller, key)
);
create index if not exists keys_of_ask on keys (ask_digest);
create index if not exists keys_of_record on keys (record);

-- The last news of each source: a repository, a timed run, the copy of a record outside.
create table if not exists seen (
  source text primary key,
  mark text not null,
  at timestamptz not null default now()
);

-- Sealed secrets on their way to a cluster. The sealed text goes once the letterbox took it.
create table if not exists letters (
  record text primary key references records,
  environment text not null,
  app text not null,
  component text not null,
  name text not null,
  sealed text,
  digest text not null,
  permit jsonb,
  taken_at timestamptz
);

-- A look inside a running app. What the tool said stays until the next word or the end of the look, and never gets into a record.
create table if not exists looks (
  record text primary key references records,
  app text not null,
  environment text not null,
  component text not null,
  minutes int not null,
  permit jsonb,
  until timestamptz,
  over text
);
create table if not exists look_words (
  record text not null references looks,
  n int not null,
  word text not null,
  key text not null,
  lines jsonb,
  answered_at timestamptz,
  primary key (record, n),
  unique (record, key)
);

create or replace function never_changes() returns trigger language plpgsql as $$
begin raise exception 'an entry is never changed or taken out. Add a new one that names it'; end $$;
create or replace trigger entries_never_change before update or delete on entries for each row execute function never_changes();
create or replace trigger entries_never_go before truncate on entries execute function never_changes();

grant select, insert on entries to app;
grant select, insert, update on records, steps, keys, seen, letters, looks, look_words to app;
grant delete on look_words to app;
grant usage on sequence seq_r, seq_p, seq_e, seq_inc to app;

-- When a second factor was asked for matters for a moment. The program itself may take nothing out, so it happens here, at each start.
delete from seen where source like 'asked:%' and at < now() - interval '1 day';
