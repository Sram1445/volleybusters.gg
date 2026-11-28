export const divisions = [
  "Gold",
  "Silver",
  "Bronze",
  "Beginner",
  "Women",
] as const;
export type Division = (typeof divisions)[number];
export const edition = "mdvt-2026";

export function isDivision(value: unknown): value is Division {
  return divisions.some((division) => division === value);
}

export type Fixture = {
  score?: { a: number; b: number; winner: string; bonus?: boolean };
  key: string;
  court: number;
  start: string;
  end: string;
  round: string;
  side_a: string;
  side_b: string;
  referee: string;
  source: "court_sheet" | "approved_reconstruction";
  row: number;
};

export type Snapshot = {
  division: Division;
  revision: number;
  fixtures: Fixture[];
};

export function venueTime(value: string) {
  const [hour, minute] = value.split(":");
  return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) >= 12 ? "PM" : "AM"}`;
}
