import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  dashboardApi,
  expensesApi,
  type DashboardSummary,
  type MonthlySummary,
  type CategoryBreakdown,
  type PaymentBreakdown,
  type BillingCycleOut,
} from "@/api/api";
import { cn, formatCurrency, categoryColorById } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import {
  TrendingUp,
  Wallet,
  PiggyBank,
  CalendarRange,
  TrendingDown,
  Sparkles,
  FileDown,
} from "lucide-react";
import { pdf } from "@react-pdf/renderer";
import { CycleStatementPDF } from "@/components/pdf/CycleStatementPDF";
import { useAuthStore } from "@/store/authStore";

const PIE_COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#06b6d4",
  "#84cc16",
  "#f97316",
];

// ── Coloured KPI card ─────────────────────────────────────────────────────────

type CardVariant = "red" | "green" | "blue" | "neutral";

interface SummaryCardProps {
  title: string;
  value: string;
  subtitle?: string;
  subtitleValue?: string;
  icon: React.ElementType;
  variant?: CardVariant;
}

const variantStyles: Record<
  CardVariant,
  { card: string; icon: string; value: string }
> = {
  red: {
    card: "bg-red-50 border-red-200 dark:bg-red-950/40 dark:border-red-800",
    icon: "text-red-500 dark:text-red-400",
    value: "text-red-700 dark:text-red-300",
  },
  green: {
    card: "bg-green-50 border-green-200 dark:bg-green-950/40 dark:border-green-800",
    icon: "text-green-500 dark:text-green-400",
    value: "text-green-700 dark:text-green-300",
  },
  blue: {
    card: "bg-blue-50 border-blue-200 dark:bg-blue-950/40 dark:border-blue-800",
    icon: "text-blue-500 dark:text-blue-400",
    value: "text-blue-700 dark:text-blue-300",
  },
  neutral: {
    card: "",
    icon: "text-muted-foreground",
    value: "",
  },
};

