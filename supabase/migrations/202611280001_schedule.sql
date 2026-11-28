create schema mdvt;
revoke all on schema mdvt from public;

create table mdvt.edition (
  slug text primary key,
  event_date date not null,
  zone text not null
);
create table mdvt.division (
  edition text references mdvt.edition,
  name text not null,
  revision integer not null default 0,
  pending_invalidation boolean not null default false,
  primary key (edition, name)
);
create table mdvt.court (
  edition text references mdvt.edition,
  number smallint check (number > 0),
  primary key (edition, number)
);
create table mdvt.team (
  edition text,
  division text,
  name text,
  primary key (edition, division, name),
  foreign key (edition, division) references mdvt.division
);

-- Both sides and their duty assignment belong to this one scheduled row.
-- A league side's display label is also its division-scoped team key.
create table mdvt.fixture (
  edition text,
  key text,
  division text not null,
  court smallint not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  round text not null,
  side_a text not null,
  side_b text not null,
  team_a text generated always as (case when round = 'League' then side_a end) stored,
  team_b text generated always as (case when round = 'League' then side_b end) stored,
  referee_kind text not null check (referee_kind in ('team','organizer_tbd','unknown')),
  referee_team text,
  source text not null check (source in ('court_sheet','approved_reconstruction')),
  source_row integer not null check (source_row > 0),
  primary key (edition, key),
  unique (edition, court, source, source_row),
  foreign key (edition, division) references mdvt.division,
  foreign key (edition, court) references mdvt.court,
  foreign key (edition, division, team_a) references mdvt.team,
  foreign key (edition, division, team_b) references mdvt.team,
  foreign key (edition, division, referee_team) references mdvt.team,
  check ((referee_kind = 'team') = (referee_team is not null)),
  check (round <> 'League' or side_a <> side_b),
  check (referee_team is null or referee_team not in (side_a, side_b))
);
create index fixture_schedule on mdvt.fixture (edition, division, starts_at, court, key);

create view mdvt.schedule as
select f.edition, f.key, f.division, f.court,
  to_char(f.starts_at at time zone e.zone, 'HH24:MI') as start,
  to_char(f.ends_at at time zone e.zone, 'HH24:MI') as "end",
  f.round, f.side_a, f.side_b,
  case f.referee_kind when 'organizer_tbd' then 'TBD - Organizers'
    when 'team' then f.referee_team else '' end as referee,
  f.source, f.source_row as row
from mdvt.fixture f join mdvt.edition e on e.slug = f.edition;

-- Only this aggregate projection is needed by the web runtime.
create view mdvt.public_division as
select d.edition, d.name as division, d.revision,
  coalesce(jsonb_agg(to_jsonb(s) - 'edition' - 'division'
    order by s.start, s.court, s.key) filter (where s.key is not null), '[]'::jsonb) as fixtures
from mdvt.division d left join mdvt.schedule s
on (s.edition, s.division) = (d.edition, d.name)
group by d.edition, d.name, d.revision;
