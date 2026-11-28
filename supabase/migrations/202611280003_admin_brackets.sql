create table mdvt.bracket_publication (
  edition text,
  division text,
  seeds text[] not null,
  team_slots jsonb not null,
  winner_slots jsonb not null,
  extra_rules jsonb not null,
  published_by uuid not null,
  published_at timestamptz not null default transaction_timestamp(),
  primary key (edition,division),
  foreign key (edition,division) references mdvt.division
);

-- Only paths uniquely identified by the handbook's seed pairings and the
-- supplied sheet labels are populated here. Other feeders are organizer input.
create table mdvt.verified_feeder (
  edition text,
  slot text,
  fixture_key text not null,
  primary key (edition,slot)
);
insert into mdvt.verified_feeder values
  ('mdvt-2026','C06-R13:b','C06-R12'),
  ('mdvt-2026','C06-R14:a','C06-R13'), ('mdvt-2026','C06-R14:b','C07-R13'),
  ('mdvt-2026','C05-R13:b','C05-R11'),
  ('mdvt-2026','C05-R14:a','C05-R13'), ('mdvt-2026','C05-R14:b','C05-R12');

create table mdvt.knockout_result (
  edition text,
  fixture_key text,
  team_a text not null,
  team_b text not null,
  score jsonb not null,
  revision integer not null,
  primary key (edition,fixture_key),
  foreign key (edition,fixture_key) references mdvt.fixture
);

create table mdvt.score_operation (
  edition text,
  actor uuid,
  request_id uuid,
  fixture_key text not null,
  payload jsonb not null,
  previous_score jsonb,
  receipt jsonb not null,
  created_at timestamptz not null default transaction_timestamp(),
  primary key (edition,actor,request_id),
  foreign key (edition,fixture_key) references mdvt.fixture
);
alter table mdvt.bracket_publication enable row level security;
alter table mdvt.verified_feeder enable row level security;
alter table mdvt.knockout_result enable row level security;
alter table mdvt.score_operation enable row level security;

create view mdvt.knockout_side as
select f.edition, f.key, side.name,
  coalesce(v.fixture_key, b.winner_slots->>slot.id) as feeder,
  case when b.edition is not null then
    coalesce(case side.name when 'a' then result.team_a else result.team_b end,
      b.team_slots->>slot.id,
      case when side.label ~ '^[GSBNW][0-9]{1,2}$' then
        b.seeds[substring(side.label from 2)::integer] end,
      source.score->>'winner')
  end as team
from mdvt.fixture f
cross join lateral (values ('a',f.side_a),('b',f.side_b)) side(name,label)
cross join lateral (select f.key||':'||side.name id) slot
left join mdvt.bracket_publication b on (b.edition,b.division)=(f.edition,f.division)
left join mdvt.verified_feeder v on (v.edition,v.slot)=(f.edition,slot.id)
left join mdvt.knockout_result result on (result.edition,result.fixture_key)=(f.edition,f.key)
left join mdvt.knockout_result source on source.edition=f.edition and source.fixture_key=coalesce(v.fixture_key,b.winner_slots->>slot.id)
where f.round<>'League';

create or replace view mdvt.public_division as
select d.edition,d.name as division,d.revision,
  coalesce(jsonb_agg(to_jsonb(s) - 'edition' - 'division' ||
    jsonb_strip_nulls(jsonb_build_object(
      'side_a',coalesce(a.team,s.side_a),'side_b',coalesce(b.team,s.side_b),
      'feederA',a.feeder,'feederB',b.feeder,'ready',case when s.round <> 'League' then a.team is not null and b.team is not null and (s.round <> 'Additional playoffs' or pub.extra_rules ? s.key) end,
      'score',coalesce(k.score,case when r.fixture_key is not null then jsonb_build_object(
        'a',r.points_a,'b',r.points_b,'winner',r.winner,'revision',r.revision,
        'bonus',least(r.points_a,r.points_b)<=rule.bonus_threshold) end)
    ))
    order by s.start,s.court,s.key) filter (where s.key is not null),'[]'::jsonb) fixtures,
  pub.published_at
from mdvt.division d
left join mdvt.schedule s on (s.edition,s.division)=(d.edition,d.name)
left join mdvt.league_result r on (r.edition,r.fixture_key)=(s.edition,s.key)
left join mdvt.league_rule rule on (rule.edition,rule.division,rule.version)=(r.edition,r.division,r.rule_version)
left join mdvt.knockout_side a on (a.edition,a.key,a.name)=(s.edition,s.key,'a')
left join mdvt.knockout_side b on (b.edition,b.key,b.name)=(s.edition,s.key,'b')
left join mdvt.knockout_result k on (k.edition,k.fixture_key)=(s.edition,s.key)
left join mdvt.bracket_publication pub on (pub.edition,pub.division)=(d.edition,d.name)
group by d.edition,d.name,d.revision,pub.published_at;

