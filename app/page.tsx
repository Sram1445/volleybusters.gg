import { Suspense } from "react";
import Link from "next/link";
import { CalendarDays, MapPin, Volleyball } from "lucide-react";
import { connection } from "next/server";
import { getDivision } from "../lib/public-schedule";
import { isDivision } from "../lib/schedule";
import { ScheduleBoard } from "./schedule-board";

async function Board({ searchParams }: PageProps<"/">) {
  await connection();
  const query = await searchParams;
  const division = isDivision(query.division) ? query.division : "Silver";
  const court =
    typeof query.court === "string" && /^[1-9]$/.test(query.court)
      ? query.court
      : "";
  const snapshot = await getDivision(division).catch(() => null);
  const view =
    query.view === "standings" || query.view === "knockouts"
      ? query.view
      : "schedule";
  return (
    <ScheduleBoard
      key={division + ":" + court}
      division={division}
      initial={snapshot}
      initialCourt={court}
      view={view}
      loadedAt={Date.now()}
    />
  );
}

export default function Page(props: PageProps<"/">) {
  return (
    <>
      <header className="mast">
        <div className="shell mast-inner">
          <Link href="/" className="brand" aria-label="MDVT home">
            <Volleyball aria-hidden="true" />
            <strong>MDVT</strong>
          </Link>
          <span className="brand-name">
            Minnesota Desi
            <br />
            Volleyball Tournament
          </span>
          <Link className="season" href="/staff">
            Staff sign-in
          </Link>
        </div>
      </header>
      <main>
        <div className="hero">
          <div className="shell hero-inner">
            <div className="hero-copy">
              <h1>
                Match schedule<span>.</span>
              </h1>
              <div className="venue">
                <span>
                  <CalendarDays /> Saturday, November 14, 2026
                </span>
                <span>
                  <MapPin /> Eden Prairie High School
                </span>
              </div>
            </div>
            <div className="court-art" aria-hidden="true">
              <div className="attack left" />
              <div className="net" />
              <div className="attack right" />
            </div>
          </div>
        </div>
        <div className="shell board">
          <Suspense fallback={<p role="status">Loading schedule…</p>}>
            <Board {...props} />
          </Suspense>
        </div>
      </main>
    </>
  );
}
