import { TRAJECTORY_TABLE_COLUMNS, type TrajectoryTableRow } from "@/lib/trajectory2";

const fmt = (v: number | null) =>
  v === null ? "–" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** TP and BOD for years 0 to 10: no intervention, budget-limited and target-led. */
export default function TrajectoryTable({ rows }: { rows: TrajectoryTableRow[] }) {
  return (
    <section className="rounded-2xl border border-slate-200 text-xs">
      <h3 className="px-3 py-2.5 text-sm font-semibold text-slate-800">Yearly comparison</h3>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Yearly comparison table">
        <table className="w-full min-w-[560px] tabular-nums">
          <thead>
            <tr className="border-y border-slate-100 align-bottom text-slate-500">
              <th scope="col" className="sticky left-0 bg-white px-3 py-1.5 text-left font-medium">Year</th>
              {TRAJECTORY_TABLE_COLUMNS.map(({ key, label }) => (
                <th key={key} scope="col" className="px-3 py-1.5 text-right font-medium">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.year} className="border-b border-slate-50 last:border-0">
                <th scope="row" className="sticky left-0 bg-white px-3 py-1 text-left font-normal text-slate-700">{row.year}</th>
                {TRAJECTORY_TABLE_COLUMNS.map(({ key }) => (
                  <td key={key} className="px-3 py-1 text-right">{fmt(row[key])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
