'use client';

import { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BarChart3, ShoppingBag, TrendingUp, Receipt } from 'lucide-react';
import type { Ticket, TicketItem } from '@/types/database';
import { Loader } from '@/components/loader';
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
} from 'recharts';
import * as smartpocketApi from '@/lib/smartpocket-api';
import { useAuth } from '@/contexts/auth-context';

// Chart tokens resolve to the SmartPocket purple scale in light and dark mode
const COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
  'hsl(var(--chart-6))',
  'hsl(var(--chart-7))',
  'hsl(var(--chart-8))',
  'hsl(var(--chart-9))',
  'hsl(var(--chart-10))',
];

const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: 'hsl(var(--popover))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 12,
  fontSize: 12,
};

const TOOLTIP_TEXT_STYLE = { color: 'hsl(var(--popover-foreground))' };

interface TicketItemWithTicket extends TicketItem {
  tickets: { ticket_date: string; store_name: string };
}

interface ShoppingDashboardProps {
  tickets: Ticket[];
}

export function ShoppingDashboard({ tickets }: ShoppingDashboardProps) {
  const { user } = useAuth();
  const [allItems, setAllItems] = useState<TicketItemWithTicket[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadItems = async () => {
      if (!user) return;
      try {
        setLoading(true);
        const items = await smartpocketApi.getAllTicketItems(user.id);
        setAllItems((items || []) as TicketItemWithTicket[]);
      } catch {
        // Silently handle - dashboard will show empty state
      } finally {
        setLoading(false);
      }
    };
    loadItems();
  }, [user]);

  // Top stores by spending
  const topStores = useMemo(() => {
    const storeMap = new Map<string, { visits: number; totalSpent: number }>();
    for (const ticket of tickets) {
      const name = ticket.store_name.trim();
      const existing = storeMap.get(name) || { visits: 0, totalSpent: 0 };
      storeMap.set(name, {
        visits: existing.visits + 1,
        totalSpent: existing.totalSpent + ticket.total_amount,
      });
    }
    return Array.from(storeMap.entries())
      .map(([name, data]) => {
        const truncated = name.length > 18 ? name.slice(0, 16) + '\u2026' : name;
        const avgSpent = Math.round((data.totalSpent / data.visits) * 100) / 100;
        return { name: truncated, fullName: name, ...data, avgSpent };
      })
      .sort((a, b) => b.avgSpent - a.avgSpent)
      .slice(0, 10);
  }, [tickets]);

  // Spending by category
  const { categorySpending, categoryTotal } = useMemo(() => {
    const categories = new Map<string, number>();
    for (const item of allItems) {
      const cat = item.category || 'Otros';
      categories.set(cat, (categories.get(cat) || 0) + item.total_price);
    }
    const spending = Array.from(categories.entries())
      .map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }))
      .sort((a, b) => b.value - a.value);
    const total = spending.reduce((sum, c) => sum + c.value, 0);
    return { categorySpending: spending, categoryTotal: total };
  }, [allItems]);

  // Average ticket amount
  const avgTicketAmount = useMemo(() => {
    if (tickets.length === 0) return 0;
    const total = tickets.reduce((sum, t) => sum + t.total_amount, 0);
    return Math.round((total / tickets.length) * 100) / 100;
  }, [tickets]);

  // Shopping frequency (avg days between tickets)
  const shoppingFrequency = useMemo(() => {
    if (tickets.length < 2) return 0;
    let minTime = Infinity;
    let maxTime = -Infinity;
    for (const t of tickets) {
      const time = new Date(t.ticket_date).getTime();
      if (time < minTime) minTime = time;
      if (time > maxTime) maxTime = time;
    }
    const totalDays = (maxTime - minTime) / (1000 * 60 * 60 * 24);
    return Math.round(totalDays / (tickets.length - 1));
  }, [tickets]);

  // Monthly comparison (current month vs same month last year)
  const monthlyComparison = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    let currentMonthTotal = 0;
    let lastYearMonthTotal = 0;

    for (const ticket of tickets) {
      const ticketDate = new Date(ticket.ticket_date);
      if (ticketDate.getMonth() === currentMonth && ticketDate.getFullYear() === currentYear) {
        currentMonthTotal += ticket.total_amount;
      }
      if (ticketDate.getMonth() === currentMonth && ticketDate.getFullYear() === currentYear - 1) {
        lastYearMonthTotal += ticket.total_amount;
      }
    }

    return [
      { name: 'Año pasado', total: Math.round(lastYearMonthTotal * 100) / 100 },
      { name: 'Este mes', total: Math.round(currentMonthTotal * 100) / 100 },
    ];
  }, [tickets]);

  if (loading) {
    return <Loader />;
  }

  if (tickets.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center sm:py-12">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <BarChart3 className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
          </div>
          <p className="max-w-xs text-sm text-muted-foreground">
            Escanea tickets para ver tu dashboard de compras inteligente.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary">
                <Receipt className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-label text-muted-foreground">Total Tickets</p>
                <p className="break-words text-headline-sm text-foreground tabular-nums">{tickets.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary">
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-label text-muted-foreground">Productos</p>
                <p className="break-words text-headline-sm text-foreground tabular-nums">{allItems.length}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary">
                <TrendingUp className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-label text-muted-foreground">Promedio/Ticket</p>
                <p className="break-words text-headline-sm text-foreground tabular-nums">
                  ${avgTicketAmount.toLocaleString('es-AR')}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-label text-muted-foreground">Frecuencia</p>
                <p className="break-words text-headline-sm text-foreground tabular-nums">
                  {shoppingFrequency > 0 ? `Cada ${shoppingFrequency} días` : '-'}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Top Stores */}
        {topStores.length > 0 && (
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Top Tiendas</CardTitle>
              <CardDescription>Promedio de gasto por visita</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topStores} layout="vertical" margin={{ left: 0, right: 20, top: 5, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis
                      type="number"
                      stroke="hsl(var(--border))"
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={120}
                      stroke="hsl(var(--border))"
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                    />
                    <Tooltip
                      cursor={{ fill: 'hsl(var(--muted))' }}
                      contentStyle={TOOLTIP_CONTENT_STYLE}
                      labelStyle={TOOLTIP_TEXT_STYLE}
                      itemStyle={TOOLTIP_TEXT_STYLE}
                      formatter={(value: number) => [
                        `$${value.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`,
                        'Promedio por visita',
                      ]}
                      labelFormatter={(label: string) => {
                        const store = topStores.find(s => s.name === label);
                        return store ? `${store.fullName} (${store.visits} visitas)` : label;
                      }}
                    />
                    <Bar dataKey="avgSpent" fill="hsl(var(--chart-1))" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Category Spending */}
        {categorySpending.length > 0 && (
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Gasto por Categoría</CardTitle>
              <CardDescription>Distribución de gasto en productos</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-80">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categorySpending}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="45%"
                      outerRadius={70}
                      innerRadius={30}
                      label={({ name, percent }) => {
                        const pct = percent * 100;
                        if (pct < 8) return '';
                        return `${name} ${pct.toFixed(0)}%`;
                      }}
                      labelLine={false}
                      stroke="hsl(var(--card))"
                    >
                      {categorySpending.map((_entry, index) => (
                        <Cell key={index} fill={COLORS[index % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={TOOLTIP_CONTENT_STYLE}
                      labelStyle={TOOLTIP_TEXT_STYLE}
                      itemStyle={TOOLTIP_TEXT_STYLE}
                      formatter={(value: number) => [
                        `$${value.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`,
                        'Gasto',
                      ]}
                    />
                    <Legend
                      layout="horizontal"
                      verticalAlign="bottom"
                      align="center"
                      wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
                      formatter={(value: string) => {
                        const item = categorySpending.find(c => c.name === value);
                        const pct = item && categoryTotal > 0 ? ((item.value / categoryTotal) * 100).toFixed(0) : '0';
                        return `${value} (${pct}%)`;
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Monthly Comparison */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Comparativa Mensual</CardTitle>
            <CardDescription>Gasto del mes actual vs mismo mes del año pasado</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4 sm:gap-6">
              {monthlyComparison.map((item) => {
                const isCurrentMonth = item.name === 'Este mes';
                return (
                  <div key={item.name} className="min-w-0 space-y-2 text-center">
                    <p className="text-label text-muted-foreground">{item.name}</p>
                    <p className="break-words text-headline-sm text-foreground tabular-nums sm:text-headline">
                      ${item.total.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </p>
                    {isCurrentMonth && monthlyComparison[0].total > 0 && (
                      <Badge
                        variant={
                          item.total > monthlyComparison[0].total
                            ? 'destructive'
                            : 'success'
                        }
                      >
                        {item.total > monthlyComparison[0].total ? '+' : ''}
                        {(((item.total - monthlyComparison[0].total) / monthlyComparison[0].total) * 100).toFixed(0)}%
                      </Badge>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
