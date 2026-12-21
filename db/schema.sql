-- Esquema de Café en Apuros (Postgres). Se puede ejecutar varias veces sin romper nada.
create table if not exists users (
  id serial primary key,
  nick text not null,
  nick_lc text not null unique,
  color smallint not null,
  pin_hash text not null,
  salt text not null,
  tokver int not null default 0,
  fails int not null default 0,
  locked_until timestamptz,
  rate_start timestamptz,               -- ventana del límite de envíos
  rate_count int not null default 0,
  created_at timestamptz default now()
);

create table if not exists level_best (
  user_id int not null,
  ruleset text not null,
  level smallint not null,
  best_score int not null,
  stars smallint not null default 0,
  spills int not null default 0,
  updated_at timestamptz,
  week_id text,                         -- semana del último envío
  best_before_week int,                 -- mejor previo a esa semana (para el baseline semanal)
  primary key (user_id, ruleset, level)
);

create table if not exists weekly_best (
  user_id int not null,
  ruleset text not null,
  week_id text not null,
  level smallint not null,
  seed bigint not null,
  best_score int not null,
  baseline int,
  achieved_at timestamptz,
  primary key (user_id, ruleset, week_id)
);

create table if not exists weekly_champ (
  ruleset text not null,
  week_id text not null,
  user_id int not null,
  score int not null,
  primary key (ruleset, week_id)
);

-- Sin endpoints por ahora.
create table if not exists saves (
  user_id int primary key,
  data jsonb,
  updated_at timestamptz
);

create table if not exists devlogs (
  id serial primary key,
  user_id int,
  ruleset text,
  created_at timestamptz default now(),
  payload jsonb
);
