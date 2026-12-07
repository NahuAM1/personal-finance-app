'use client';

import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { ChevronDown, Plus, PlusCircle, Receipt } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { TopBarAction } from '@/components/app-shell/top-bar-action';
import { useServices } from '@/hooks/use-services';
import { ServiceForm } from '@/components/service-form';
import { ServiceRow } from '@/components/services/service-row';
import { ServicesSummaryCard } from '@/components/services/services-summary-card';
import { PayServiceDialog } from '@/components/services/pay-service-dialog';
import { sortByPaymentPriority, type ServiceWithStatus } from '@/lib/services';
import {
  serviceRowMeta,
  serviceRowTone,
  servicesMonthLabel,
  summarizeServicesMonth,
} from '@/lib/services-summary';
import type { Database, Service } from '@/types/database';
import { cn } from '@/lib/utils';

type ServiceInsert = Database['public']['Tables']['services']['Insert'];

interface ServiceListProps {
  items: ServiceWithStatus[];
  today: string;
  onPay: (item: ServiceWithStatus) => void;
  onEdit: (service: Service) => void;
  onDelete: (service: Service) => void;
}

function ServiceList({ items, today, onPay, onEdit, onDelete }: ServiceListProps): React.JSX.Element {
  return (
    <Card className='min-w-0'>
      <ul className='divide-y'>
        {items.map((item) => (
          <ServiceRow
            key={item.service.id}
            item={item}
            tone={serviceRowTone(item, today)}
            meta={serviceRowMeta(item, today)}
            onPay={onPay}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
      </ul>
    </Card>
  );
}

export function Services(): React.JSX.Element {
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
  const [payingItem, setPayingItem] = useState<ServiceWithStatus | null>(null);
  const [toDelete, setToDelete] = useState<Service | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showInactive, setShowInactive] = useState(false);

  const now = new Date();
  const today = format(now, 'yyyy-MM-dd');
  const monthLabel = servicesMonthLabel(now);

  const activeItems = useMemo(
    () => sortByPaymentPriority(servicesWithStatus.filter((i) => i.service.is_active)),
    [servicesWithStatus]
  );
  const inactiveItems = useMemo(
    () => sortByPaymentPriority(servicesWithStatus.filter((i) => !i.service.is_active)),
    [servicesWithStatus]
  );
  const summary = useMemo(() => summarizeServicesMonth(servicesWithStatus), [servicesWithStatus]);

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

  const handleDelete = async (): Promise<void> => {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await deleteService(toDelete.id);
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const addAction = (
    <TopBarAction>
      <Button variant='secondary' size='icon' onClick={openCreate} aria-label='Agregar servicio'>
        <Plus className='h-5 w-5' aria-hidden='true' />
      </Button>
    </TopBarAction>
  );

  if (loading) {
    return (
      <>
        {addAction}
        <div className='flex items-center justify-center py-16'>
          <div className='text-muted-foreground'>Cargando servicios...</div>
        </div>
      </>
    );
  }

  const hasActive = activeItems.length > 0;

  return (
    <div
      className={cn(
        'flex flex-col gap-4',
        hasActive && 'lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:items-start lg:gap-6'
      )}
    >
      {addAction}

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
          {hasActive && (
            <div className='lg:sticky lg:top-20'>
              <ServicesSummaryCard monthLabel={monthLabel} summary={summary} />
            </div>
          )}

          <div className='flex min-w-0 flex-col gap-4'>
            <section aria-labelledby='services-due-title' className='flex flex-col gap-2'>
              <h2 id='services-due-title' className='text-headline-sm text-foreground'>
                Vencimientos del mes
              </h2>
              {hasActive ? (
                <ServiceList
                  items={activeItems}
                  today={today}
                  onPay={setPayingItem}
                  onEdit={openEdit}
                  onDelete={setToDelete}
                />
              ) : (
                <p className='text-muted-foreground'>No tenés servicios activos.</p>
              )}
            </section>

            {inactiveItems.length > 0 && (
              <section aria-label='Servicios inactivos' className='flex flex-col gap-2'>
                <button
                  type='button'
                  onClick={() => setShowInactive((v) => !v)}
                  aria-expanded={showInactive}
                  aria-controls='services-inactive-list'
                  className='-mx-2 flex min-h-11 items-center justify-between gap-2 rounded-md px-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                >
                  <span className='text-title-sm text-muted-foreground'>
                    Servicios inactivos ({inactiveItems.length})
                  </span>
                  <ChevronDown
                    className={cn('h-4 w-4 text-muted-foreground transition-transform', showInactive && 'rotate-180')}
                    aria-hidden='true'
                  />
                </button>
                {showInactive && (
                  <div id='services-inactive-list'>
                    <ServiceList
                      items={inactiveItems}
                      today={today}
                      onPay={setPayingItem}
                      onEdit={openEdit}
                      onDelete={setToDelete}
                    />
                  </div>
                )}
              </section>
            )}
          </div>
        </>
      )}

      {payingItem && (
        <PayServiceDialog
          item={payingItem}
          open={payingItem !== null}
          onClose={() => setPayingItem(null)}
          onPay={payService}
        />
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

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => { if (!open && !deleting) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar servicio</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Seguro que querés eliminar &quot;{toDelete?.name}&quot;? Los pagos ya registrados se
              mantienen en tus movimientos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              disabled={deleting}
              onClick={(e) => { e.preventDefault(); handleDelete(); }}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
