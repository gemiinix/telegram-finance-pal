import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TrendingUp, TrendingDown, DollarSign, Loader2 } from "lucide-react";
import { formatCurrency } from "@/lib/mock-data";
import { useCashFlowProjection, type ProjectionPoint } from "@/hooks/useCashFlowProjection";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";

interface ProjectionCardProps {
  label: string;
  value: number;
  subtitle: string;
}

const ProjectionCard = ({ label, value, subtitle }: ProjectionCardProps) => {
  const isPositive = value >= 0;
  const Icon = isPositive ? TrendingUp : TrendingDown;
  const tone = isPositive ? "success" : "warning";

  return (
    <Card className="p-5 shadow-soft border-border">
      <div className="flex items-start justify-between mb-3">
        <div
          className={`w-10 h-10 rounded-full ${
            tone === "success" ? "bg-success-soft" : "bg-warning-soft"
          } flex items-center justify-center`}
        >
          <Icon
            className={`w-5 h-5 ${
              tone === "success" ? "text-success" : "text-warning"
            }`}
          />
        </div>
        <Badge variant="secondary" className="font-medium text-xs">
          {subtitle}
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground font-medium">{label}</p>
      <p
        className={`font-display text-2xl font-bold mt-1 ${
          isPositive ? "text-success" : "text-destructive"
        }`}
      >
        {formatCurrency(value)}
      </p>
    </Card>
  );
};

/**
 * Custom tooltip for the chart
 */
const ChartTooltip = ({ active, payload }: any) => {
  if (!active || !payload || payload.length === 0) return null;
  const point: ProjectionPoint = payload[0].payload;
  const dateFormatted = new Date(point.date + "T12:00:00").toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="bg-background border border-border rounded-xl px-4 py-3 shadow-elevated">
      <p className="text-xs text-muted-foreground mb-1">{dateFormatted}</p>
      <p
        className={`text-sm font-bold ${
          point.balance >= 0 ? "text-success" : "text-destructive"
        }`}
      >
        {formatCurrency(point.balance)}
      </p>
    </div>
  );
};

/**
 * Format Y axis tick values as abbreviated currency
 */
const formatYAxis = (value: number): string => {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(0)}k`;
  return value.toFixed(0);
};

/**
 * CashFlowProjection component
 * Renders projection cards and a line chart for 90-day cash flow forecast.
 */
export default function CashFlowProjection() {
  const { currentBalance, projections, chartData, loading, error } =
    useCashFlowProjection();

  if (loading) {
    return (
      <Card className="p-6 shadow-soft border-border">
        <div className="flex items-center gap-3">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
          <span className="text-sm text-muted-foreground">
            Calculando projeção de fluxo de caixa...
          </span>
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="p-6 shadow-soft border-border">
        <p className="text-sm text-destructive">{error}</p>
      </Card>
    );
  }

  // For X-axis: show a tick roughly every 15 days
  const xTicks = [0, 15, 30, 45, 60, 75, 90];

  // Determine the min value for chart to color the area if negative
  const minBalance = Math.min(...chartData.map((p) => p.balance));
  const lineColor = minBalance < 0 ? "#ef4444" : "#22c55e";

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-2">
        <div className="w-9 h-9 rounded-full bg-primary-soft flex items-center justify-center">
          <DollarSign className="w-4 h-4 text-primary" />
        </div>
        <div>
          <h3 className="font-display font-bold">Fluxo de Caixa Projetado</h3>
          <p className="text-xs text-muted-foreground">
            Projeção para os próximos 90 dias
          </p>
        </div>
      </div>

      {/* Projection cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ProjectionCard
          label="Saldo atual"
          value={currentBalance}
          subtitle="Hoje"
        />
        <ProjectionCard
          label="Projeção 30 dias"
          value={projections.days30}
          subtitle="30 dias"
        />
        <ProjectionCard
          label="Projeção 60 dias"
          value={projections.days60}
          subtitle="60 dias"
        />
        <ProjectionCard
          label="Projeção 90 dias"
          value={projections.days90}
          subtitle="90 dias"
        />
      </div>

      {/* Chart */}
      <Card className="p-6 shadow-soft border-border">
        <h4 className="font-display font-bold mb-1">Evolução do saldo</h4>
        <p className="text-xs text-muted-foreground mb-4">
          Saldo projetado ao longo dos próximos 90 dias
        </p>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart
            data={chartData}
            margin={{ top: 5, right: 10, left: 10, bottom: 5 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(220, 18%, 90%)" />
            <XAxis
              dataKey="day"
              ticks={xTicks}
              tickFormatter={(d: number) => {
                if (d === 0) return "Hoje";
                return `${d}d`;
              }}
              tick={{ fontSize: 11 }}
              stroke="hsl(220, 10%, 60%)"
            />
            <YAxis
              tickFormatter={formatYAxis}
              tick={{ fontSize: 11 }}
              stroke="hsl(220, 10%, 60%)"
              width={50}
            />
            <RechartsTooltip content={<ChartTooltip />} />
            {minBalance < 0 && (
              <ReferenceLine
                y={0}
                stroke="#94a3b8"
                strokeDasharray="4 4"
                label={{ value: "Zero", position: "right", fontSize: 10 }}
              />
            )}
            <Line
              type="monotone"
              dataKey="balance"
              stroke={lineColor}
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 5, strokeWidth: 2 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </Card>
    </div>
  );
}
