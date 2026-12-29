'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import { Pie, PieChart, Cell } from 'recharts';

interface AppointmentStatusChartProps {
  data: Array<{
    status: string;
    count: number;
  }>;
  loading?: boolean;
}

const COLORS: Record<string, string> = {
  confirmed: '#3E9C8C',
  pending: '#eab308',
  completed: '#22c55e',
  cancelled: '#ef4444',
  no_show: '#6b7280',
  missed: '#6b7280', // Alias for no_show
};

const chartConfig = {
  count: {
    label: 'Count',
  },
};

function formatStatusLabel(status: string): string {
  // Handle special cases
  if (status === 'no_show') return 'Missed';
  if (status === 'missed') return 'Missed';
  
  return status
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function AppointmentStatusChart({ data, loading = false }: AppointmentStatusChartProps) {
  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Appointment Status</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-[300px] flex items-center justify-center">
            <div className="text-slate-500">Loading...</div>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (data.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Appointment Status</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-[300px] flex items-center justify-center">
            <div className="text-slate-500">No data available</div>
          </div>
        </CardContent>
      </Card>
    );
  }

  const chartData = data.map((item) => ({
    ...item,
    name: formatStatusLabel(item.status),
    fill: COLORS[item.status as keyof typeof COLORS] || '#64748b',
  }));

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle className="text-base sm:text-lg">Appointment Status Distribution</CardTitle>
        <p className="text-sm text-slate-500">Current status breakdown</p>
      </CardHeader>
      <CardContent className="overflow-hidden">
        <ChartContainer
          config={chartConfig}
          className="h-[220px] sm:h-[260px] w-full aspect-auto"
        >
          <PieChart>
            <Pie
              data={chartData}
              cx="50%"
              cy="50%"
              labelLine={false}
              label={({ percent }) => `${(percent * 100).toFixed(0)}%`}
              outerRadius={85}
              fill="#8884d8"
              dataKey="count"
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
            </Pie>
            <ChartTooltip content={<ChartTooltipContent />} />
          </PieChart>
        </ChartContainer>
        <div className="flex flex-wrap gap-2 sm:gap-4 justify-center">
          {chartData.map((item) => (
            <div key={item.status} className="flex items-center gap-1.5 sm:gap-2">
              <div
                className="h-3 w-3 rounded-full flex-shrink-0"
                style={{ backgroundColor: item.fill }}
              />
              <span className="text-xs sm:text-sm text-slate-600 whitespace-nowrap">
                {item.name}: {item.count}
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

