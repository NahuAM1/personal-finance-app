'use client';

import { useState, useRef, useCallback } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Camera, Upload, Loader2, ScanLine, ShoppingCart, Store, CalendarDays, DollarSign } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { AiRouteError, toastAiNotice, toastAiProblem } from '@/components/ai-settings/ai-toasts';
import { routeProblemOf } from '@/lib/ai/settings/connect-ai';
import { useAuth } from '@/contexts/auth-context';
import { addTransaction } from '@/lib/database-api';
import { expenseCategories } from '@/public/constants';
import { format } from 'date-fns';
import { es } from 'date-fns/locale/es';
import Image from 'next/image';

interface ScannedTicket {
  id: string;
  store_name: string;
  total_amount: number;
  ticket_date: string;
  notes: string | null;
}

interface ReceiptScannerProps {
  onScanComplete: () => void;
}

const MAX_IMAGE_WIDTH = 1920;
const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024; // 2MB

function compressImage(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    if (file.size <= MAX_IMAGE_SIZE_BYTES && !file.type.includes('heic') && !file.type.includes('heif')) {
      resolve(file);
      return;
    }

    const img = document.createElement('img');
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);

      let { width, height } = img;
      if (width > MAX_IMAGE_WIDTH) {
        height = Math.round((height * MAX_IMAGE_WIDTH) / width);
        width = MAX_IMAGE_WIDTH;
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const compressedFile = new File([blob], file.name.replace(/\.\w+$/, '.jpg'), {
            type: 'image/jpeg',
            lastModified: Date.now(),
          });
          resolve(compressedFile);
        },
        'image/jpeg',
        0.8
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo procesar la imagen'));
    };

    img.src = url;
  });
}

