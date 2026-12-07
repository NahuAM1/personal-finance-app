'use client';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useChartPreferences, type ChartPreferences } from '@/contexts/chart-preferences-context';

interface SectionsPreferencesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SECTION_LABELS: { key: keyof ChartPreferences; label: string }[] = [
  { key: 'metasAhorros', label: 'Metas de Ahorros' },
  { key: 'proximosPagos', label: 'Próximos Pagos de Tarjeta' },
  { key: 'inversionesActivas', label: 'Inversiones Activas' },
  { key: 'prestamosActivos', label: 'Préstamos Activos' },
];

export function SectionsPreferencesDialog({ open, onOpenChange }: SectionsPreferencesDialogProps) {
  const { preferences, updatePreference, resetPreferences } = useChartPreferences();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Secciones del Dashboard</DialogTitle>
          <DialogDescription>
            Seleccioná qué secciones querés ver en el dashboard.
          </DialogDescription>
        </DialogHeader>
        <div className="divide-y rounded-md border px-4">
          {SECTION_LABELS.map(({ key, label }) => (
            <div key={key} className="flex min-h-14 items-center justify-between gap-4 py-3">
              <Label htmlFor={`section-${key}`} className="min-w-0 flex-1 cursor-pointer text-sm font-medium">
                {label}
              </Label>
              <Switch
                id={`section-${key}`}
                checked={preferences[key]}
                onCheckedChange={(checked) => updatePreference(key, checked)}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button variant="outline" className="w-full sm:w-auto" onClick={resetPreferences}>
            Restablecer todo
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
