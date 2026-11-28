"use client";

import { useState, type FormEvent } from "react";
import { type Snapshot, venueTime } from "../../lib/schedule";
import { standings } from "../../lib/standings";

type Props = { snapshot: Snapshot; published: () => void };
const mainRounds = [
  "Play-in",
  "Round of 12",
  "Quarter-final",
  "Semifinal",
  "Final",
];

export function BracketPublisher({ snapshot, published }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const league = snapshot.fixtures.filter((match) => match.round === "League");
  const playoffs = snapshot.fixtures.filter(
    (match) => match.round !== "League",
  );
  const ranked = standings(snapshot.fixtures);
  const outstanding = league.filter((match) => !match.score).length;
  const recorded = done || Boolean(snapshot.published_at);

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const seeds = ranked.map(
      ({ name }, index) => form.get("seed-" + index) || name,
    );
    const assignments = (prefix: string) =>
      Object.fromEntries(
        Array.from(form)
          .filter(([key, value]) => key.startsWith(prefix) && value)
          .map(([key, value]) => [key.slice(prefix.length), value]),
      );
    const rules = Object.fromEntries(
      playoffs
        .filter((match) => match.round === "Additional playoffs")
        .flatMap((match) => {
          const sets = [1, 2, 3].map((number) => {
            const target = form.get(`target-${match.key}-${number}`);
            const cap = form.get(`cap-${match.key}-${number}`);
            return {
              target: target ? Number(target) : null,
              cap: cap ? Number(cap) : null,
            };
          });
          return sets.some((set) => set.target !== null || set.cap !== null)
            ? [[match.key, sets]]
            : [];
        }),
    );
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/staff/bracket", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          division: snapshot.division,
          revision: snapshot.revision,
          seeds,
          teams: assignments("team-"),
          feeders: assignments("feeder-"),
          rules,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error || "Publication failed.");
        return;
      }
      setDone(true);
      published();
    } catch {
      setMessage("Connection interrupted. Reload to check publication.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="staff-bracket" aria-labelledby="publish-title">
      <h2 id="publish-title">Knockout publication</h2>
      {message && <p role="alert">{message}</p>}
      {recorded ? (
        <p role="status">
          {snapshot.division} knockout pairings are published.
        </p>
      ) : outstanding !== 0 || league.length === 0 ? (
        <p>
          Confirm all league results before publishing. {outstanding} remaining.
        </p>
      ) : (
        <form className="staff-form" onSubmit={publish}>
          <p>
            Review the seed order and pick the winner paths or teams for open
            slots.
          </p>
          <fieldset className="staff-form">
            <legend>Seed order</legend>
            {ranked.map((entry, index) => (
              <label key={entry.name}>
                Seed {index + 1}
                {entry.tied ? (
                  <select name={"seed-" + index} defaultValue={entry.name}>
                    {ranked
                      .filter((team) => team.rank === entry.rank)
                      .map((team) => (
                        <option key={team.name}>{team.name}</option>
                      ))}
                  </select>
                ) : (
                  <span>{entry.name}</span>
                )}
              </label>
            ))}
          </fieldset>
          {playoffs.map((match) => {
            const openSlots = (["a", "b"] as const).filter(
              (side) =>
                (side === "a" ? match.side_a : match.side_b) ===
                  "To be announced" ||
                ((side === "a" ? match.side_a : match.side_b).startsWith(
                  "Winner ",
                ) &&
                  !(side === "a" ? match.feederA : match.feederB)),
            );
            if (!openSlots.length) return null;
            return (
              <fieldset className="staff-form" key={match.key}>
                <legend>
                  {match.round} · {venueTime(match.start)} CT · Court{" "}
                  {match.court}
                </legend>
                {openSlots.map((side) => {
                  const label = side === "a" ? match.side_a : match.side_b;
                  const teamSlot = label === "To be announced";
                  return (
                    <label key={side}>
                      {label} · Side {side.toUpperCase()}
                      <select
                        name={
                          (teamSlot ? "team-" : "feeder-") +
                          match.key +
                          ":" +
                          side
                        }
                      >
                        <option value="">Leave as {label}</option>
                        {teamSlot
                          ? ranked.map(({ name }) => (
                              <option value={name} key={name}>
                                {name}
                              </option>
                            ))
                          : playoffs
                              .filter(
                                (source) =>
                                  source.end <= match.start &&
                                  mainRounds.indexOf(source.round) >= 0 &&
                                  mainRounds.indexOf(source.round) <
                                    mainRounds.indexOf(match.round),
                              )
                              .map((source) => (
                                <option key={source.key} value={source.key}>
                                  {source.side_a} vs {source.side_b} · Court{" "}
                                  {source.court} · {venueTime(source.start)}
                                </option>
                              ))}
                      </select>
                    </label>
                  );
                })}
                {match.round === "Additional playoffs" &&
                  [1, 2, 3].map((set) => (
                    <div key={set} className="staff-set">
                      <label>
                        Set {set} target
                        <input
                          type="number"
                          min={2}
                          max={999}
                          name={`target-${match.key}-${set}`}
                        />
                      </label>
                      <label>
                        Set {set} cap (blank for uncapped)
                        <input
                          type="number"
                          min={2}
                          max={999}
                          name={`cap-${match.key}-${set}`}
                        />
                      </label>
                    </div>
                  ))}
              </fieldset>
            );
          })}
          <button disabled={busy}>Publish knockout pairings</button>
        </form>
      )}
    </section>
  );
}
