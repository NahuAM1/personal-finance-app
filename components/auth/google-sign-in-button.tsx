'use client';

import Image from 'next/image';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import GoogleLogo from '@/assets/images/googleLogo.svg';

interface GoogleSignInButtonProps {
  loading: boolean;
  onClick: () => void;
}

/** Neutral "Continuar con Google" button under the email form, as in the Stitch Ingresar card. */
export function GoogleSignInButton({ loading, onClick }: GoogleSignInButtonProps) {
  return (
    <Button
      type='button'
      variant='outline'
      onClick={onClick}
      disabled={loading}
      className='h-12 w-full border-border bg-card text-foreground hover:bg-muted'
    >
      {loading ? (
        <Loader2 className='animate-spin' aria-hidden='true' />
      ) : (
        <Image src={GoogleLogo} width={18} height={18} alt='' />
      )}
      Continuar con Google
    </Button>
  );
}
