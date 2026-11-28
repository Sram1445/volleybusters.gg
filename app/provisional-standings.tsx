import { standings } from "../lib/standings";
import type { Fixture } from "../lib/schedule";

export function ProvisionalStandings({ fixtures }: { fixtures: Fixture[] }) {
  const rows = standings(fixtures);
  return (
    <section className="standings" aria-labelledby="standings-heading">
      <h2 id="standings-heading">League standings</h2>
      {rows.every((row) => !row.played) ? (
        <p>No confirmed league scores yet.</p>
      ) : (
        <p>Provisional standings from confirmed league scores.</p>
      )}
      {rows.some((row) => row.tied && row.played > 0) && (
        <p>
          Teams with an equals sign share a rank pending an organizer decision.
        </p>
      )}
      <div
        className="standings-scroll"
        role="region"
        aria-label="League standings table"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              {[
                "Rank",
                "Team",
                "Played",
                "Wins",
                "Losses",
                "Points for",
                "Points against",
                "Points ratio",
                "Bonus",
              ].map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <td>{row.played ? row.rank + (row.tied ? "=" : "") : "—"}</td>
                <th scope="row">{row.name}</th>
                <td>{row.played}</td>
                <td>{row.wins}</td>
                <td>{row.played - row.wins}</td>
                <td>{row.scored}</td>
                <td>{row.conceded}</td>
                <td>
                  {!row.played
                    ? "—"
                    : row.conceded
                      ? (row.scored / row.conceded).toFixed(3)
                      : "∞"}
                </td>
                <td>{row.bonus}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
