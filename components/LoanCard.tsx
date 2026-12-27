import type { ReactNode } from "react";
import { STATUS_LABELS } from "@/lib/format";
import { Badge } from "./Badge";
import { Activity } from "./Activity";

export type LoanView = {
  _id: string;
  toolName: string;
  otherName: string;
  startDate: string;
  endDate: string;
  status: string;
  overdue: boolean;
  activity: { kind: string; status: string; at: number }[];
};

const TONE: Record<string, "neutral" | "good" | "warn" | "bad"> = {
  pending: "neutral",
  approved: "good",
  declined: "bad",
  cancelled: "neutral",
  returned: "neutral",
};

export function LoanCard({ loan, otherLabel, actions }: { loan: LoanView; otherLabel: string; actions?: ReactNode }) {
  return (
    <li className="card">
      <div className="row between">
        <div>
          <strong>{loan.toolName}</strong> <Badge tone={TONE[loan.status]}>{STATUS_LABELS[loan.status]}</Badge>
          {loan.overdue && <> <Badge tone="bad">Overdue</Badge></>}
          <p className="muted">
            {loan.startDate} to {loan.endDate} · {otherLabel} {loan.otherName}
          </p>
          <Activity events={loan.activity} />
        </div>
        {actions && <div className="row">{actions}</div>}
      </div>
    </li>
  );
}
