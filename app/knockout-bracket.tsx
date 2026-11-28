import { venueTime, type Fixture } from "../lib/schedule";

const rounds = [
  "Play-in",
  "Round of 12",
  "Quarter-final",
  "Semifinal",
  "Final",
  "Additional playoffs",
];

export function KnockoutBracket({ fixtures }: { fixtures: Fixture[] }) {
  const groups = rounds
    .map((round) => ({
      round,
      matches: fixtures.filter((fixture) => fixture.round === round),
    }))
    .filter(({ matches }) => matches.length);
  return (
    <section className="knockouts" aria-labelledby="knockouts-heading">
      <h2 id="knockouts-heading">Knockout bracket</h2>
      {groups.length === 0 && <p>No scheduled knockout matches.</p>}
      <div className="bracket-rounds">
        {groups.map(({ round, matches }) => (
          <section className="bracket-round" key={round} aria-label={round}>
            <h3>
              {round === "Quarter-final"
                ? "Quarterfinals"
                : round === "Semifinal"
                  ? "Semifinals"
                  : round}
            </h3>
            <ul>
              {matches.map((match) => (
                <li key={match.key} className="bracket-match">
                  <p>
                    {venueTime(match.start)} CT · Court {match.court}
                  </p>
                  <div>
                    <span>{match.side_a}</span>
                    {match.score && <strong>{match.score.a}</strong>}
                  </div>
                  <div>
                    <span>{match.side_b}</span>
                    {match.score && <strong>{match.score.b}</strong>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}
