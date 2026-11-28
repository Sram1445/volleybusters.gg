"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  divisions,
  venueTime,
  type Division,
  type Fixture,
  type SetScore,
  type Snapshot,
} from "../../lib/schedule";
import type { Confirmation } from "../../lib/staff";
import { BracketPublisher } from "./bracket-publisher";

type Role = "referee" | "admin" | null;
type Draft = {
  fixture: string;
  requestId: string;
  teamA: string;
  teamB: string;
  sets: SetScore[];
  expected?: number;
  reason?: string;
};

function ScoreFields({ fixture }: { fixture: Fixture }) {
  const previous =
    fixture.score?.sets ?? (fixture.score ? [fixture.score] : []);
  const league = fixture.round === "League";
  const [setCount, setSetCount] = useState(previous.length || (league ? 1 : 2));
  return (
    <>
      {!league && (
        <label>
          Sets played
          <select
            value={setCount}
            onChange={(event) => setSetCount(Number(event.target.value))}
          >
            <option value={2}>Two sets</option>
            <option value={3}>Three sets</option>
          </select>
        </label>
      )}
      {Array.from({ length: setCount }, (_, index) => (
        <fieldset className="staff-set" key={index}>
          <legend>Set {index + 1}</legend>
          <label>
            {fixture.side_a}
            <input
              name={"a" + index}
              type="number"
              inputMode="numeric"
              min="0"
              max={league ? 27 : 32767}
              defaultValue={previous[index]?.a}
              required
            />
          </label>
          <label>
            {fixture.side_b}
            <input
              name={"b" + index}
              type="number"
              inputMode="numeric"
              min="0"
              max={league ? 27 : 32767}
              defaultValue={previous[index]?.b}
              required
            />
          </label>
        </fieldset>
      ))}
      {fixture.score && (
        <label>
          Reason for correction
          <input name="reason" required maxLength={500} />
        </label>
      )}
      <button>{fixture.score ? "Review correction" : "Review score"}</button>
    </>
  );
}

