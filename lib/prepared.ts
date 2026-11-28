import { divisions, isDivision, type Division, type Fixture } from "./schedule";

export type Prepared = Fixture & { division: Division };
export const columns = [
  "key",
  "division",
  "court",
  "start",
  "end",
  "round",
  "side_a",
  "side_b",
  "referee",
  "source",
  "row",
] as const;
const totals = {
  Gold: [10, 4],
  Silver: [16, 7],
  Bronze: [24, 11],
  Beginner: [28, 7],
  Women: [10, 4],
};
const rounds = [
  "League",
  "Quarter-final",
  "Semifinal",
  "Final",
  "Round of 12",
  "Play-in",
  "Additional playoffs",
];

export function parse2026(text: string): Prepared[] {
  const [header, ...lines] = text.trimEnd().split(/\r?\n/);
  if (header !== columns.join("\t"))
    throw new Error("Unexpected prepared schedule header");
  const keys = new Set<string>();
  const locators = new Set<string>();
  const rows = lines.map((line, i) => {
    const values = line.split("\t");
    const [
      key,
      division,
      courtText,
      start,
      end,
      round,
      side_a,
      side_b,
      referee,
      source,
      rowText,
    ] = values;
    const court = Number(courtText),
      row = Number(rowText);
    const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    const locator = court + "/" + row;
    if (
      values.length !== columns.length ||
      !key ||
      keys.has(key) ||
      locators.has(locator) ||
      !isDivision(division) ||
      !Number.isInteger(court) ||
      court < 1 ||
      court > 9 ||
      !Number.isInteger(row) ||
      row < 1 ||
      !time.test(start) ||
      !time.test(end) ||
      end <= start ||
      !rounds.includes(round) ||
      !side_a ||
      !side_b ||
      (source !== "approved_reconstruction" && source !== "court_sheet") ||
      (court === 9) !== (source === "approved_reconstruction") ||
      (court === 9 && (round !== "League" || referee !== ""))
    ) {
      throw new Error(`Invalid or duplicate fixture on line ${i + 2} (${key})`);
    }
    keys.add(key);
    locators.add(locator);
    return {
      key,
      division,
      court,
      start,
      end,
      round,
      side_a,
      side_b,
      referee,
      source,
      row,
    } satisfies Prepared;
  });
  for (const division of divisions) {
    const group = rows.filter((r) => r.division === division);
    const league = group.filter((r) => r.round === "League");
    const [expectedLeague, expectedPlayoffs] = totals[division];
    const opponents = new Map<string, Set<string>>();
    for (const r of league) {
      for (const [team, other] of [
        [r.side_a, r.side_b],
        [r.side_b, r.side_a],
      ]) {
        const played = opponents.get(team) ?? new Set<string>();
        if (team === other || played.has(other))
          throw new Error(r.key + ": duplicate or invalid opponent");
        played.add(other);
        opponents.set(team, played);
      }
    }
    for (const r of group) {
      if (
        r.referee &&
        r.referee !== "TBD - Organizers" &&
        (!opponents.has(r.referee) ||
          r.referee === r.side_a ||
          r.referee === r.side_b)
      )
        throw new Error(r.key + ": invalid referee");
    }
    if (
      league.length !== expectedLeague ||
      group.length - league.length !== expectedPlayoffs ||
      league.filter((r) => r.court === 9).length !==
        (["Beginner", "Women"].includes(division) ? 4 : 0) ||
      [...opponents.values()].some((matches) => matches.size !== 4)
    )
      throw new Error("Unexpected 2026 schedule in " + division);
  }
  return rows;
}
