'use client';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  PlusCircle,
  TrendingUp,
  CreditCard,
  PiggyBank,
  DollarSign,
} from 'lucide-react';

export function QuickActions() {
  const actions = [
    {
      title: 'Cargar Gastos',
      description: 'Registra un nuevo gasto',
      icon: PlusCircle,
      href: '#expenses',
    },
    {
      title: 'Cargar Ingresos',
      description: 'Registra un nuevo ingreso',
      icon: TrendingUp,
      href: '#expenses',
    },
    {
      title: 'Gastos con Tarjeta',
      description: 'Registra compras en cuotas',
      icon: CreditCard,
      href: '#credit',
    },
    {
      title: 'Metas de Ahorros',
      description: 'Planifica y ahorra para gastos futuros',
      icon: PiggyBank,
      href: '#plans',
    },
    {
      title: 'Ver Dashboard',
      description: 'Resumen completo de tus finanzas',
      icon: DollarSign,
      href: '#dashboard',
    },
  ];

  return (
    <div className='space-y-4 lg:space-y-6'>
      <Card>
        <CardHeader>
          <CardTitle>Acciones Rápidas</CardTitle>
          <CardDescription>
            Accede rápidamente a las funciones más utilizadas
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className='grid grid-cols-3 gap-2 sm:grid-cols-5'>
            {actions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.title}
                  type='button'
                  className='group flex min-h-11 min-w-0 flex-col items-center gap-2 rounded-md px-1 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                  onClick={() => {
                    const tabTrigger = document.querySelector(
                      `[value="${action.href.slice(1)}"]`
                    ) as HTMLElement;
                    if (tabTrigger) {
                      tabTrigger.click();
                    }
                  }}
                >
                  <span className='flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground sm:h-14 sm:w-14'>
                    <Icon className='h-6 w-6' aria-hidden='true' />
                  </span>
                  <span className='text-label text-foreground'>{action.title}</span>
                  <span className='text-label-sm text-muted-foreground'>
                    {action.description}
                  </span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className='grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4'>
        <Card>
          <CardContent className='flex flex-col gap-1 p-4 sm:p-5'>
            <p className='text-label text-muted-foreground'>Balance del Mes</p>
            <p className='text-headline tabular-nums text-success'>+$45,230</p>
            <p className='text-label text-subtle'>Ingresos menos gastos</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className='flex flex-col gap-1 p-4 sm:p-5'>
            <p className='text-label text-muted-foreground'>Gastos Pendientes</p>
            <p className='text-headline tabular-nums text-foreground'>$12,400</p>
            <p className='text-label text-subtle'>Próximas cuotas</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className='flex flex-col gap-1 p-4 sm:p-5'>
            <p className='text-label text-muted-foreground'>Meta de Ahorro</p>
            <p className='text-headline tabular-nums text-foreground'>42%</p>
            <p className='text-label text-subtle'>Progreso general</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className='flex flex-col gap-1 p-4 sm:p-5'>
            <p className='text-label text-muted-foreground'>Categoría Top</p>
            <p className='break-words text-headline text-foreground'>Alimentación</p>
            <p className='text-label text-subtle'>Mayor gasto del mes</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
