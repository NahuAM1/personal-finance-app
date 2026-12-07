'use client';

import { useState } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  PlusCircle,
  Zap,
  Hand,
  CheckCircle2,
  Clock,
  Trash2,
  Pencil,
  Receipt,
  Calendar,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useServices } from '@/hooks/use-services';
import { ServiceForm } from '@/components/service-form';
import type { Service } from '@/types/database';
import { sortByPaymentPriority, type ServiceWithStatus } from '@/lib/services';
import type { Database } from '@/types/database';
import { cn } from '@/lib/utils';
import { AmountWithCurrencyInput } from '@/components/currency/amount-with-currency-input';
import { useCurrency } from '@/hooks/use-currency';
import { moneyInputToFields, type MoneyInputState } from '@/lib/currency/money-input';
import type { MoneyFields } from '@/lib/currency/money';
import { toast } from 'sonner';
import { OriginalAmount } from '@/components/currency/original-amount';

type ServiceInsert = Database['public']['Tables']['services']['Insert'];

// ---- Pay confirm dialog ----

interface PayDialogProps {
  item: ServiceWithStatus;
  open: boolean;
  onClose: () => void;
  onPay: (service: Service, amount: number, money?: MoneyFields) => Promise<void>;
}

function PayDialog({ item, open, onClose, onPay }: PayDialogProps): React.JSX.Element {
  const { baseCurrency } = useCurrency();
  const [money, setMoney] = useState<MoneyInputState>({
    amount: item.service.original_amount.toString(),
    currency: item.service.currency === baseCurrency ? null : item.service.currency,
    rate: '',
    rateSource: 'auto',
  });
  const [paying, setPaying] = useState(false);
  const payDate = format(new Date(), 'yyyy-MM-dd');

  const handlePay = async (): Promise<void> => {
    const fields = moneyInputToFields(money, baseCurrency);
    if (!fields || fields.original_amount <= 0) {
      toast.error('Ingresá un monto y una cotización válidos');
      return;
    }
    setPaying(true);
    try {
      // The payment is converted at the pay-date rate (editable above), not the provisional one.
      await onPay(item.service, fields.original_amount, fields);
      onClose();
    } finally {
      setPaying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar pago — {item.service.name}</DialogTitle>
          <DialogDescription>
            Confirmá el monto a pagar. Podés editarlo si el importe real difiere del esperado.
          </DialogDescription>
        </DialogHeader>
        <div className='space-y-4 pt-2'>
          <AmountWithCurrencyInput
            idPrefix='pay'
            value={money}
            onChange={setMoney}
            date={payDate}
            lockCurrency
          />
          <div className='flex gap-3'>
            <Button
              className='flex-1'
              onClick={handlePay}
              disabled={paying || !(Number.parseFloat(money.amount) > 0)}
            >
              Confirmar pago
            </Button>
            <Button variant='ghost' onClick={onClose} disabled={paying}>
              Cancelar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---- Service card ----

interface ServiceCardProps {
  item: ServiceWithStatus;
  onPay: (service: Service, amount: number, money?: MoneyFields) => Promise<void>;
  onEdit: (service: Service) => void;
  onDelete: (id: string) => Promise<void>;
}

function ServiceCard({ item, onPay, onEdit, onDelete }: ServiceCardProps): React.JSX.Element {
  const { format: formatCurrency } = useCurrency();
  const [payOpen, setPayOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { service, status, dueDate } = item;
  const isManual = service.mode === 'manual';
  const isPending = status === 'pending';
  const isInactive = !service.is_active;

  const formattedDueDate = format(parseISO(dueDate), "d 'de' MMM", { locale: es });
  // Presentation only: a pending service whose due date already passed this period reads as overdue.
  const isOverdue = isPending && !isInactive && dueDate < format(new Date(), 'yyyy-MM-dd');

  // Leading icon circle mirrors the payment status.
  const iconTone = isInactive
    ? 'bg-muted text-muted-foreground'
    : isOverdue
      ? 'bg-error-container text-error-on-container'
      : isPending
        ? 'bg-warning-container text-warning-on-container'
        : 'bg-brand-soft text-primary';

  const handleDelete = async (): Promise<void> => {
    setDeleting(true);
    try {
      await onDelete(service.id);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Card className={cn('min-w-0', isInactive && 'opacity-60')}>
        <CardHeader className='pb-3'>
          <div className='flex items-start justify-between gap-2'>
            <div className='flex min-w-0 items-center gap-3'>
              <span
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                  iconTone
                )}
              >
                <Receipt className='h-5 w-5' aria-hidden='true' />
              </span>
              <div className='min-w-0'>
                <CardTitle className='truncate text-title-sm'>{service.name}</CardTitle>
                <div className='mt-0.5 flex items-center gap-1.5'>
                  {isManual ? (
                    <Hand className='h-3 w-3 text-muted-foreground' aria-hidden='true' />
                  ) : (
                    <Zap className='h-3 w-3 text-primary' aria-hidden='true' />
                  )}
                  <span className='text-label text-muted-foreground'>
                    {isManual ? 'Manual' : 'Automático'}
                  </span>
                </div>
              </div>
            </div>
            <div className='flex shrink-0 items-center gap-1'>
              {isInactive ? (
                <Badge variant='secondary'>Inactivo</Badge>
              ) : isPending ? (
                <Badge variant={isOverdue ? 'destructive' : 'warning'}>
                  <Clock className='h-3 w-3' aria-hidden='true' />
                  Pendiente
                </Badge>
              ) : (
                <Badge variant='success'>
                  <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
                  Pagado
                </Badge>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className='space-y-3'>
          <div className='flex items-center justify-between gap-2'>
            <span className='text-label text-muted-foreground'>Monto</span>
            <span className='text-right text-title tabular-nums text-foreground'>
              {formatCurrency(service.amount)}
              <OriginalAmount originalAmount={service.original_amount} currency={service.currency} className='text-right' />
            </span>
          </div>

          <div className='flex items-center justify-between gap-2'>
            <span className='flex shrink-0 items-center gap-1 text-label text-muted-foreground'>
              <Calendar className='h-3.5 w-3.5' aria-hidden='true' />
              Vence
            </span>
            <span className='min-w-0 text-right text-title-sm text-foreground'>
              Día {service.due_day} ({formattedDueDate})
            </span>
          </div>

          {service.notes && (
            <p className='truncate text-label italic text-muted-foreground'>
              {service.notes}
            </p>
          )}

          <div className='flex items-center gap-2 border-t pt-3'>
            {isManual && isPending && !isInactive && (
              <Button
                className='flex-1'
                onClick={() => setPayOpen(true)}
              >
                Pagar
              </Button>
            )}
            <Button
              variant='ghost'
              size='icon'
              className={cn(!(isManual && isPending && !isInactive) && 'ml-auto')}
              onClick={() => onEdit(service)}
              aria-label={`Editar ${service.name}`}
            >
              <Pencil className='h-4 w-4' aria-hidden='true' />
            </Button>
            <Button
              variant='ghost'
              size='icon'
              className='text-destructive hover:bg-error-container hover:text-error-on-container'
              onClick={handleDelete}
              disabled={deleting}
              aria-label={`Eliminar ${service.name}`}
            >
              <Trash2 className='h-4 w-4' aria-hidden='true' />
            </Button>
          </div>
        </CardContent>
      </Card>

      {payOpen && (
        <PayDialog
          item={item}
          open={payOpen}
          onClose={() => setPayOpen(false)}
          onPay={onPay}
        />
      )}
    </>
  );
}

// ---- Main component ----

export function Services(): React.JSX.Element {
  const { format: formatCurrency } = useCurrency();
  const {
    servicesWithStatus,
    loading,
    createService,
    updateService,
    deleteService,
    payService,
  } = useServices();

  const [formOpen, setFormOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);

  const activeItems = sortByPaymentPriority(
    servicesWithStatus.filter((i) => i.service.is_active)
  );
  const inactiveItems = sortByPaymentPriority(
    servicesWithStatus.filter((i) => !i.service.is_active)
  );

  const paidCount = activeItems.filter((i) => i.status === 'paid').length;
  const pendingCount = activeItems.filter((i) => i.status === 'pending').length;
  const totalMonthly = activeItems.reduce((sum, i) => sum + i.service.amount, 0);

  const upcomingItems = activeItems.filter((i) => i.status === 'pending');

  const openCreate = (): void => {
    setEditingService(null);
    setFormOpen(true);
  };

  const openEdit = (service: Service): void => {
    setEditingService(service);
    setFormOpen(true);
  };

  const closeForm = (): void => {
    setFormOpen(false);
    setEditingService(null);
  };

  const handleFormSubmit = async (data: Omit<ServiceInsert, 'user_id'>): Promise<void> => {
    if (editingService) {
      await updateService(editingService.id, data);
    } else {
      await createService(data);
    }
    closeForm();
  };

  if (loading) {
    return (
      <div className='flex items-center justify-center py-16'>
        <div className='text-muted-foreground'>Cargando servicios...</div>
      </div>
    );
  }

  return (
    <div className='space-y-6'>
      {/* Header */}
      <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
        <div className='min-w-0'>
          <h2 className='text-headline text-foreground'>Servicios</h2>
          <p className='text-muted-foreground'>
            Gestioná tus servicios y suscripciones recurrentes
          </p>
        </div>
        <Button onClick={openCreate} className='w-full sm:w-auto'>
          <PlusCircle className='h-4 w-4' aria-hidden='true' />
          Nuevo Servicio
        </Button>
      </div>

      {/* Summary card */}
      {activeItems.length > 0 && (
        <Card>
          <CardHeader className='pb-3'>
            <CardTitle className='flex items-center gap-3'>
              <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                <Receipt className='h-5 w-5' aria-hidden='true' />
              </span>
              Resumen del mes
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className='grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4'>
              <div className='col-span-2 min-w-0 md:col-span-1'>
                <div className='text-label text-muted-foreground'>Total mensual</div>
                <div className='break-words text-display-mobile text-foreground tabular-nums'>
                  {formatCurrency(totalMonthly)}
                </div>
              </div>
              <div className='min-w-0 border-t pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0'>
                <div className='text-label text-muted-foreground'>Pagados este mes</div>
                <div className='text-headline text-success tabular-nums'>
                  {paidCount}
                </div>
              </div>
              <div className='min-w-0 border-t pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0'>
                <div className='text-label text-muted-foreground'>Pendientes</div>
                <div className='text-headline text-warning tabular-nums'>
                  {pendingCount}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Service grid */}
      {servicesWithStatus.length === 0 ? (
        <Card>
          <CardContent className='py-12 text-center sm:py-12'>
            <div className='mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted'>
              <Receipt className='h-8 w-8 text-muted-foreground' aria-hidden='true' />
            </div>
            <h3 className='mb-2 text-title text-foreground'>
              No tenés servicios registrados
            </h3>
            <p className='mx-auto mb-6 max-w-md text-muted-foreground'>
              Agregá tus servicios recurrentes como internet, luz, gas o suscripciones
              para llevar el control de tus pagos mensuales
            </p>
            <Button size='lg' onClick={openCreate}>
              <PlusCircle className='h-5 w-5' aria-hidden='true' />
              Crear primer servicio
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {activeItems.length > 0 && (
            <div className='grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4'>
              {activeItems.map((item) => (
                <ServiceCard
                  key={item.service.id}
                  item={item}
                  onPay={payService}
                  onEdit={openEdit}
                  onDelete={deleteService}
                />
              ))}
            </div>
          )}

          {/* Inactive services */}
          {inactiveItems.length > 0 && (
            <div className='space-y-3'>
              <h3 className='text-label uppercase tracking-wide text-muted-foreground'>
                Servicios inactivos
              </h3>
              <div className='grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4'>
                {inactiveItems.map((item) => (
                  <ServiceCard
                    key={item.service.id}
                    item={item}
                    onPay={payService}
                    onEdit={openEdit}
                    onDelete={deleteService}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Upcoming due dates */}
      {upcomingItems.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className='flex items-center gap-2'>
              <Calendar className='h-4 w-4 text-warning' aria-hidden='true' />
              Próximos vencimientos
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className='divide-y'>
              {upcomingItems.map((item) => (
                <li
                  key={item.service.id}
                  className='flex min-h-14 items-center justify-between gap-3 py-3'
                >
                  <div className='flex min-w-0 items-center gap-3'>
                    <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted'>
                      {item.service.mode === 'automatic' ? (
                        <Zap className='h-4 w-4 text-primary' aria-hidden='true' />
                      ) : (
                        <Hand className='h-4 w-4 text-muted-foreground' aria-hidden='true' />
                      )}
                    </span>
                    <span className='truncate text-title-sm text-foreground'>{item.service.name}</span>
                  </div>
                  <div className='flex shrink-0 items-center gap-3'>
                    <span className='text-right text-title-sm tabular-nums text-foreground'>
                      {formatCurrency(item.service.amount)}
                      <OriginalAmount originalAmount={item.service.original_amount} currency={item.service.currency} className='text-right' />
                    </span>
                    <span className='text-label text-warning'>
                      {format(parseISO(item.dueDate), "d MMM", { locale: es })}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Create / Edit dialog */}
      <Dialog open={formOpen} onOpenChange={(v) => { if (!v) closeForm(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingService ? 'Editar servicio' : 'Nuevo servicio'}
            </DialogTitle>
            <DialogDescription>
              {editingService
                ? 'Modificá los datos del servicio.'
                : 'Registrá un servicio recurrente para controlar tus pagos mensuales.'}
            </DialogDescription>
          </DialogHeader>
          <ServiceForm
            initialData={editingService ?? undefined}
            onSubmit={handleFormSubmit}
            onCancel={closeForm}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
