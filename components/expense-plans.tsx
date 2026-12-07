'use client';

import type React from 'react';

import { useEffect, useMemo, useState } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  PlusCircle,
  PiggyBank,
  Calendar,
  Plane,
  Car,
  Home,
  GraduationCap,
  DollarSign,
  Lightbulb,
  Trash2,
} from 'lucide-react';
import { differenceInDays } from 'date-fns';
import type { ExpensePlan, OmitNew } from '@/types/database';
import { CurrencySelect } from '@/components/currency/currency-select';
import { useCurrency } from '@/hooks/use-currency';
import { fetchRate } from '@/lib/exchange-rates/client';
import { roundAmount } from '@/lib/currency/money';
import { cn } from '@/lib/utils';

interface ExpensePlansProps {
  expensePlans: ExpensePlan[];
  onAddPlan: (
    plan: OmitNew<ExpensePlan, 'id' | 'user_id' | 'deleted_at' | 'created_at' | 'updated_at'>
  ) => void;
  /** `depositCurrency` defaults to the plan currency; other currencies are converted at the deposit date. */
  onUpdatePlan: (id: string, amount: number, depositCurrency?: string) => void;
  onDeletePlan: (id: string) => void;
}

const planCategories = [
  { value: 'Viajes', label: 'Viajes', icon: Plane },
  { value: 'Vehículo', label: 'Vehículo', icon: Car },
  { value: 'Hogar', label: 'Hogar', icon: Home },
  { value: 'Educación', label: 'Educación', icon: GraduationCap },
  { value: 'Otros', label: 'Otros', icon: PiggyBank },
];

interface SummaryTileProps {
  label: string;
  value: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}

function SummaryTile({ label, value, className, children }: SummaryTileProps): React.JSX.Element {
  return (
    <Card className={cn('min-w-0 p-4', className)}>
      <p className='text-label text-muted-foreground'>{label}</p>
      <p className='mt-1 break-words text-headline-sm tabular-nums text-foreground lg:text-headline'>{value}</p>
      {children}
    </Card>
  );
}

