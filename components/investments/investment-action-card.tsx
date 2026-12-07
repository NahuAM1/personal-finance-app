import { Button } from '@/components/ui/button';

interface InvestmentActionCardProps {
  title: string;
  description: string;
  actionLabel: string;
  onAction: () => void;
  /** Primary button (Nueva) or the soft brand button (Liquidar), as in Stitch. */
  variant?: 'default' | 'secondary';
  disabled?: boolean;
}

/** Call-to-action card of the Stitch Nueva and Liquidar panels; the form itself opens in a dialog. */
export function InvestmentActionCard({
  title,
  description,
  actionLabel,
  onAction,
  variant = 'default',
  disabled = false,
}: InvestmentActionCardProps) {
  return (
    <div className='flex flex-col gap-3 rounded-md border bg-card p-4 lg:max-w-xl'>
      <div className='flex flex-col gap-1'>
        <h2 className='text-title text-foreground'>{title}</h2>
        <p className='text-sm text-muted-foreground'>{description}</p>
      </div>
      <Button variant={variant} className='w-full' onClick={onAction} disabled={disabled}>
        {actionLabel}
      </Button>
    </div>
  );
}
