import Link from 'next/link';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertCircle } from 'lucide-react';

export default function AuthCodeError() {
  return (
    <div className='flex min-h-dvh items-center justify-center bg-background px-4 pb-safe pt-safe'>
      <Card className='w-full max-w-md'>
        <CardHeader>
          <div className='flex items-center gap-3'>
            <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-error-container text-error-on-container'>
              <AlertCircle className='h-5 w-5' aria-hidden='true' />
            </div>
            <CardTitle className='text-headline-sm'>Error de Autenticación</CardTitle>
          </div>
          <CardDescription>
            Hubo un problema al procesar tu inicio de sesión
          </CardDescription>
        </CardHeader>
        <CardContent className='space-y-4'>
          <p className='text-sm text-muted-foreground'>
            No pudimos completar el proceso de inicio de sesión. Esto puede
            deberse a un enlace expirado o un problema temporal.
          </p>
          <div className='space-y-2'>
            <Link href='/' className='block'>
              <Button className='w-full'>Volver al Inicio</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
