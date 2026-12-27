import { describeEvent } from "@/lib/format";

export function Activity({ events }: { events: { kind: string; status: string; at: number }[] }) {
  if (events.length === 0) return null;
  return (
    <ul className="activity">
      {events.map((e, i) => (
        <li key={i} className={e.status === "failed" ? "failed" : undefined}>
          {describeEvent(e)}
        </li>
      ))}
    </ul>
  );
}
