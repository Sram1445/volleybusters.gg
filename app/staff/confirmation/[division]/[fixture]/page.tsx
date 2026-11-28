import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getCommittedDivision } from "../../../../../lib/public-schedule";
import { isDivision, venueTime } from "../../../../../lib/schedule";

type Props = PageProps<"/staff/confirmation/[division]/[fixture]">;

async function Confirmation({ params }: Props) {
  await connection();
  const { division, fixture } = await params;
  const match = isDivision(division)
    ? (await getCommittedDivision(division).catch(() => null))?.fixtures.find(
        ({ key }) => key === fixture,
      )
    : undefined;

  return (
    <section className="confirmation">
      <h1>{match?.score ? "Score confirmed" : "Confirmation unavailable"}</h1>
      {match?.score ? (
        <>
          <p>
            {division} · {match.round} · Court {match.court} ·{" "}
            {venueTime(match.start)} CT
          </p>
          <dl className="confirmation-score">
            <div>
              <dt>{match.side_a}</dt>
              <dd>{match.score.a}</dd>
            </div>
            <div>
              <dt>{match.side_b}</dt>
              <dd>{match.score.b}</dd>
            </div>
          </dl>
          {match.score.sets && match.score.sets.length > 1 && (
            <ol aria-label="Set scores">
              {match.score.sets.map(({ a, b }, index) => (
                <li key={index}>
                  {a}–{b}
                </li>
              ))}
            </ol>
          )}
          <p>{match.score.winner} won. The official score is locked.</p>
        </>
      ) : (
        <p>
          The official score is unavailable. Check the public schedule for the
          latest results.
        </p>
      )}
      <Link className="home-button" href="/" prefetch={false}>
        Go back to home
      </Link>
    </section>
  );
}

export default function ConfirmationPage(props: Props) {
  return (
    <main className="shell board">
      <Suspense fallback={<p role="status">Loading score confirmation…</p>}>
        <Confirmation {...props} />
      </Suspense>
    </main>
  );
}
