// Tables for partners: where games are live, and the ads built here.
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
);`;
