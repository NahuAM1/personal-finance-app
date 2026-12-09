'use client';

import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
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
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { ArrowLeft, Trash2, Pencil, Save, X, Store, Calendar, Loader2, ZoomIn } from 'lucide-react';
import type { Ticket, TicketItem } from '@/types/database';
import { format } from 'date-fns';
import { es } from 'date-fns/locale/es';
import * as smartpocketApi from '@/lib/smartpocket-api';
import { useToast } from '@/hooks/use-toast';
import Image from 'next/image';

interface ReceiptDetailProps {
  ticket: Ticket;
  onBack: () => void;
  onDelete: (ticketId: string) => Promise<void>;
  onUpdate: () => void;
}

export function ReceiptDetail({ ticket, onBack, onDelete, onUpdate }: ReceiptDetailProps) {
  const [items, setItems] = useState<TicketItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Partial<TicketItem>>({});
  // Text drafts so decimals can be typed ("1." would be lost if the field held a number)
  const [quantityDraft, setQuantityDraft] = useState('');
  const [unitPriceDraft, setUnitPriceDraft] = useState('');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [ticketToDelete, setTicketToDelete] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoading(true);
        const [itemsData, signedUrl] = await Promise.all([
          smartpocketApi.getTicketItems(ticket.id),
          smartpocketApi.getReceiptSignedUrl(ticket.image_path),
        ]);
        setItems(itemsData || []);
        setImageUrl(signedUrl);
      } catch (error) {
        toast({
          title: 'Error',
          description: 'No se pudieron cargar los detalles del ticket',
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [ticket.id, ticket.image_path, toast]);

  const startEditing = (item: TicketItem) => {
    setEditingItemId(item.id);
    setEditValues({
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      total_price: item.total_price,
      category: item.category,
    });
    setQuantityDraft(String(item.quantity ?? ''));
    setUnitPriceDraft(String(item.unit_price ?? ''));
  };

  const cancelEditing = () => {
    setEditingItemId(null);
    setEditValues({});
  };

  const saveItem = async (itemId: string) => {
    try {
      const updatedItem = await smartpocketApi.updateTicketItem(itemId, editValues);
      setItems((prev) => prev.map((i) => (i.id === itemId ? updatedItem : i)));
      setEditingItemId(null);
      setEditValues({});
      toast({
        title: 'Actualizado',
        description: 'Item actualizado correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudo actualizar el item',
        variant: 'destructive',
      });
    }
  };

  const deleteItem = async (itemId: string) => {
    try {
      await smartpocketApi.deleteTicketItem(itemId);
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      toast({
        title: 'Eliminado',
        description: 'Item eliminado correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudo eliminar el item',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="space-y-4 max-w-full overflow-hidden">
      <Button variant="ghost" onClick={onBack} className="-ml-2 px-2 sm:px-3">
        <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
        Volver a la lista
      </Button>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2 lg:items-start">
        {/* Ticket image */}
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle className="text-headline-sm">Imagen del Ticket</CardTitle>
          </CardHeader>
          <CardContent>
            {imageUrl ? (
              <Dialog>
                <DialogTrigger asChild>
                  <div className="group relative max-h-[200px] cursor-pointer overflow-hidden rounded-md border bg-muted">
                    <Image
                      src={imageUrl}
                      alt={`Ticket de ${ticket.store_name}`}
                      width={400}
                      height={800}
                      className="w-full max-w-full h-auto object-contain"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-transparent transition-colors group-hover:bg-foreground/10">
                      <div className="rounded-full border bg-card p-2 opacity-0 transition-opacity group-hover:opacity-100">
                        <ZoomIn className="h-5 w-5 text-primary" aria-hidden="true" />
                      </div>
                    </div>
                    <div className="absolute inset-x-0 bottom-0 border-t bg-card/90 p-2 text-center">
                      <span className="text-label text-foreground">Toca para ampliar</span>
                    </div>
                  </div>
                </DialogTrigger>
                <DialogContent className="max-w-[95vw] max-h-[90vh] p-2 sm:p-4">
                  <DialogHeader>
                    <DialogTitle className="text-sm text-primary">
                      Ticket de {ticket.store_name}
                    </DialogTitle>
                  </DialogHeader>
                  <div className="max-h-[80vh] overflow-auto rounded-md">
                    <Image
                      src={imageUrl}
                      alt={`Ticket de ${ticket.store_name}`}
                      width={800}
                      height={1600}
                      className="w-full h-auto object-contain"
                    />
                  </div>
                </DialogContent>
              </Dialog>
            ) : (
              <div className="flex h-64 items-center justify-center rounded-md bg-muted">
                <p className="text-sm text-muted-foreground">Cargando imagen\u2026</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Ticket details */}
        <div className="space-y-4 min-w-0">
          <Card className="overflow-hidden">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex min-w-0 items-center gap-2 break-words text-headline-sm">
                  <Store className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                  {ticket.store_name}
                </CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Eliminar ticket"
                  className="-mr-2 shrink-0 text-destructive hover:bg-error-container hover:text-destructive"
                  onClick={() => setTicketToDelete(true)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground sm:gap-4">
                <div className="flex items-center gap-1">
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  {format(new Date(ticket.ticket_date + 'T12:00:00'), "dd 'de' MMMM, yyyy", { locale: es })}
                </div>
                <Badge variant="default" className="tabular-nums">
                  Total: ${ticket.total_amount.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                </Badge>
              </div>
            </CardContent>
          </Card>

          {/* Items table */}
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-headline-sm">
                Items ({items.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 sm:p-0">
              {loading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
                </div>
              ) : items.length === 0 ? (
                <p className="px-4 py-4 text-center text-sm text-muted-foreground">No se encontraron items</p>
              ) : (
                <div className="divide-y border-t">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60"
                    >
                      {editingItemId === item.id ? (
                        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
                          <Input
                            value={editValues.product_name || ''}
                            onChange={(e) => setEditValues({ ...editValues, product_name: e.target.value })}
                            placeholder="Producto\u2026"
                            aria-label="Nombre del producto"
                            className="col-span-2"
                          />
                          <NumericInput
                            value={quantityDraft}
                            onChange={(e) => {
                              setQuantityDraft(e.target.value);
                              setEditValues({ ...editValues, quantity: parseFloat(e.target.value) });
                            }}
                            placeholder="Cantidad"
                            aria-label="Cantidad"
                          />
                          <NumericInput
                            value={unitPriceDraft}
                            onChange={(e) => {
                              setUnitPriceDraft(e.target.value);
                              setEditValues({ ...editValues, unit_price: parseFloat(e.target.value), total_price: parseFloat(e.target.value) * (editValues.quantity || 1) });
                            }}
                            placeholder="Precio unitario"
                            aria-label="Precio unitario"
                          />
                          <div className="col-span-2 flex gap-2">
                            <Button onClick={() => saveItem(item.id)}>
                              <Save className="h-3 w-3 mr-1" aria-hidden="true" />
                              Guardar
                            </Button>
                            <Button variant="ghost" onClick={cancelEditing}>
                              <X className="h-3 w-3 mr-1" aria-hidden="true" />
                              Cancelar
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-title-sm text-foreground">
                              {item.product_name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-muted-foreground tabular-nums">
                              <span>{item.quantity} x ${item.unit_price.toLocaleString('es-AR', { minimumFractionDigits: 2 })}</span>
                              {item.category && (
                                <Badge variant="outline" className="px-1.5 py-0">
                                  {item.category}
                                </Badge>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 text-title-sm text-foreground tabular-nums">
                            ${item.total_price.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                          </span>
                          <div className="-mr-2 flex shrink-0">
                            <Button variant="ghost" size="icon" onClick={() => startEditing(item)} className="text-muted-foreground hover:text-foreground" aria-label={`Editar ${item.product_name}`}>
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => setItemToDelete(item.id)} className="text-destructive hover:bg-error-container hover:text-destructive" aria-label={`Eliminar ${item.product_name}`}>
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Delete ticket confirmation */}
      <AlertDialog open={ticketToDelete} onOpenChange={setTicketToDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar ticket</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. Se eliminará el ticket de {ticket.store_name}, todos sus items asociados y el gasto registrado en tu billetera (si existe).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => onDelete(ticket.id)}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete item confirmation */}
      <AlertDialog open={itemToDelete !== null} onOpenChange={(open) => { if (!open) setItemToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar item</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. Se eliminará este item del ticket.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (itemToDelete) {
                  await deleteItem(itemToDelete);
                  setItemToDelete(null);
                }
              }}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