export function StaffDesk() {
  const [role, setRole] = useState<Role>();
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [division, setDivision] = useState<Division>("Silver");
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [fixtureKey, setFixtureKey] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [reload, setReload] = useState(0);
  const fixture = snapshot?.fixtures.find((match) => match.key === fixtureKey);

  async function session() {
    const response = await fetch("/api/staff/session", { cache: "no-store" });
    const data = await response.json();
    setRole(data.role ?? null);
    if (!response.ok) setMessage(data.error);
  }

  useEffect(() => {
    void session().catch(() => {
      setRole(null);
      setMessage("Staff sign-in is unavailable.");
    });
  }, []);

  useEffect(() => {
    if (!role) return;
    const query = new AbortController();
    void fetch("/api/staff/board/" + division, {
      signal: query.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (response.status === 401) {
          if (!query.signal.aborted) setRole(null);
          return;
        }
        if (!response.ok) throw new Error();
        const data: Snapshot = await response.json();
        if (!query.signal.aborted)
          setSnapshot((current) =>
            current?.division === division && current.revision > data.revision
              ? current
              : data,
          );
      })
      .catch(() => {
        if (!query.signal.aborted)
          setMessage("Schedule unavailable. Reload to try again.");
      });
    return () => query.abort();
  }, [division, role, reload]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/staff/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          login: form.get("login"),
          password: form.get("password"),
        }),
      });
      if (!response.ok)
        setMessage((await response.json()).error || "Sign-in failed.");
      else await session();
    } catch {
      setMessage("Staff sign-in is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      const response = await fetch("/api/staff/session", { method: "DELETE" });
      if (!response.ok) throw new Error();
      window.location.replace("/");
    } catch {
      setMessage("Sign-out failed. Try again.");
      setBusy(false);
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fixture || (fixture.score && role !== "admin")) return;
    const form = new FormData(event.currentTarget);
    const sets = Array.from({ length: 3 }, (_, index) => ({
      a: form.get("a" + index),
      b: form.get("b" + index),
    }))
      .filter((set) => set.a !== null && set.b !== null)
      .map((set) => ({ a: Number(set.a), b: Number(set.b) }));
    setMessage("");
    setSaved("");
    setDraft({
      fixture: fixture.key,
      requestId: crypto.randomUUID(),
      teamA: fixture.side_a,
      teamB: fixture.side_b,
      sets,
      expected: fixture.score?.revision,
      reason: String(form.get("reason") ?? "").trim(),
    });
  }

  async function confirm() {
    if (!draft || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/staff/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const result: Confirmation = await response.json();
      if (response.status === 401) {
        setRole(null);
        setDraft(undefined);
      }
      if (result.score && response.ok && result.division) {
        if (role === "referee") {
          window.location.replace(
            `/staff/confirmation/${result.division}/${draft.fixture}`,
          );
          return;
        }
        setSnapshot(
          (current) =>
            current && {
              ...current,
              revision: result.revision ?? current.revision,
              fixtures: current.fixtures.map((match) =>
                match.key === draft.fixture
                  ? { ...match, score: result.score }
                  : match,
              ),
            },
        );
        setSaved(
          draft.expected === undefined
            ? "Score confirmed and locked."
            : "Correction saved.",
        );
        setDraft(undefined);
        setReload((value) => value + 1);
      } else {
        setMessage(result.error || "Confirmation failed. Try again.");
        if (response.status === 409) {
          setDraft(undefined);
          setReload((value) => value + 1);
        }
      }
    } catch {
      setMessage("Connection interrupted. Retry this confirmation.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="staff-panel">
      {message && <p role="alert">{message}</p>}
      {saved && <p role="status">{saved}</p>}
      {role === undefined && <p role="status">Checking staff session…</p>}
      {role === null && (
        <form onSubmit={login} className="staff-form">
          <label>
            Username or admin email
            <input name="login" autoComplete="username" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <button disabled={busy}>Sign in</button>
        </form>
      )}
      {role && (
        <>
          <div className="staff-actions">
            <p>Signed in as {role}</p>
            <button disabled={busy} onClick={logout}>
              Sign out
            </button>
          </div>
          <section className="staff-form" aria-label="Match score entry">
            <label>
              Division
              <select
                value={division}
                disabled={busy || !!draft}
                onChange={(event) => {
                  setDivision(event.target.value as Division);
                  setSnapshot(undefined);
                  setFixtureKey("");
                  setMessage("");
                  setSaved("");
                }}
              >
                {divisions.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Match
              <select
                value={fixtureKey}
                disabled={busy || !!draft || !snapshot}
                onChange={(event) => {
                  setFixtureKey(event.target.value);
                  setMessage("");
                  setSaved("");
                }}
              >
                <option value="">Choose a match</option>
                {snapshot?.fixtures.map((match) => (
                  <option
                    key={match.key}
                    value={match.key}
                    disabled={
                      !match.score && match.round !== "League" && !match.ready
                    }
                  >
                    {venueTime(match.start)} · Court {match.court} ·{" "}
                    {match.side_a} vs {match.side_b}
                    {match.score ? " (confirmed)" : ""}
                  </option>
                ))}
              </select>
            </label>
            {fixture?.score && (
              <p>
                <strong>Official score</strong> {fixture.score.a}–
                {fixture.score.b} · {fixture.score.winner} won
              </p>
            )}
            {fixture && (!fixture.score || role === "admin") && (
              <form
                key={fixture.key + ":" + fixture.score?.revision}
                onSubmit={review}
                className="staff-form"
                hidden={!!draft}
              >
                <ScoreFields fixture={fixture} />
              </form>
            )}
            {draft && (
              <div className="staff-form">
                <h2>
                  {draft.expected === undefined
                    ? "Review final score"
                    : "Review score correction"}
                </h2>
                <p>
                  {draft.teamA} vs {draft.teamB}
                </p>
                <ol>
                  {draft.sets.map((set, index) => (
                    <li key={index}>
                      {set.a}–{set.b}
                    </li>
                  ))}
                </ol>
                {draft.reason && <p>Reason · {draft.reason}</p>}
                <p>Confirm the result with both captains.</p>
                <div className="staff-actions">
                  <button disabled={busy} onClick={confirm}>
                    {draft.expected === undefined
                      ? "Confirm and lock"
                      : "Save correction"}
                  </button>
                  <button disabled={busy} onClick={() => setDraft(undefined)}>
                    Edit score
                  </button>
                </div>
              </div>
            )}
          </section>
          {role === "admin" && snapshot && !draft && (
            <BracketPublisher
              key={division}
              snapshot={snapshot}
              published={() => setReload((value) => value + 1)}
            />
          )}
        </>
      )}
    </div>
  );
}
