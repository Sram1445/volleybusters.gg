import Link from "next/link";
import { StaffDesk } from "./staff-desk";

export default function StaffPage() {
  return (
    <main className="shell board">
      <Link href="/">Back to schedule</Link>
      <h1>Staff scoring</h1>
      <StaffDesk />
    </main>
  );
}
