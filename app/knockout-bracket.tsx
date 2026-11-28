"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { venueTime, type Fixture } from "../lib/schedule";

const rounds = [
  "Play-in",
  "Round of 12",
  "Quarter-final",
  "Semifinal",
  "Final",
  "Additional playoffs",
];

function roundTitle(round: string) {
  if (round === "Quarter-final") return "Quarterfinals";
  if (round === "Semifinal") return "Semifinals";
  return round;
}

export function KnockoutBracket({
  fixtures,
  published,
}: {
  fixtures: Fixture[];
  published: boolean;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLLIElement>());
  const [lines, setLines] = useState<string[]>([]);
  const groups = rounds
    .map((round) => ({
      round,
      matches: fixtures.filter((match) => match.round === round),
    }))
    .filter((group) => group.matches.length);
  // Put feeders in the same order as their destination slots so lines do not
  // cross when the court sheet lists those matches in a different time order.
  const destinationOrder = new Map<string, number>();
  for (const group of [...groups].reverse()) {
    group.matches.sort(
      (a, b) =>
        (destinationOrder.get(a.key) ?? Number.MAX_SAFE_INTEGER) -
        (destinationOrder.get(b.key) ?? Number.MAX_SAFE_INTEGER),
    );
    group.matches.forEach(({ feederA, feederB }, index) => {
      if (feederA) destinationOrder.set(feederA, index * 2);
      if (feederB) destinationOrder.set(feederB, index * 2 + 1);
    });
  }

  useLayoutEffect(() => {
    const board = frame.current;
    if (!board) return;
    function measure() {
      const bounds = board!.getBoundingClientRect();
      const paths: string[] = [];
      for (const fixture of fixtures) {
        const destination = cards.current.get(fixture.key);
        if (!destination) continue;
        for (const [index, feeder] of [
          fixture.feederA,
          fixture.feederB,
        ].entries()) {
          const source = feeder && cards.current.get(feeder);
          const side = destination.children[index + 1];
          if (!source || !side) continue;
          const from = source.getBoundingClientRect();
          const to = side.getBoundingClientRect();
          const x1 = from.right - bounds.left;
          const y1 = from.top + from.height / 2 - bounds.top;
          const x2 = to.left - bounds.left;
          const y2 = to.top + to.height / 2 - bounds.top;
          const elbow = x1 + Math.min(18, (x2 - x1) / 2);
          paths.push(`M ${x1} ${y1} H ${elbow} V ${y2} H ${x2}`);
        }
      }
      setLines(paths);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    for (const card of cards.current.values()) observer.observe(card);
    measure();
    return () => observer.disconnect();
  }, [fixtures]);

  return (
    <section className="knockouts" aria-labelledby="knockouts-heading">
      <h2 id="knockouts-heading">Knockout bracket</h2>
      <p>
        {published
          ? "Pairings published."
          : "Pairings awaiting admin publication."}
      </p>
      {!groups.length && <p>No scheduled knockout matches.</p>}
      {groups.length > 0 && (
        <div
          className="bracket-scroll"
          tabIndex={0}
          role="region"
          aria-label="Bracket match connections"
        >
          <div className="bracket-rounds" ref={frame}>
            <svg
              className="bracket-lines"
              aria-hidden="true"
              width="100%"
              height="100%"
            >
              {lines.map((path, index) => (
                <path key={index} d={path} />
              ))}
            </svg>
            {groups.map(({ round, matches }) => (
              <section className="bracket-round" key={round} aria-label={round}>
                <h3>{roundTitle(round)}</h3>
                <ul>
                  {matches.map((match) => (
                    <li
                      key={match.key}
                      className="bracket-match"
                      ref={(element) => {
                        if (element) cards.current.set(match.key, element);
                        else cards.current.delete(match.key);
                      }}
                    >
                      <p>
                        {venueTime(match.start)} CT · Court {match.court}
                      </p>
                      <div
                        className={
                          match.score?.winner === match.side_a
                            ? "bracket-winner"
                            : undefined
                        }
                      >
                        <span>{match.side_a}</span>
                        {match.score && <strong>{match.score.a}</strong>}
                      </div>
                      <div
                        className={
                          match.score?.winner === match.side_b
                            ? "bracket-winner"
                            : undefined
                        }
                      >
                        <span>{match.side_b}</span>
                        {match.score && <strong>{match.score.b}</strong>}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
