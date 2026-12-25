-- pave-db. It runs once, as the administrator of the database, when that is made (`clusters/programs/pave-db.yaml`).
-- The program comes in as `app`, which owns nothing here. So it can add an entry and read it, and never change one.
-- The database itself belongs to `app`, and whoever owns the schema may throw any table away. So the schema gets another owner first.
alter schema public owner to postgres;
grant usage on schema public to app;

create sequence seq_r start 1001;
create sequence seq_p;
create sequence seq_e;
create sequence seq_inc;

create table records (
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
create index on records (app, asked_at);
create index on records (state) where state = 'open';

-- What happened, one line each. `before` is the digest of the line before, so a line that somebody changed or took out shows.
create table entries (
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
create table steps (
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
create index on steps (not_before) where state in ('waiting', 'running');

-- One key of a caller is done once. `ask_digest` tells the same ask from another one.
create table keys (
  caller text not null,
  key text not null,
  ask_digest text not null,
  record text not null references records,
  primary key (caller, key)
);
create index on keys (ask_digest);

-- The last news of each source: a repository, a timed run, the copy of a record outside.
create table seen (
  source text primary key,
  mark text not null,
  at timestamptz not null default now()
);

-- Sealed secrets on their way to a cluster. The sealed text goes once the letterbox took it.
create table letters (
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

create function never_changes() returns trigger language plpgsql as $$
begin raise exception 'an entry is never changed or taken out. Add a new one that names it'; end $$;
create trigger entries_never_change before update or delete on entries for each row execute function never_changes();
create trigger entries_never_go before truncate on entries execute function never_changes();

grant select, insert on entries to app;
grant select, insert, update on records, steps, keys, seen, letters to app;
grant usage on sequence seq_r, seq_p, seq_e, seq_inc to app;