export function ReceiptScanner({ onScanComplete }: ReceiptScannerProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [pendingTicket, setPendingTicket] = useState<ScannedTicket | null>(null);
  const [expenseCategory, setExpenseCategory] = useState('Compras');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const { user } = useAuth();

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isImage = file.type.startsWith('image/') || /\.(jpg|jpeg|png|heic|heif|webp)$/i.test(file.name);
    if (!isImage) {
      toast({
        title: 'Error',
        description: 'Solo se permiten archivos de imagen',
        variant: 'destructive',
      });
      return;
    }

    try {
      const compressed = await compressImage(file);
      setSelectedFile(compressed);

      const reader = new FileReader();
      reader.onload = (ev) => {
        setPreview(ev.target?.result as string);
      };
      reader.readAsDataURL(compressed);
    } catch {
      toast({
        title: 'Error',
        description: 'No se pudo procesar la imagen. Intentá con otra foto.',
        variant: 'destructive',
      });
    }
  }, [toast]);

  const handleScan = async () => {
    if (!selectedFile) return;

    setScanning(true);
    try {
      const formData = new FormData();
      formData.append('image', selectedFile);

      const response = await fetch('/api/smartpocket/scan-receipt', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        // Not JSON is common on iOS Safari timeouts. `code`: a refusal that their own AI gets past.
        const problem = await routeProblemOf(response);
        throw new AiRouteError(problem.message ?? 'Error al escanear el ticket', problem.code);
      }

      // `notice`: why their own AI did not read it, when the app's did.
      let data: { ticket: ScannedTicket; items: { product_name: string; quantity: number; unit_price: number; total_price: number; category: string }[]; notice?: string };
      try {
        data = await response.json();
      } catch {
        throw new Error('La respuesta del servidor no es válida. Intentá de nuevo.');
      }

      toast({
        title: 'Ticket escaneado',
        description: 'Los items fueron extraídos correctamente',
      });
      if (data.notice) toastAiNotice(data.notice);

      setSelectedFile(null);
      setPreview(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      setPendingTicket(data.ticket);
      setExpenseCategory('Compras');
      setExpenseDescription(
        data.ticket.notes
          ? `${data.ticket.store_name}: ${data.ticket.notes}`
          : `Compra en ${data.ticket.store_name}`
      );
    } catch (error) {
      toastAiProblem(
        'Error',
        error instanceof Error ? error.message : 'No se pudo escanear el ticket',
        error instanceof AiRouteError ? error.code : null,
      );
    } finally {
      setScanning(false);
    }
  };

  const handleClear = () => {
    setSelectedFile(null);
    setPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRegisterExpense = async () => {
    if (!pendingTicket || !user) return;

    setSavingExpense(true);
    try {
      await addTransaction({
        user_id: user.id,
        type: 'expense',
        amount: pendingTicket.total_amount,
        category: expenseCategory,
        description: expenseDescription,
        date: pendingTicket.ticket_date,
        is_recurring: null,
        installments: null,
        current_installment: null,
        paid: null,
        parent_transaction_id: null,
        due_date: null,
        balance_total: null,
        ticket_id: pendingTicket.id,
      });

      toast({
        title: 'Gasto registrado',
        description: `Se registró un gasto de $${pendingTicket.total_amount.toLocaleString()} en ${pendingTicket.store_name}`,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'No se pudo registrar el gasto',
        variant: 'destructive',
      });
    } finally {
      setSavingExpense(false);
      setPendingTicket(null);
      onScanComplete();
    }
  };

  const handleSkipExpense = () => {
    setPendingTicket(null);
    onScanComplete();
  };

  return (
    <>
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ScanLine className="h-5 w-5 text-primary" aria-hidden="true" />
          Scanner de Tickets
        </CardTitle>
        <CardDescription>
          Sube una foto de tu ticket y la IA extraerá los productos automáticamente
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileSelect}
            className="hidden"
          />

          {!preview ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="group w-full cursor-pointer rounded-md border-2 border-dashed border-brand-border bg-brand-soft/40 p-6 text-center transition-colors hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:p-8"
            >
              <div className="flex flex-col items-center gap-3">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Camera className="h-7 w-7 transition-transform group-hover:scale-110" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-title text-foreground">
                    Tomar foto o subir imagen
                  </p>
                  <p className="mt-1 text-label text-muted-foreground">
                    JPG, PNG - Máximo 10MB
                  </p>
                </div>
                <span className="pointer-events-none mt-2 inline-flex h-9 items-center justify-center rounded-md border border-brand-border bg-card px-3 text-sm font-semibold text-primary">
                  <Upload className="h-4 w-4 mr-2" aria-hidden="true" />
                  Seleccionar archivo
                </span>
              </div>
            </button>
          ) : (
            <div className="space-y-4">
              <div className="relative mx-auto aspect-[3/4] w-full max-w-sm overflow-hidden rounded-md border bg-muted">
                <Image
                  src={preview}
                  alt="Preview del ticket"
                  fill
                  className="object-contain"
                />
              </div>
              <div className="flex flex-wrap justify-center gap-3">
                <Button
                  variant="outline"
                  onClick={handleClear}
                  disabled={scanning}
                >
                  Cambiar imagen
                </Button>
                <Button
                  onClick={handleScan}
                  disabled={scanning}
                >
                  {scanning ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
                      Escaneando...
                    </>
                  ) : (
                    <>
                      <ScanLine className="h-4 w-4 mr-2" aria-hidden="true" />
                      Escanear con IA
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>

    <Dialog open={!!pendingTicket} onOpenChange={(open) => { if (!open) handleSkipExpense(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-primary" />
            Registrar como gasto
          </DialogTitle>
          <DialogDescription>
            ¿Querés registrar esta compra como un gasto en tu billetera personal?
          </DialogDescription>
        </DialogHeader>

        {pendingTicket && (
          <div className="space-y-4">
            <div className="space-y-3 rounded-md bg-brand-soft p-4">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <Store className="h-4 w-4 shrink-0 text-primary" />
                <span className="text-muted-foreground">Tienda:</span>
                <span className="truncate font-medium text-foreground">{pendingTicket.store_name}</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <CalendarDays className="h-4 w-4 shrink-0 text-primary" />
                <span className="text-muted-foreground">Fecha:</span>
                <span className="font-medium text-foreground">
                  {format(new Date(pendingTicket.ticket_date + 'T12:00:00'), 'dd MMMM yyyy', { locale: es })}
                </span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <DollarSign className="h-4 w-4 shrink-0 text-primary" />
                <span className="text-muted-foreground">Monto:</span>
                <span className="text-headline-sm text-foreground tabular-nums">${pendingTicket.total_amount.toLocaleString()}</span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Descripción</label>
              <Input
                value={expenseDescription}
                onChange={(e) => setExpenseDescription(e.target.value)}
                placeholder="Descripción del gasto"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Categoría del gasto</label>
              <Select value={expenseCategory} onValueChange={setExpenseCategory}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {expenseCategories.map((cat) => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        <DialogFooter className="flex gap-2 sm:gap-0">
          <Button variant="outline" onClick={handleSkipExpense} disabled={savingExpense}>
            Solo guardar ticket
          </Button>
          <Button
            onClick={handleRegisterExpense}
            disabled={savingExpense}
          >
            {savingExpense ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Registrando...
              </>
            ) : (
              'Registrar como gasto'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
