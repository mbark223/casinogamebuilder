// Tables for partners: where games are live, the ads built here, and creators' clips.
export const BUILT_SCHEMA = `
create table if not exists live_games (
  partner text not null, game_id uuid not null references games(id) on delete cascade, place text not null,
  primary key (partner, game_id, place)
);
create table if not exists built_ads (
  id uuid primary key, set_id uuid not null, partner text not null,
  game_id uuid references games(id) on delete set null, game_title text not null,
  market text not null, size text not null, input jsonb not null, printed text not null,
  problems jsonb not null, notes jsonb not null,
  approved_at timestamptz, created_at timestamptz not null default now()
);
alter table built_ads add column if not exists format text not null default 'static';
alter table built_ads add column if not exists state text not null default 'done';
create table if not exists creator_clips (
  id uuid primary key, partner text not null, name text not null, ext text not null, mime text not null, bytes bigint not null,
  seconds double precision not null, width int not null, height int not null,
  agreed_at timestamptz not null default now()
);
alter table creator_clips add column if not exists state text not null default 'ready';
alter table creator_clips add column if not exists ai jsonb;
alter table creator_clips add column if not exists request_id text;
alter table creator_clips add column if not exists error text;
create table if not exists paid_clips (id uuid primary key, usd double precision not null, started_at timestamptz not null default now());
create table if not exists best_moments (
  asset_id uuid not null references assets(id) on delete cascade, seconds double precision not null, start double precision not null, rules int not null,
  primary key (asset_id, seconds, rules)
);`;
