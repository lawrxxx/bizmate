import { cn } from "@/lib/utils";

export function Table({ head, rows, empty, right = [] }: { head: string[]; rows: { key: string; cells: React.ReactNode[] }[]; empty: string; right?: number[] }) {
  if (!rows.length) return <p className="sheet p-5 text-pencil">{empty}</p>;
  return (
    <div className="sheet overflow-x-auto">
      <table className="w-full text-left text-[0.9375rem]">
        <thead className="border-b border-rule text-pencil"><tr>{head.map((h, i) => <th key={h} scope="col" className={cn("px-4 py-2.5 font-semibold whitespace-nowrap", right.includes(i) && "text-right")}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className="border-b border-hair align-top last:border-0">{r.cells.map((c, i) => <td key={i} className={cn("num px-4 py-2.5", right.includes(i) && "text-right")}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
export function Stat({ label, value, alert }: { label: string; value: React.ReactNode; alert?: boolean }) {
  return <div className={cn("sheet px-5 py-4", alert && "sheet-pink")}><dt className="text-pencil">{label}</dt><dd className="num text-2xl font-bold">{value}</dd></div>;
}
