"use client";

import Link from "next/link";
import { ProvisionalStandings } from "./provisional-standings";
import { KnockoutBracket } from "./knockout-bracket";
import { useEffect, useState } from "react";
import { ChevronDown, RefreshCw } from "lucide-react";
import {
  divisions,
  venueTime,
  type Division,
  type Snapshot,
} from "../lib/schedule";

function lastChecked(value: number) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
  }).format(value);
}

type Props = {
  division: Division;
  initial: Snapshot | null;
  initialCourt: string;
  view: "schedule" | "standings" | "knockouts";
  loadedAt: number;
};

export function ScheduleBoard({
  division,
  initial,
  initialCourt,
  view,
  loadedAt,
}: Props) {
  const [snapshot, setSnapshot] = useState(initial);
  const [court, setCourt] = useState(initialCourt);
  const [failed, setFailed] = useState(!initial);
  const [checked, setChecked] = useState(loadedAt);

  useEffect(() => {
    let pending: AbortController | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    async function refresh() {
      if (document.hidden || pending) return;
      const request = new AbortController();
      pending = request;
      try {
        const response = await fetch("/api/schedule/" + division, {
          signal: request.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Schedule unavailable");
        const next: Snapshot = await response.json();
        if (request.signal.aborted || next.division !== division) return;
        setSnapshot((current) =>
          current && current.revision > next.revision ? current : next,
        );
        setFailed(false);
        setChecked(Date.now());
      } catch {
        if (!request.signal.aborted) setFailed(true);
      } finally {
        if (pending === request) pending = null;
      }
    }
    function stop() {
      clearInterval(timer);
      pending?.abort();
      pending = null;
    }
    function onVisibility() {
      stop();
      if (!document.hidden) {
        void refresh();
        timer = setInterval(refresh, 10_000);
      }
    }
    // The server supplies the first snapshot. Start the clock from hydration.
    if (!document.hidden) {
      if (!initial) void refresh();
      timer = setInterval(refresh, 10_000);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [division, initial]);

  function filterCourt(value: string) {
    setCourt(value);
    const url = new URL(window.location.href);
    if (value) url.searchParams.set("court", value);
    else url.searchParams.delete("court");
    window.history.replaceState(null, "", url);
  }

  const matches =
    snapshot?.fixtures.filter((f) => !court || String(f.court) === court) ?? [];
  const league = matches.filter((f) => f.round === "League").length;
  return (
    <>
      <section className="filters" aria-label="Schedule filters">
        <div className="division-filter">
          <span className="label" id="division-label">
            Division
          </span>
          <nav className="division-options" aria-labelledby="division-label">
            {divisions.map((name) => (
              <Link
                key={name}
                prefetch={false}
                scroll={false}
                aria-current={name === division ? "page" : undefined}
                href={{
                  pathname: "/",
                  query: {
                    division: name,
                    ...(court && { court }),
                    ...(view !== "schedule" && { view }),
                  },
                }}
              >
                {name}
              </Link>
            ))}
          </nav>
        </div>
        {view === "schedule" && (
          <label className="court-filter">
            <span className="label">Court</span>
            <span className="select-wrap">
              <select
                value={court}
                onChange={(e) => filterCourt(e.target.value)}
              >
                <option value="">All courts</option>
                {Array.from({ length: 9 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    Court {i + 1}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </span>
          </label>
        )}
      </section>
      <div className="view-bar">
        <nav className="division-options" aria-label="Division views">
          {(
            [
              ["schedule", "Schedule"],
              ["standings", "League standings"],
              ["knockouts", "Knockout bracket"],
            ] as const
          ).map(([id, label]) => (
            <Link
              key={id}
              prefetch={false}
              scroll={false}
              aria-current={id === view ? "page" : undefined}
              href={{
                pathname: "/",
                query: {
                  division,
                  ...(court && { court }),
                  ...(id !== "schedule" && { view: id }),
                },
              }}
            >
              {label}
            </Link>
          ))}
        </nav>
        <span className="refresh">
          <RefreshCw aria-hidden="true" />
          Refreshes every 10s
        </span>
      </div>
      {failed && (
        <p role="status" className="notice">
          {snapshot
            ? "Showing the schedule last checked at " +
              lastChecked(checked) +
              " CT. "
            : "Could not load the schedule. "}
          Retrying automatically.
        </p>
      )}
      {snapshot && view === "standings" && (
        <ProvisionalStandings fixtures={snapshot.fixtures} />
      )}
      {snapshot && view === "knockouts" && (
        <KnockoutBracket
          fixtures={snapshot.fixtures}
          published={Boolean(snapshot.published_at)}
        />
      )}
      {view === "schedule" && (
        <section aria-labelledby="division-heading" className="matches">
          <div className="section-top">
            <div>
              <h2 id="division-heading">{division} division</h2>
              <p className="counts">
                {snapshot
                  ? `${league} league ${league === 1 ? "match" : "matches"} · ${matches.length - league} playoff ${matches.length - league === 1 ? "slot" : "slots"}`
                  : "Schedule unavailable"}
                <span className="mobile-only"> · Central time</span>
              </p>
            </div>
          </div>
          {snapshot &&
            (matches.length > 0 ? (
              <div className="table-wrap">
                <table>
                  <caption className="sr">
                    {division} fixtures in venue local time, America/Chicago
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">
                        Time <abbr title="Central Time">CT</abbr>
                      </th>
                      <th scope="col">Court</th>
                      <th scope="col">Matchup</th>
                      <th scope="col">Round</th>
                      <th scope="col">Referee</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matches.map((f) => (
                      <tr key={f.key}>
                        <td className="time">
                          <strong>{venueTime(f.start)}</strong>
                          <small>to {venueTime(f.end)}</small>
                        </td>
                        <td className="court-cell">
                          <span className="court-number">
                            <span className="mobile-only">Court </span>
                            {f.court}
                          </span>
                        </td>
                        <td className="opponents">
                          <span>{f.side_a}</span>
                          <span className="versus">vs</span>
                          <span>{f.side_b}</span>
                          {f.score && (
                            <small className="source">
                              Final {f.score.a}–{f.score.b} · {f.score.winner}{" "}
                              won
                            </small>
                          )}
                          {f.source === "approved_reconstruction" && (
                            <small className="source">
                              Court 9 reconstruction
                            </small>
                          )}
                        </td>
                        <td className="round">
                          <span>{f.round}</span>
                        </td>
                        <td className="referee">
                          <b className="mobile-only">Referee · </b>
                          {f.referee || "Unknown"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                <h3>No matches on Court {court}</h3>
                <button onClick={() => filterCourt("")}>Show all courts</button>
              </div>
            ))}
        </section>
      )}
    </>
  );
}
