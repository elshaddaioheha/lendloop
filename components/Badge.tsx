export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "good" | "warn" | "bad"; children: React.ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
