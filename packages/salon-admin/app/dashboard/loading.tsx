export default function DashboardLoading() {
  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="h-8 w-48 rounded bg-slate-200 animate-pulse" />
      <div className="h-4 w-72 rounded bg-slate-100 animate-pulse" />
      <div className="h-64 rounded-xl border border-slate-200 bg-white" />
    </div>
  );
}