export function ExpensePlans({ expensePlans, onAddPlan, onUpdatePlan, onDeletePlan }: ExpensePlansProps) {
  const [newPlan, setNewPlan] = useState({
    name: '',
    targetAmount: '',
    currency: null as string | null,
    deadline: '',
    category: '',
  });
  const { baseCurrency, rateType, format: formatCurrency } = useCurrency();
  const [addCurrency, setAddCurrency] = useState<Record<string, string>>({});
  // Current rate plan currency -> base, to show base equivalents (no rate: not shown).
  const [planRates, setPlanRates] = useState<Record<string, number>>({});
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [addAmount, setAddAmount] = useState<Record<string, string>>({});

  const planCurrencies = useMemo(
    () => Array.from(new Set(expensePlans.map((p) => p.currency).filter((c) => c !== baseCurrency))),
    [expensePlans, baseCurrency]
  );

  useEffect(() => {
    let cancelled = false;
    const today = new Date().toISOString().split('T')[0];
    for (const currency of planCurrencies) {
      fetchRate(currency, baseCurrency, today, rateType)
        .then((result) => {
          if (!cancelled) setPlanRates((prev) => ({ ...prev, [currency]: result.rate }));
        })
        .catch(() => {
          // Without a rate the base equivalent is simply not shown.
        });
    }
    return () => {
      cancelled = true;
    };
  }, [planCurrencies, baseCurrency, rateType]);

  const rateToBase = (currency: string): number | null =>
    currency === baseCurrency ? 1 : (planRates[currency] ?? null);

  // Totals are expressed in the base currency at the current rate; plans without a rate are skipped.
  const totalSaved = expensePlans.reduce(
    (sum, plan) => sum + plan.current_amount * (rateToBase(plan.currency) ?? 0),
    0
  );
  const totalTarget = expensePlans.reduce(
    (sum, plan) => sum + plan.target_amount * (rateToBase(plan.currency) ?? 0),
    0
  );
  const overallProgress = totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0;

  const handleAddPlan = (e: React.FormEvent) => {
    e.preventDefault();

    if (
      !newPlan.name ||
      !newPlan.targetAmount ||
      !newPlan.deadline ||
      !newPlan.category
    )
      return;

    onAddPlan({
      name: newPlan.name,
      target_amount: Number.parseFloat(newPlan.targetAmount),
      currency: newPlan.currency ?? baseCurrency,
      current_amount: 0,
      deadline: newPlan.deadline,
      category: newPlan.category,
    });

    setNewPlan({ name: '', targetAmount: '', currency: null, deadline: '', category: '' });
    setIsDialogOpen(false);
  };

  const handleAddMoney = (planId: string) => {
    const amount = Number.parseFloat(addAmount[planId] || '0');
    if (amount > 0) {
      const plan = expensePlans.find((p) => p.id === planId);
      onUpdatePlan(planId, amount, addCurrency[planId] ?? plan?.currency);
      setAddAmount({ ...addAmount, [planId]: '' });
    }
  };

  return (
    <div className='space-y-6'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h2 className='text-headline text-foreground'>Metas de Ahorros</h2>
          <p className='text-sm text-muted-foreground'>
            Planifica y ahorra para gastos futuros importantes
          </p>
        </div>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button className='shrink-0'>
              <PlusCircle className='h-4 w-4' aria-hidden="true" />
              Nuevo Plan
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Crear Nueva Meta de Ahorro</DialogTitle>
              <DialogDescription>
                Planifica un gasto futuro importante como un viaje o compra
                grande
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleAddPlan} className='space-y-4'>
              <div className='space-y-2'>
                <Label htmlFor='plan-name'>Nombre del Plan</Label>
                <Input
                  id='plan-name'
                  placeholder='ej. Vacaciones en Bariloche'
                  value={newPlan.name}
                  onChange={(e) =>
                    setNewPlan({ ...newPlan, name: e.target.value })
                  }
                  required
                />
              </div>
              <div className='space-y-2'>
                <Label htmlFor='plan-category'>Categoría</Label>
                <Select
                  value={newPlan.category}
                  onValueChange={(value) =>
                    setNewPlan({ ...newPlan, category: value })
                  }
                  required
                >
                  <SelectTrigger>
                    <SelectValue placeholder='Selecciona una categoría' />
                  </SelectTrigger>
                  <SelectContent>
                    {planCategories.map((category) => (
                      <SelectItem key={category.value} value={category.value}>
                        <div className='flex items-center gap-2'>
                          <category.icon className='h-4 w-4 text-muted-foreground' />
                          {category.label}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className='space-y-2 min-w-0'>
                <Label htmlFor='plan-amount'>Monto Estimado</Label>
                <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-2'>
                  <NumericInput
                    id='plan-amount'
                    name='plan-amount'
                    placeholder='0.00'
                    value={newPlan.targetAmount}
                    onChange={(e) =>
                      setNewPlan({ ...newPlan, targetAmount: e.target.value })
                    }
                    required
                    min={0}
                    autoComplete='off'
                    className='min-w-0 tabular-nums'
                  />
                  <CurrencySelect
                    id='plan-currency'
                    value={newPlan.currency ?? baseCurrency}
                    onChange={(value) => setNewPlan({ ...newPlan, currency: value })}
                    className='w-[104px]'
                    aria-label='Moneda del plan'
                  />
                </div>
              </div>
              <div className='space-y-2'>
                <Label htmlFor='plan-deadline'>Fecha Objetivo</Label>
                <Input
                  id='plan-deadline'
                  type='date'
                  value={newPlan.deadline}
                  onChange={(e) =>
                    setNewPlan({ ...newPlan, deadline: e.target.value })
                  }
                  required
                />
              </div>
              <Button type='submit' size='lg' className='w-full'>
                Crear Plan
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {expensePlans.length > 0 && (
        <section className='space-y-3'>
          <h3 className='text-headline-sm text-foreground'>Resumen de Planes</h3>
          <div className='grid grid-cols-2 gap-3 lg:grid-cols-3'>
            <SummaryTile label='Total Ahorrado' value={formatCurrency(totalSaved)} />
            <SummaryTile label='Meta Total' value={formatCurrency(totalTarget)} />
            <SummaryTile
              label='Progreso General'
              value={<>{overallProgress.toFixed(1)}%</>}
              className='col-span-2 lg:col-span-1'
            >
              <Progress value={overallProgress} className='mt-3' />
            </SummaryTile>
          </div>
        </section>
      )}

      <div className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
        {expensePlans.map((plan) => {
          const progress = plan.target_amount > 0
            ? (plan.current_amount / plan.target_amount) * 100
            : 0;
          const remaining = plan.target_amount - plan.current_amount;
          const daysLeft = differenceInDays(
            new Date(plan.deadline),
            new Date()
          );
          const categoryInfo =
            planCategories.find((cat) => cat.value === plan.category) ||
            planCategories[4];
          const CategoryIcon = categoryInfo.icon;

          return (
            <Card key={plan.id} className='min-w-0'>
              <CardHeader>
                <div className='flex items-start justify-between gap-3'>
                  <div className='flex min-w-0 items-center gap-3'>
                    <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                      <CategoryIcon className='h-5 w-5' />
                    </div>
                    <div className='min-w-0'>
                      <CardTitle className='truncate'>{plan.name}</CardTitle>
                      <CardDescription className='truncate'>{plan.category}</CardDescription>
                    </div>
                  </div>
                  <Badge variant={progress >= 100 ? 'default' : 'secondary'} className='shrink-0 tabular-nums'>
                    {progress.toFixed(0)}%
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className='space-y-4'>
                <div className='space-y-2'>
                  <div className='flex justify-between gap-3 text-sm tabular-nums'>
                    <span className='font-medium text-foreground'>
                      {formatCurrency(plan.current_amount, plan.currency)}
                    </span>
                    <span className='text-muted-foreground'>
                      {formatCurrency(plan.target_amount, plan.currency)}
                    </span>
                  </div>
                  <Progress value={progress} />
                  {plan.currency !== baseCurrency && rateToBase(plan.currency) !== null && (
                    <div className='text-label text-muted-foreground tabular-nums'>
                      ≈ {formatCurrency(roundAmount(plan.current_amount * (rateToBase(plan.currency) ?? 0)))}{' '}
                      de {formatCurrency(roundAmount(plan.target_amount * (rateToBase(plan.currency) ?? 0)))}
                    </div>
                  )}
                  <div className='flex justify-between gap-3 text-label text-muted-foreground'>
                    <span className='tabular-nums'>Faltan {formatCurrency(remaining, plan.currency)}</span>
                    <span className={cn('flex shrink-0 items-center gap-1', daysLeft <= 0 && 'text-destructive')}>
                      <Calendar className='h-3 w-3' aria-hidden="true" />
                      {daysLeft > 0 ? `${daysLeft}d` : 'Vencido'}
                    </span>
                  </div>
                </div>

                <div className='border-t pt-3'>
                  <div className='text-label text-muted-foreground'>
                    Ahorro mensual sugerido:
                  </div>
                  <div className='text-title tabular-nums text-foreground'>
                    {formatCurrency(
                      daysLeft > 0 ? Math.ceil(remaining / Math.ceil(daysLeft / 30)) : 0,
                      plan.currency
                    )}
                  </div>
                  <div className='text-label text-muted-foreground'>
                    para alcanzar la meta a tiempo
                  </div>
                </div>

                {progress < 100 && (
                  <div className='flex min-w-0 gap-2 border-t pt-3'>
                    <NumericInput
                      placeholder='Agregar monto...'
                      value={addAmount[plan.id] || ''}
                      onChange={(e) =>
                        setAddAmount({ ...addAmount, [plan.id]: e.target.value })
                      }
                      min={0}
                      autoComplete='off'
                      className='min-w-0 tabular-nums'
                    />
                    <CurrencySelect
                      value={addCurrency[plan.id] ?? plan.currency}
                      onChange={(value) => setAddCurrency({ ...addCurrency, [plan.id]: value })}
                      className='w-[96px] shrink-0'
                      aria-label='Moneda del depósito'
                    />
                    <Button
                      className='shrink-0'
                      onClick={() => handleAddMoney(plan.id)}
                      disabled={
                        !addAmount[plan.id] ||
                        Number.parseFloat(addAmount[plan.id]) <= 0
                      }
                    >
                      <DollarSign className='h-4 w-4' aria-hidden="true" />
                    </Button>
                  </div>
                )}

                <Button
                  variant='ghost'
                  className='w-full text-destructive hover:bg-error-container hover:text-error-on-container'
                  onClick={() => onDeletePlan(plan.id)}
                >
                  <Trash2 className='h-4 w-4' aria-hidden="true" />
                  Eliminar Plan
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {expensePlans.length === 0 && (
        <Card>
          <CardContent className='flex flex-col items-center gap-3 py-12 text-center sm:py-12'>
            <div className='flex h-14 w-14 items-center justify-center rounded-full bg-muted'>
              <PiggyBank className='h-7 w-7 text-muted-foreground' aria-hidden="true" />
            </div>
            <h3 className='text-title text-foreground'>
              No tienes metas de ahorros
            </h3>
            <p className='max-w-md text-sm text-muted-foreground'>
              Crea planes para gastos futuros importantes como viajes, compras
              grandes o proyectos especiales
            </p>
            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
              <DialogTrigger asChild>
                <Button size='lg' className='mt-3'>
                  <PlusCircle className='h-5 w-5' aria-hidden="true" />
                  Crear Primer Plan
                </Button>
              </DialogTrigger>
            </Dialog>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className='flex items-center gap-2'>
            <span className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
              <Lightbulb className='h-4 w-4' aria-hidden="true" />
            </span>
            Consejos para tus metas
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className='space-y-3 text-sm text-muted-foreground'>
            <li className='flex items-start gap-2'>
              <span className='text-primary'>•</span>
              Divide el monto total por los meses disponibles para saber
              cuánto ahorrar mensualmente
            </li>
            <li className='flex items-start gap-2'>
              <span className='text-primary'>•</span>
              Considera crear una cuenta de ahorros separada para cada plan
              importante
            </li>
            <li className='flex items-start gap-2'>
              <span className='text-primary'>•</span>
              Revisa y ajusta tus planes regularmente según cambien tus
              prioridades
            </li>
            <li className='flex items-start gap-2'>
              <span className='text-primary'>•</span>
              Celebra cuando alcances tus metas para mantenerte motivado
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
