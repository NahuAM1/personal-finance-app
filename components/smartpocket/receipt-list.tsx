'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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
import { Receipt, Trash2, Store, Calendar } from 'lucide-react';
import type { Ticket } from '@/types/database';
import { format } from 'date-fns';
import { es } from 'date-fns/locale/es';

interface ReceiptListProps {
  tickets: Ticket[];
  onSelectTicket: (ticket: Ticket) => void;
  onDelete: (ticketId: string) => Promise<void>;
}

export function ReceiptList({ tickets, onSelectTicket, onDelete }: ReceiptListProps) {
  const [ticketToDelete, setTicketToDelete] = useState<string | null>(null);

  if (tickets.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center sm:py-12">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <Receipt className="h-7 w-7 text-muted-foreground" aria-hidden="true" />
          </div>
          <p className="max-w-xs text-sm text-muted-foreground">
            No hay tickets escaneados todavía. Sube tu primer ticket para comenzar.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-primary" aria-hidden="true" />
            Mis Tickets
          </CardTitle>
          <CardDescription>
            {tickets.length} ticket{tickets.length !== 1 ? 's' : ''} escaneado{tickets.length !== 1 ? 's' : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 sm:p-0">
          <div className="divide-y border-t">
            {tickets.map((ticket) => (
              <div
                role="button"
                tabIndex={0}
                key={ticket.id}
                onClick={() => onSelectTicket(ticket)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectTicket(ticket); } }}
                className="group flex min-h-14 w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary">
                  <Store className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-title-sm text-foreground">
                    {ticket.store_name}
                  </p>
                  <div className="mt-0.5 flex items-center gap-1.5 text-label text-muted-foreground">
                    <Calendar className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                    <span>
                      {format(new Date(ticket.ticket_date + 'T12:00:00'), 'dd MMM yyyy', { locale: es })}
                    </span>
                  </div>
                </div>
                <Badge variant="default" className="shrink-0 tabular-nums">
                  ${ticket.total_amount.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                </Badge>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Eliminar ticket de ${ticket.store_name}`}
                  className="-mr-2 shrink-0 text-destructive transition-opacity hover:bg-error-container hover:text-destructive lg:opacity-0 lg:focus-visible:opacity-100 lg:group-hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    setTicketToDelete(ticket.id);
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={ticketToDelete !== null} onOpenChange={(open) => { if (!open) setTicketToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar ticket</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. Se eliminará el ticket y todos sus items asociados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (ticketToDelete) {
                  await onDelete(ticketToDelete);
                  setTicketToDelete(null);
                }
              }}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
