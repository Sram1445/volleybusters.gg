create table mdvt.staff_grant (
  edition text references mdvt.edition,
  user_id uuid,
  role text not null check (role in ('referee', 'admin')),
  primary key (edition, user_id)
);

create table mdvt.league_rule (
  edition text,
  division text,
  version integer check (version > 0),
  target smallint not null check (target > 0),
  cap smallint not null check (cap >= target),
  bonus_threshold smallint not null check (bonus_threshold between 0 and target - 1),
  cap_confirmed boolean not null default false,
  primary key (edition, division, version)
);

-- Store the full single-set result atomically. Participant names are captured
-- with the confirmed score so any future corrections can retain this record.
create table mdvt.league_result (
  edition text,
  fixture_key text,
  division text not null,
  rule_version integer not null,
  team_a text not null,
  team_b text not null,
  points_a integer not null check (points_a >= 0),
  points_b integer not null check (points_b >= 0 and points_b <> points_a),
  winner text generated always as (case when points_a > points_b then team_a else team_b end) stored,
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default transaction_timestamp(),
  request_id uuid not null,
  revision integer not null,
  primary key (edition, fixture_key),
  unique (edition, confirmed_by, request_id),
  foreign key (edition, fixture_key) references mdvt.fixture,
  foreign key (edition, division, rule_version) references mdvt.league_rule,
  foreign key (edition, division, team_a) references mdvt.team,
  foreign key (edition, division, team_b) references mdvt.team
);

insert into mdvt.league_rule (edition, division, version, target, cap, bonus_threshold)
values ('mdvt-2026','Gold',1,25,27,11), ('mdvt-2026','Silver',1,25,27,11),
  ('mdvt-2026','Bronze',1,25,27,11), ('mdvt-2026','Beginner',1,21,23,9),
  ('mdvt-2026','Women',1,25,27,11);

alter table mdvt.staff_grant enable row level security;
alter table mdvt.league_rule enable row level security;
alter table mdvt.league_result enable row level security;

create function mdvt.staff_role(p_edition text, p_actor uuid) returns text
language sql stable security definer set search_path = pg_catalog as $$
  select role from mdvt.staff_grant where edition = p_edition and user_id = p_actor
$$;
revoke all on function mdvt.staff_role(text,uuid) from public;

create function mdvt.confirm_league_score(
  p_edition text, p_key text, p_actor uuid, p_request uuid,
  p_team_a text, p_team_b text, p_points_a integer, p_points_b integer
) returns jsonb
language plpgsql security definer set search_path = pg_catalog as $$
declare
  fixture mdvt.fixture%rowtype;
  existing mdvt.league_result%rowtype;
  rule mdvt.league_rule%rowtype;
  new_revision integer;
  high_score integer;
  low_score integer;
begin
  -- Serialize reuse of one request ID even across two different fixture divisions.
  perform pg_advisory_xact_lock(hashtextextended(p_edition || '/' || p_actor::text || '/' || p_request::text, 0));
  select * into fixture from mdvt.fixture where edition = p_edition and key = p_key;
  if mdvt.staff_role(p_edition,p_actor) is distinct from 'referee' then
    return jsonb_build_object('status',403,'error','A referee account is required.');
  end if;
  if not found or fixture.key is null or fixture.round <> 'League' then
    return jsonb_build_object('status',404,'error','League fixture unavailable.');
  end if;
  perform 1 from mdvt.division where edition = p_edition and name = fixture.division for update;
  select * into fixture from mdvt.fixture where edition = p_edition and key = p_key for update;
  if not found or fixture.round <> 'League' or fixture.team_a is distinct from p_team_a or fixture.team_b is distinct from p_team_b then
    return jsonb_build_object('status',409,'error','The matchup changed. Reload and check the teams.');
  end if;
  select * into existing from mdvt.league_result
    where edition=p_edition and confirmed_by=p_actor and request_id=p_request;
  if found then
    if (existing.fixture_key,existing.team_a,existing.team_b,existing.points_a,existing.points_b)
      is distinct from (p_key,p_team_a,p_team_b,p_points_a,p_points_b) then
      return jsonb_build_object('status',409,'error','This confirmation ID already belongs to a different score.');
    end if;
  else
    select * into existing from mdvt.league_result where edition=p_edition and fixture_key=p_key;
    if found then
      return jsonb_build_object('status',409,'error','The match already has an official score.',
        'score',jsonb_build_object('a',existing.points_a,'b',existing.points_b,'winner',existing.winner),
        'revision',existing.revision);
    end if;
    select * into rule from mdvt.league_rule where edition=p_edition and division=fixture.division
      order by version desc limit 1;
    if not found or not rule.cap_confirmed then
      return jsonb_build_object('status',422,'error','League score entry opens after the organizer confirms the capped-set rule.');
    end if;
    high_score := greatest(p_points_a,p_points_b);
    low_score := least(p_points_a,p_points_b);
    if p_points_a is null or p_points_b is null or low_score < 0 or high_score > rule.cap or
      not ( (high_score = rule.target and low_score <= high_score-2)
         or (high_score > rule.target and low_score = high_score-2)
         or (high_score = rule.cap and low_score = high_score-1)) then
      return jsonb_build_object('status',422,'error','Enter a legal final set score for this division.');
    end if;
    update mdvt.division set revision=revision+1,pending_invalidation=true
      where edition=p_edition and name=fixture.division returning revision into new_revision;
    insert into mdvt.league_result
      (edition,fixture_key,division,rule_version,team_a,team_b,points_a,points_b,confirmed_by,request_id,revision)
      values (p_edition,p_key,fixture.division,rule.version,p_team_a,p_team_b,p_points_a,p_points_b,p_actor,p_request,new_revision)
      returning * into existing;
  end if;
  return jsonb_build_object('status',200,'division',existing.division,'revision',existing.revision,
    'score',jsonb_build_object('a',existing.points_a,'b',existing.points_b,'winner',existing.winner));
end
$$;
revoke all on function mdvt.confirm_league_score(text,text,uuid,uuid,text,text,integer,integer) from public;

create or replace view mdvt.public_division as
select d.edition, d.name as division, d.revision,
  coalesce(jsonb_agg(to_jsonb(s) - 'edition' - 'division' ||
    case when r.fixture_key is null then '{}'::jsonb else jsonb_build_object('score',
      jsonb_build_object('a',r.points_a,'b',r.points_b,'winner',r.winner,'bonus',
        least(r.points_a,r.points_b) <= rule.bonus_threshold)) end
    order by s.start, s.court, s.key) filter (where s.key is not null), '[]'::jsonb) as fixtures
from mdvt.division d left join mdvt.schedule s
on (s.edition,s.division)=(d.edition,d.name)
left join mdvt.league_result r on (r.edition,r.fixture_key)=(s.edition,s.key)
left join mdvt.league_rule rule on (rule.edition,rule.division,rule.version)=(r.edition,r.division,r.rule_version)
group by d.edition,d.name,d.revision;
