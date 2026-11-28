import { standings } from "../lib/standings";
import type { Fixture } from "../lib/schedule";

export function ProvisionalStandings({ fixtures }: { fixtures: Fixture[] }) {
  const rows = standings(fixtures);
  return (
    <details className="standings">
      <summary>Provisional league standings</summary>
      {rows.length === 0 ? (
        <p>No confirmed league scores yet.</p>
      ) : (
        <>
          {rows.some((row) => row.tied && row.played > 0) && (
            <p>Tied ranks remain provisional until organizers resolve them.</p>
          )}
          <div className="standings-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    "Rank",
                    "Team",
                    "Played",
                    "Wins",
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
                    <td>
                      {row.rank}
                      {row.tied ? "=" : ""}
                    </td>
                    <th scope="row">{row.name}</th>
                    <td>{row.played}</td>
                    <td>{row.wins}</td>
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
        </>
      )}
    </details>
  );
}
