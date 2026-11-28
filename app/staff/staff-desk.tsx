"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  divisions,
  venueTime,
  type Division,
  type Snapshot,
} from "../../lib/schedule";
import type { Confirmation } from "../../lib/staff";

type Role = "referee" | "admin" | null;
type Draft = {
  fixture: string;
  requestId: string;
  teamA: string;
  teamB: string;
  a: number;
  b: number;
};

export function StaffDesk() {
  const router = useRouter();
  const [role, setRole] = useState<Role>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [openingConfirmation, setOpeningConfirmation] = useState(false);
  const [division, setDivision] = useState<Division>("Silver");
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [fixtureKey, setFixtureKey] = useState("");
  const [draft, setDraft] = useState<Draft>();
  const [confirmed, setConfirmed] = useState<Confirmation["score"]>();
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
    if (role !== "referee") return;
    const query = new AbortController();
    void fetch("/api/schedule/" + division, {
      signal: query.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        setSnapshot(await response.json());
      })
      .catch(() => {
        if (!query.signal.aborted)
          setMessage("Schedule unavailable. Reload to try again.");
      });
    return () => query.abort();
  }, [division, role]);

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
      setDraft(undefined);
      setConfirmed(undefined);
      setRole(null);
      setMessage("");
    } catch {
      setMessage("Sign-out failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fixture || fixture.score) return;
    const form = new FormData(event.currentTarget);
    setMessage("");
    setDraft({
      fixture: fixture.key,
      requestId: crypto.randomUUID(),
      teamA: fixture.side_a,
      teamB: fixture.side_b,
      a: Number(form.get("pointsA")),
      b: Number(form.get("pointsB")),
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
      if (response.ok && result.score && result.division) {
        setOpeningConfirmation(true);
        router.replace(
          `/staff/confirmation/${result.division}/${draft.fixture}`,
        );
        return;
      }
      if (response.status === 401) setRole(null);
      if (result.score && response.status === 409) {
        setConfirmed(result.score);
        setSnapshot(
          (current) =>
            current && {
              ...current,
              fixtures: current.fixtures.map((match) =>
                match.key === draft.fixture
                  ? { ...match, score: result.score }
                  : match,
              ),
            },
        );
        setDraft(undefined);
      }
      if (!response.ok)
        setMessage(result.error || "Confirmation failed. Try again.");
    } catch {
      setMessage("Connection interrupted. Retry this confirmation.");
    } finally {
      setBusy(false);
    }
  }

  if (openingConfirmation) {
    return (
      <p className="staff-panel" role="status">
        Opening score confirmation…
      </p>
    );
  }

  return (
    <div className="staff-panel">
      {message && <p role="alert">{message}</p>}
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
        <button disabled={busy} onClick={logout}>
          Sign out
        </button>
      )}
      {role === "admin" && (
        <p>Signed in as an admin. League scores are entered by referees.</p>
      )}
      {role === "referee" && (
        <section className="staff-form" aria-label="League score entry">
          <label>
            Division
            <select
              value={division}
              disabled={busy || !!draft}
              onChange={(event) => {
                setDivision(event.target.value as Division);
                setSnapshot(undefined);
                setFixtureKey("");
                setConfirmed(undefined);
                setMessage("");
              }}
            >
              {divisions.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            League match
            <select
              value={fixtureKey}
              disabled={busy || !!draft || !snapshot}
              onChange={(event) => {
                setFixtureKey(event.target.value);
                setConfirmed(undefined);
                setMessage("");
              }}
            >
              <option value="">Choose a match</option>
              {snapshot?.fixtures
                .filter((match) => match.round === "League")
                .map((match) => (
                  <option key={match.key} value={match.key}>
                    {venueTime(match.start)} · Court {match.court} ·{" "}
                    {match.side_a} vs {match.side_b}
                    {match.score ? " (confirmed)" : ""}
                  </option>
                ))}
            </select>
          </label>
          {(confirmed ?? fixture?.score) && (
            <p role="status">
              <strong>Official score</strong> {(confirmed ?? fixture?.score)?.a}
              –{(confirmed ?? fixture?.score)?.b} ·{" "}
              {(confirmed ?? fixture?.score)?.winner} won
            </p>
          )}
          {fixture && !fixture.score && !confirmed && (
            <form
              key={fixture.key}
              className="staff-form"
              onSubmit={review}
              hidden={!!draft}
            >
              <label>
                {fixture.side_a}
                <input
                  name="pointsA"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="27"
                  required
                />
              </label>
              <label>
                {fixture.side_b}
                <input
                  name="pointsB"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="27"
                  required
                />
              </label>
              <button>Review score</button>
            </form>
          )}
          {draft && (
            <div className="staff-form">
              <h2>Review final score</h2>
              <p>
                {draft.teamA} {draft.a}–{draft.b} {draft.teamB}
              </p>
              <p>
                Confirm with both captains. Confirmation publishes and locks the
                result.
              </p>
              <div className="staff-actions">
                <button disabled={busy} onClick={confirm}>
                  Confirm and lock
                </button>
                <button disabled={busy} onClick={() => setDraft(undefined)}>
                  Edit score
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