function SummaryCard({
  title,
  value,
  subtitle,
  subtitleValue,
  icon: Icon,
  variant = "neutral",
}: SummaryCardProps) {
  const styles = variantStyles[variant];
  return (
    <Card className={styles.card}>
      <CardContent className="pt-6">
        <div className="flex items-start justify-between">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <p className={`mt-1 text-2xl font-bold ${styles.value}`}>{value}</p>
            {subtitle && (
              <p className="mt-1 text-xs text-muted-foreground">
                {subtitle}
                {subtitleValue && (
                  <span className={`ml-1 font-semibold ${styles.value}`}>
                    {subtitleValue}
                  </span>
                )}
              </p>
            )}
          </div>
          <Icon className={`ml-3 h-5 w-5 shrink-0 ${styles.icon}`} />
        </div>
      </CardContent>
    </Card>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  // "YYYY-MM-DD|YYYY-MM-DD" for a specific cycle, 'current' until cycles load
  const [selectedCycle, setSelectedCycle] = useState<string>("current");
  const [appliedCycles, setAppliedCycles] = useState<Set<string>>(new Set());
  const [trendYear, setTrendYear] = useState<number>(new Date().getFullYear());
  const [exporting, setExporting] = useState(false);

  const { user } = useAuthStore();

  const { data: billingCycles = [] } = useQuery<BillingCycleOut[]>({
    queryKey: ["billing-cycles"],
    queryFn: dashboardApi.billingCycles,
  });

  const applyFixed = useMutation({
    mutationFn: dashboardApi.applyFixedExpenses,
  });

  // Once billing cycles load, default to the current cycle and trigger auto-posting
  useEffect(() => {
    if (billingCycles.length > 0) {
      const current = billingCycles.find((c) => c.is_current);
      if (current) {
        const key = `${current.start_date}|${current.end_date}`;
        setSelectedCycle(key);
        // Auto-post fixed expenses for the current cycle (idempotent)
        if (!appliedCycles.has(current.start_date)) {
          applyFixed.mutate(current.start_date);
          setAppliedCycles((prev) => new Set(prev).add(current.start_date));
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billingCycles]);

  // Derive the date window from the selected cycle
  const [cycleStart, cycleEnd] =
    selectedCycle !== "current" && selectedCycle.includes("|")
      ? selectedCycle.split("|")
      : [undefined, undefined];

  const { data: summary } = useQuery<DashboardSummary>({
    queryKey: ["dashboard-summary", cycleStart, cycleEnd],
    queryFn: () => dashboardApi.summary(cycleStart, cycleEnd),
  });

  const { data: trend } = useQuery<MonthlySummary[]>({
    queryKey: ["monthly-trend", trendYear],
    queryFn: () => dashboardApi.monthlyTrend(6, trendYear),
  });

  // Derive available years from billing cycles (unique years of start_date)
  const availableYears = useMemo(() => {
    const years = new Set<number>();
    billingCycles.forEach((c) => {
      years.add(new Date(c.start_date).getFullYear());
    });
    // Always include current year even before cycles load
    years.add(new Date().getFullYear());
    return Array.from(years).sort((a, b) => b - a); // descending
  }, [billingCycles]);

  // Breakdowns follow the same window as the selected cycle
  const { data: catBreakdown } = useQuery<CategoryBreakdown[]>({
    queryKey: ["category-breakdown", cycleStart, cycleEnd],
    queryFn: () => dashboardApi.categoryBreakdown(cycleStart, cycleEnd),
  });

  const { data: payBreakdown } = useQuery<PaymentBreakdown[]>({
    queryKey: ["payment-breakdown", cycleStart, cycleEnd],
    queryFn: () => dashboardApi.paymentBreakdown(cycleStart, cycleEnd),
  });

  // Top-N expenses — fetch up to 50 for the cycle, sort by amount desc client-side
  const [topN, setTopN] = useState<number>(5);
  const [excludeFixed, setExcludeFixed] = useState(false);
  const { data: topExpensesPage } = useQuery({
    queryKey: ["top-expenses", cycleStart, cycleEnd],
    queryFn: () => {
      const start = cycleStart ?? summary?.cycle_start;
      const end = cycleEnd ?? summary?.cycle_end;
      return expensesApi.list({ start_date: start, end_date: end, page_size: 50 });
    },
    enabled: !!summary,
  });
  const topExpenses = useMemo(() => {
    if (!topExpensesPage) return [];
    return [...topExpensesPage.items]
      .filter((e) => !excludeFixed || !e.is_fixed)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, topN);
  }, [topExpensesPage, topN, excludeFixed]);

  const savings = summary?.savings ?? 0;
  const yearlySavings = summary?.yearly_savings ?? 0;
  const savingsVariant: CardVariant = savings >= 0 ? "green" : "red";

  const activeCycle = billingCycles.find(
    (c) => `${c.start_date}|${c.end_date}` === selectedCycle,
  );

  async function exportPDF() {
    if (!summary) return;
    // Prefer the cycle window from the selector; fall back to what the summary returned
    const start = cycleStart ?? summary.cycle_start;
    const end = cycleEnd ?? summary.cycle_end;
    setExporting(true);
    try {
      const expensePage = await expensesApi.list({
        start_date: start,
        end_date: end,
        page_size: 500,
      });
      const cycleLabel = activeCycle?.label ?? `${start} – ${end}`;
      const blob = await pdf(
        <CycleStatementPDF
          userName={user?.name ?? "User"}
          cycleLabel={cycleLabel}
          cycleStart={start}
          cycleEnd={end}
          summary={summary}
          catBreakdown={catBreakdown ?? []}
          payBreakdown={payBreakdown ?? []}
          expenses={expensePage.items}
        />,
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `statement-${start}-${end}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("[Export PDF] failed:", err);
      alert(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Dashboard</h1>
          <p className="text-muted-foreground">Your spending overview</p>
        </div>

        {/* Billing cycle selector + Export PDF */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-3 py-1.5">
            <CalendarRange className="h-4 w-4 shrink-0 text-primary" />
            <Select
              value={selectedCycle}
              onChange={(e) => setSelectedCycle(e.target.value)}
              className="h-7 border-0 bg-transparent py-0 text-sm shadow-none focus:ring-0"
            >
              {billingCycles.map((c) => (
                <option
                  key={`${c.start_date}|${c.end_date}`}
                  value={`${c.start_date}|${c.end_date}`}
                >
                  {c.label}
                  {c.is_current ? " (current)" : ""}
                </option>
              ))}
            </Select>
          </div>
          <Button
            onClick={exportPDF}
            disabled={exporting || !summary}
            size="sm"
            variant="outline"
            className="gap-1.5"
          >
            <FileDown className="h-4 w-4" />
            {exporting ? "Generating…" : "Export PDF"}
          </Button>
        </div>
      </div>

      {/* Active cycle date range sub-label */}
      {activeCycle && (
        <p className="-mt-4 text-xs text-muted-foreground">
          Showing data for&nbsp;
          <strong className="text-foreground">{activeCycle.start_date}</strong>
          &nbsp;→&nbsp;
          <strong className="text-foreground">{activeCycle.end_date}</strong>
        </p>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <SummaryCard
          title="Total Spent"
          value={formatCurrency(summary?.total_spent ?? 0)}
          subtitle={`${summary?.transaction_count ?? 0} transactions`}
          icon={TrendingDown}
          variant="red"
        />
        <SummaryCard
          title="Avg. Per Day"
          value={formatCurrency(summary?.avg_per_day ?? 0)}
          subtitle="this billing cycle"
          icon={TrendingUp}
          variant="red"
        />
        <SummaryCard
          title="Monthly Salary"
          value={formatCurrency(summary?.monthly_salary ?? 0)}
          subtitle={`Fixed: ${formatCurrency(summary?.total_fixed ?? 0)}`}
          icon={Wallet}
          variant="blue"
        />
        <SummaryCard
          title="Net Savings"
          value={formatCurrency(savings)}
          subtitle={savings >= 0 ? "On track 🎉" : "Over budget ⚠️"}
          icon={PiggyBank}
          variant={savingsVariant}
        />
        <SummaryCard
          title="Est. Yearly Savings"
          value={formatCurrency(yearlySavings)}
          subtitle="This cycle ×12 · current:"
          subtitleValue={formatCurrency(savings)}
          icon={Sparkles}
          variant={savingsVariant}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Category Breakdown */}
        <Card>
          <CardHeader>
            <CardTitle>Spend by Category</CardTitle>
          </CardHeader>
          <CardContent>
            {/* Legend — only shown when at least one category has a budget set */}
            {(catBreakdown ?? []).some(c => c.budget_limit > 0) && (
              <div className="mb-4 flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-blue-500" />
                  Under budget
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  Fully spent (100%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-500" />
                  Over budget
                </span>
              </div>
            )}

            <div className="space-y-3">
              {(catBreakdown ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No expenses in this cycle.</p>
              ) : (() => {
                const maxSpend = Math.max(...(catBreakdown ?? []).map(c => c.amount), 1)
                return (catBreakdown ?? []).map((c) => {
                  const hasBudget = c.budget_limit > 0
                  // Raw uncapped pct — bar is clipped by overflow-hidden, so over-budget fills fully
                  const rawPct = hasBudget
                    ? (c.amount / c.budget_limit) * 100
                    : (c.amount / maxSpend) * 100
                  const pct = Math.min(rawPct, 100) // for display width (capped)
                  const fillClass = hasBudget
                    ? rawPct > 100 ? 'bg-red-500'
                      : rawPct >= 100 ? 'bg-emerald-500'
                      : 'bg-blue-500'
                    : 'bg-blue-500'
                  return (
                    <div key={c.category} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium border-0', categoryColorById(c.category_id))}>
                          {c.category}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatCurrency(c.amount)}
                          {hasBudget && (
                            <span className="text-muted-foreground/60"> / {formatCurrency(c.budget_limit)}</span>
                          )}
                          <span className="ml-1.5 font-medium tabular-nums">
                            ({Math.round(rawPct)}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn('h-full rounded-full transition-all', fillClass)}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )
                })
              })()}
            </div>
          </CardContent>
        </Card>

        {/* Payment Breakdown */}
        <Card>
          <CardHeader>
            <CardTitle>Spend by Payment Method</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart
                data={payBreakdown ?? []}
                layout="vertical"
                margin={{ left: 10, right: 20 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  className="stroke-border"
                />
                <XAxis
                  type="number"
                  tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`}
                  tick={{ fontSize: 11 }}
                  stroke="hsl(var(--muted-foreground))"
                />
                <YAxis
                  type="category"
                  dataKey="payment_method"
                  tick={{ fontSize: 12 }}
                  width={120}
                  stroke="hsl(var(--muted-foreground))"
                />
                <Tooltip
                  cursor={false}
                  formatter={(v: number) => [formatCurrency(v), "Amount"]}
                  contentStyle={{
                    background: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: "6px",
                  }}
                  labelStyle={{ color: "hsl(var(--foreground))" }}
                  itemStyle={{ color: "hsl(var(--foreground))" }}
                />
                <Bar dataKey="amount" fill="#f59e0b" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Pie + Top-N side by side */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Category Breakdown (Pie) */}
        <Card>
          <CardHeader>
            <CardTitle>Category Breakdown (Pie)</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={420}>
              <PieChart margin={{ top: 20, right: 40, bottom: 10, left: 40 }}>
                <Pie
                  data={catBreakdown ?? []}
                  dataKey="amount"
                  nameKey="category"
                  cx="50%"
                  cy="45%"
                  outerRadius={120}
                  label={({ name, percent }) =>
                    `${name} ${(percent * 100).toFixed(0)}%`
                  }
                  labelLine={{ strokeWidth: 1 }}
                >
                  {(catBreakdown ?? []).map((_, i) => (
                    <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: number) => [formatCurrency(v), "Amount"]}
                  contentStyle={{
                    background: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: "6px",
                    color: "hsl(var(--foreground))",
                  }}
                  labelStyle={{ color: "hsl(var(--foreground))" }}
                  itemStyle={{ color: "hsl(var(--foreground))" }}
                />
                <Legend
                  verticalAlign="bottom"
                  height={40}
                  wrapperStyle={{ color: "hsl(var(--foreground))", paddingTop: "12px" }}
                />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Top-N Expenses */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <CardTitle>Top Expenses</CardTitle>
              <div className="flex items-center gap-4 text-sm text-muted-foreground">
                {/* Exclude fixed toggle */}
                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={excludeFixed}
                    onChange={(e) => setExcludeFixed(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-border accent-primary"
                  />
                  Exclude fixed
                </label>
                {/* Show N selector */}
                <div className="flex items-center gap-1.5">
                  <span>Show</span>
                  <Select
                    value={String(topN)}
                    onChange={(e) => setTopN(Number(e.target.value))}
                    className="h-7 w-16 border-0 bg-muted/50 py-0 text-sm shadow-none focus:ring-0"
                  >
                    {[5, 10].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </Select>
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {topExpenses.length === 0 ? (
              <p className="text-sm text-muted-foreground">No expenses in this cycle.</p>
            ) : (
              <div className="space-y-0 divide-y divide-border">
                {topExpenses.map((e, idx) => (
                  <div key={e.id} className="flex items-center gap-3 py-2.5">
                    {/* Rank badge */}
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
                      {idx + 1}
                    </span>
                    {/* Category dot */}
                    <span
                      className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium border-0", categoryColorById(e.category_id))}
                    >
                      {e.category_name}
                    </span>
                    {/* Description */}
                    <span className="flex-1 truncate text-sm" title={e.description}>
                      {e.description}
                    </span>
                    {/* Date */}
                    <span className="shrink-0 text-xs text-muted-foreground">{e.date}</span>
                    {/* Amount */}
                    <span className="shrink-0 text-sm font-semibold tabular-nums">
                      {formatCurrency(e.amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Yearly Spending Trend — grouped bar: salary vs expenses */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <CardTitle>Spending Trend</CardTitle>
            <div className="flex items-center gap-4 flex-wrap">
              {/* Year selector */}
              <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-3 py-1.5">
                <CalendarRange className="h-4 w-4 shrink-0 text-primary" />
                <Select
                  value={String(trendYear)}
                  onChange={(e) => setTrendYear(Number(e.target.value))}
                  className="h-7 border-0 bg-transparent py-0 text-sm shadow-none focus:ring-0"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}{y === new Date().getFullYear() ? " (current)" : ""}
                    </option>
                  ))}
                </Select>
              </div>
              {/* Legend */}
              <div className="flex items-center gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-sm bg-blue-500" />
                  Salary
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-sm bg-red-500" />
                  Expenses
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-sm bg-emerald-500" />
                  Savings
                </span>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart
              data={trend ?? []}
              margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
              barCategoryGap="20%"
            >
              <CartesianGrid
                strokeDasharray="3 3"
                className="stroke-border"
                vertical={false}
              />
              <XAxis
                dataKey="month"
                tickFormatter={(v: string) => {
                  const [y, m] = v.split("-");
                  return new Date(Number(y), Number(m) - 1).toLocaleString("en-IN", { month: "short" }) + " '" + y.slice(2);
                }}
                tick={{ fontSize: 12 }}
                stroke="hsl(var(--muted-foreground))"
              />
              <YAxis
                tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`}
                tick={{ fontSize: 12 }}
                stroke="hsl(var(--muted-foreground))"
              />
              <Tooltip
                cursor={false}
                formatter={(v: number, name: string) => [
                  formatCurrency(v),
                  name === "salary"
                    ? "Salary"
                    : name === "total"
                      ? "Expenses"
                      : "Savings",
                ]}
                contentStyle={{
                  background: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "6px",
                }}
                labelStyle={{ color: "hsl(var(--foreground))" }}
                itemStyle={{ color: "hsl(var(--foreground))" }}
              />
              <Bar
                dataKey="salary"
                name="salary"
                fill="#3b82f6"
                radius={[4, 4, 0, 0]}
                maxBarSize={36}
              />
              <Bar
                dataKey="total"
                name="total"
                fill="#ef4444"
                radius={[4, 4, 0, 0]}
                maxBarSize={36}
              />
              <Bar
                dataKey="savings"
                name="savings"
                fill="#10b981"
                radius={[4, 4, 0, 0]}
                maxBarSize={36}
              />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </div>
  );
}