create function mdvt.publish_bracket(p_edition text,p_division text,p_actor uuid,p_revision integer,
  p_seeds text[],p_teams jsonb,p_feeders jsonb,p_rules jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  actual integer;
  candidate record;
  fixture mdvt.fixture%rowtype;
  feeder mdvt.fixture%rowtype;
  source_label text;
  set_rule jsonb;
  stages text[] := array['Play-in','Round of 12','Quarter-final','Semifinal','Final'];
begin
  if mdvt.staff_role(p_edition,p_actor) is distinct from 'admin' then
    return jsonb_build_object('status',403,'error','An admin account is required.');
  end if;
  select revision into actual from mdvt.division where edition=p_edition and name=p_division for update;
  if not found then return jsonb_build_object('status',404,'error','Unknown division.'); end if;
  if actual is distinct from p_revision or exists(select 1 from mdvt.bracket_publication where edition=p_edition and division=p_division) then
    return jsonb_build_object('status',409,'error','The division changed or its pairings were already published. Reload before continuing.');
  end if;
  if not exists(select 1 from mdvt.fixture where edition=p_edition and division=p_division and round='League')
    or exists(select 1 from mdvt.fixture f where f.edition=p_edition and f.division=p_division and f.round='League'
      and not exists(select 1 from mdvt.league_result r where (r.edition,r.fixture_key)=(f.edition,f.key))) then
    return jsonb_build_object('status',422,'error','Confirm every league result in this division first.');
  end if;
  if cardinality(p_seeds) is distinct from (select count(*)::integer from mdvt.team where edition=p_edition and division=p_division)
    or cardinality(p_seeds) is distinct from (select count(distinct name)::integer from unnest(p_seeds) name)
    or exists(select 1 from unnest(p_seeds) name where not exists(
      select 1 from mdvt.team t where t.edition=p_edition and t.division=p_division and t.name=name)) then
    return jsonb_build_object('status',422,'error','Assign each division team exactly one seed.');
  end if;
  if exists(select 1 from jsonb_each_text(p_feeders) group by value having count(*)>1)
    or exists(select 1 from jsonb_each_text(p_feeders) e join mdvt.verified_feeder v
      on v.edition=p_edition and (v.slot=e.key or v.fixture_key=e.value)) then
    return jsonb_build_object('status',422,'error','Each winner can feed only one slot. Published source links are fixed.');
  end if;
  for candidate in select key,value,'team' kind from jsonb_each_text(p_teams)
    union all select key,value,'winner' from jsonb_each_text(p_feeders)
  loop
    select * into fixture from mdvt.fixture where edition=p_edition and division=p_division
      and key=split_part(candidate.key,':',1) and round<>'League';
    source_label := case split_part(candidate.key,':',2) when 'a' then fixture.side_a when 'b' then fixture.side_b end;
    if source_label is null or candidate.key not in (fixture.key||':a',fixture.key||':b') then
      return jsonb_build_object('status',422,'error','Unknown knockout slot.');
    end if;
    if candidate.kind='team' then
      if source_label<>'To be announced' or not (candidate.value=any(p_seeds)) then
        return jsonb_build_object('status',422,'error','Choose an eligible team for the open slot.');
      end if;
    else
      select * into feeder from mdvt.fixture where edition=p_edition and division=p_division and key=candidate.value;
      if source_label not like 'Winner %' or feeder.key is null
        or coalesce(array_position(stages,feeder.round)>=array_position(stages,fixture.round),true)
        or feeder.ends_at>fixture.starts_at then
        return jsonb_build_object('status',422,'error','Choose an earlier completed round for each winner slot.');
      end if;
    end if;
  end loop;
  if exists(select 1 from mdvt.fixture f join jsonb_each_text(p_teams) a on a.key=f.key||':a'
    join jsonb_each_text(p_teams) b on b.key=f.key||':b' and a.value=b.value
    where f.edition=p_edition and f.division=p_division) then
    return jsonb_build_object('status',422,'error','Choose two different teams for each match.');
  end if;
  for candidate in select key,value from jsonb_each(p_rules) loop
    if not exists(select 1 from mdvt.fixture f where f.edition=p_edition and f.division=p_division
      and f.key=candidate.key and f.round='Additional playoffs')
      or jsonb_typeof(candidate.value) is distinct from 'array'
      or jsonb_array_length(candidate.value)<>3
      or not (p_teams ? (candidate.key||':a') and p_teams ? (candidate.key||':b')) then
      return jsonb_build_object('status',422,'error','Choose both teams and a rule for each possible set.');
    end if;
    for set_rule in select value from jsonb_array_elements(candidate.value) loop
      if coalesce(set_rule->>'target','') !~ '^[1-9][0-9]{0,2}$'
        or coalesce(set_rule->>'cap','') !~ '^([1-9][0-9]{0,2})?$'
        or (set_rule->>'target')::integer < 2
        or (set_rule->>'cap')::integer < (set_rule->>'target')::integer then
        return jsonb_build_object('status',422,'error','Each set needs a target. A cap must meet or exceed it.');
      end if;
    end loop;
  end loop;
  if exists(select 1 from jsonb_each_text(p_teams) e
    where not p_rules ? split_part(e.key,':',1)) then
    return jsonb_build_object('status',422,'error','Supply scoring rules for each assigned additional playoff.');
  end if;
  insert into mdvt.bracket_publication(edition,division,seeds,team_slots,winner_slots,extra_rules,published_by)
    values(p_edition,p_division,p_seeds,p_teams,p_feeders,p_rules,p_actor);
  update mdvt.division set revision=revision+1,pending_invalidation=true where edition=p_edition and name=p_division;
  return jsonb_build_object('status',200);
end
$$;
revoke all on function mdvt.publish_bracket(text,text,uuid,integer,text[],jsonb,jsonb,jsonb) from public;

create function mdvt.save_match_score(
  p_edition text,p_key text,p_actor uuid,p_request uuid,p_team_a text,p_team_b text,
  p_sets jsonb,p_expected integer,p_reason text
) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  actor_role text := mdvt.staff_role(p_edition,p_actor);
  fixture mdvt.fixture%rowtype;
  rule mdvt.league_rule%rowtype;
  prior_league mdvt.league_result%rowtype;
  prior_knockout mdvt.knockout_result%rowtype;
  operation mdvt.score_operation%rowtype;
  payload jsonb := jsonb_build_object('key',p_key,'a',p_team_a,'b',p_team_b,'sets',p_sets,'expected',p_expected,'reason',p_reason);
  prior jsonb;
  official jsonb;
  reply jsonb;
  team_a text;
  team_b text;
  targets integer[];
  caps integer[];
  a integer;
  b integer;
  high integer;
  low integer;
  wins_a integer := 0;
  wins_b integer := 0;
  needed integer;
  new_revision integer;
  set_number integer;
  expected_count integer;
begin
  if actor_role is null then
    return jsonb_build_object('status',403,'error','A staff account is required.');
  end if;
  if p_request is null or jsonb_typeof(p_sets) is distinct from 'array' then
    return jsonb_build_object('status',422,'error','Provide all sets played.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_edition||'/'||p_actor::text||'/'||p_request::text,0));
  select * into operation from mdvt.score_operation where edition=p_edition and actor=p_actor and request_id=p_request;
  if found then
    if operation.payload=payload then return operation.receipt; end if;
    return jsonb_build_object('status',409,'error','This confirmation ID already belongs to a different score.');
  end if;
  select * into fixture from mdvt.fixture where edition=p_edition and key=p_key;
  if not found then return jsonb_build_object('status',404,'error','Match unavailable.'); end if;
  perform 1 from mdvt.division where edition=p_edition and name=fixture.division for update;
  select * into rule from mdvt.league_rule where edition=p_edition and division=fixture.division
    order by version desc limit 1;

  if fixture.round='League' then
    team_a := fixture.team_a;
    team_b := fixture.team_b;
    needed := 1;
    targets := array[rule.target];
    caps := array[rule.cap];
    select * into prior_league from mdvt.league_result where edition=p_edition and fixture_key=p_key;
    if found then
      prior := jsonb_build_object('a',prior_league.points_a,'b',prior_league.points_b,
        'winner',prior_league.winner,'revision',prior_league.revision);
    end if;
  else
    select team into team_a from mdvt.knockout_side where edition=p_edition and key=p_key and name='a';
    select team into team_b from mdvt.knockout_side where edition=p_edition and key=p_key and name='b';
    select * into prior_knockout from mdvt.knockout_result where edition=p_edition and fixture_key=p_key;
    prior := prior_knockout.score;
    needed := 2;
    if fixture.round='Additional playoffs' then
      select array_agg((item->>'target')::integer order by number),array_agg((item->>'cap')::integer order by number)
      into targets,caps from mdvt.bracket_publication publication
      cross join lateral jsonb_array_elements(publication.extra_rules->p_key) with ordinality r(item,number)
      where publication.edition=p_edition and publication.division=fixture.division;
      if targets is null then
        return jsonb_build_object('status',422,'error','The organizer has not confirmed scoring rules for these additional playoffs.');
      end if;
    elsif fixture.division='Beginner' and fixture.round='Semifinal' then
      targets := array[21,21,15]; caps := array[25,25,21];
    elsif fixture.division='Beginner' and fixture.round='Final' then
      targets := array[21,21,21]; caps := array[25,25,21];
    elsif (fixture.division,fixture.round) in (('Women','Play-in'),('Bronze','Round of 12'),('Beginner','Quarter-final')) then
      targets := array[15,15,15]; caps := array[21,21,21];
    elsif fixture.round in ('Play-in','Quarter-final') then
      targets := array[21,21,21]; caps := array[25,25,25];
    else
      targets := array[25,25,25];
      caps := case when fixture.round='Final' and fixture.division in ('Gold','Silver')
        then array[null,null,null]::integer[] else array[27,27,27] end;
    end if;
  end if;

  if team_a is null or team_b is null or team_a=team_b then
    return jsonb_build_object('status',422,'error','Both teams must be assigned before scoring.');
  end if;
  if team_a is distinct from p_team_a or team_b is distinct from p_team_b then
    return jsonb_build_object('status',409,'error','The matchup changed. Reload and check the teams.');
  end if;
  if prior is not null and actor_role<>'admin' then
    return jsonb_build_object('status',409,'error','The match already has an official score.','score',prior);
  end if;
  if (prior->>'revision')::integer is distinct from p_expected then
    return jsonb_build_object('status',409,'error','The official result changed. Reload before editing.','score',prior);
  end if;
  if prior is not null and char_length(trim(coalesce(p_reason,''))) not between 1 and 500 then
    return jsonb_build_object('status',422,'error','Enter a reason for the correction.');
  end if;

  expected_count := jsonb_array_length(p_sets);
  if expected_count not between needed and cardinality(targets) then
    return jsonb_build_object('status',422,'error','Enter the scores of all sets played.');
  end if;
  for set_number in 1..expected_count loop
    if greatest(wins_a,wins_b)=needed then
      return jsonb_build_object('status',422,'error','The match already ended in an earlier set.');
    end if;
    if p_sets->(set_number-1)->>'a' is null or p_sets->(set_number-1)->>'b' is null
      or p_sets->(set_number-1)->>'a' !~ '^[0-9]{1,5}$'
      or p_sets->(set_number-1)->>'b' !~ '^[0-9]{1,5}$' then
      return jsonb_build_object('status',422,'error','Enter two whole-number scores per set.');
    end if;
    a := (p_sets->(set_number-1)->>'a')::integer;
    b := (p_sets->(set_number-1)->>'b')::integer;
    high := greatest(a,b);
    low := least(a,b);
    if caps[set_number] is not null and not coalesce(rule.cap_confirmed,false) then
      return jsonb_build_object('status',422,'error','Score entry opens after the organizer confirms the capped-set rule.');
    end if;
    if high>32767 or high>caps[set_number] or not coalesce(
      (high=targets[set_number] and low<=high-2) or
      (high>targets[set_number] and low=high-2) or
      (high=caps[set_number] and low=high-1),false) then
      return jsonb_build_object('status',422,'error','Enter a legal final score for set '||set_number||'.');
    end if;
    if a>b then wins_a := wins_a+1; else wins_b := wins_b+1; end if;
  end loop;
  if greatest(wins_a,wins_b)<>needed then
    return jsonb_build_object('status',422,'error','Enter the deciding set.');
  end if;

  update mdvt.division set revision=revision+1,pending_invalidation=true
    where edition=p_edition and name=fixture.division returning revision into new_revision;
  official := jsonb_build_object('a',case when needed=1 then a else wins_a end,
    'b',case when needed=1 then b else wins_b end,'winner',case when wins_a>wins_b then team_a else team_b end,
    'revision',new_revision,'sets',p_sets);
  if needed=1 then
    insert into mdvt.league_result(edition,fixture_key,division,rule_version,team_a,team_b,
      points_a,points_b,confirmed_by,request_id,revision)
    values(p_edition,p_key,fixture.division,rule.version,team_a,team_b,a,b,p_actor,p_request,new_revision)
    on conflict(edition,fixture_key) do update set points_a=excluded.points_a,points_b=excluded.points_b,
      rule_version=excluded.rule_version,confirmed_by=excluded.confirmed_by,request_id=excluded.request_id,
      revision=excluded.revision,confirmed_at=transaction_timestamp();
  else
    insert into mdvt.knockout_result values(p_edition,p_key,team_a,team_b,official,new_revision)
    on conflict(edition,fixture_key) do update set score=excluded.score,revision=excluded.revision;
  end if;
  reply := jsonb_build_object('status',200,'division',fixture.division,'revision',new_revision,'score',official);
  insert into mdvt.score_operation(edition,actor,request_id,fixture_key,payload,previous_score,receipt)
    values(p_edition,p_actor,p_request,p_key,payload,prior,reply);
  return reply;
end
$$;
revoke all on function mdvt.save_match_score(text,text,uuid,uuid,text,text,jsonb,integer,text) from public;
