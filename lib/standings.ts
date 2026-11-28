import type { Fixture } from "./schedule";

type Team = {
  name: string;
  played: number;
  wins: number;
  scored: number;
  conceded: number;
  bonus: number;
};
export type Standing = Team & { rank: number; tied: boolean };

function compareRatio(a: Team, b: Team) {
  if (!a.played || !b.played) return b.played - a.played;
  if (!a.conceded || !b.conceded)
    return Number(!b.conceded) - Number(!a.conceded);
  return b.scored * a.conceded - a.scored * b.conceded;
}

function compare(a: Team, b: Team) {
  return b.wins - a.wins || compareRatio(a, b) || b.bonus - a.bonus;
}

export function standings(fixtures: Fixture[]): Standing[] {
  const league = fixtures.filter((fixture) => fixture.round === "League");
  if (!league.some((fixture) => fixture.score)) return [];
  const teams = new Map<string, Team>();
  for (const fixture of league) {
    for (const [name, scored, conceded] of [
      [fixture.side_a, fixture.score?.a, fixture.score?.b],
      [fixture.side_b, fixture.score?.b, fixture.score?.a],
    ] as const) {
      const team = teams.get(name) ?? {
        name,
        played: 0,
        wins: 0,
        scored: 0,
        conceded: 0,
        bonus: 0,
      };
      teams.set(name, team);
      if (scored === undefined || conceded === undefined) continue;
      team.played++;
      team.scored += scored;
      team.conceded += conceded;
      if (scored > conceded) {
        team.wins++;
        if (fixture.score?.bonus) team.bonus++;
      }
    }
  }
  const ordered = [...teams.values()].sort(
    (a, b) => compare(a, b) || a.name.localeCompare(b.name),
  );
  const result: Standing[] = [];
  for (let start = 0; start < ordered.length;) {
    let end = start + 1;
    while (end < ordered.length && compare(ordered[start], ordered[end]) === 0)
      end++;
    const group = ordered.slice(start, end);
    const meeting =
      group.length === 2
        ? league.find(
            (fixture) =>
              fixture.score &&
              group.some((team) => team.name === fixture.side_a) &&
              group.some((team) => team.name === fixture.side_b),
          )
        : undefined;
    if (meeting?.score) {
      const winner = group.find((team) => team.name === meeting.score?.winner)!;
      const loser = group.find((team) => team !== winner)!;
      result.push(
        { ...winner, rank: start + 1, tied: false },
        { ...loser, rank: start + 2, tied: false },
      );
    } else {
      result.push(
        ...group.map((team) => ({
          ...team,
          rank: start + 1,
          tied: group.length > 1,
        })),
      );
    }
    start = end;
  }
  return result;
}
