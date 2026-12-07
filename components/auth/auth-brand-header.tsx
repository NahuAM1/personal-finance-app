import Image from 'next/image';
import Logo from '@/assets/images/logo.svg';

/** Brand block of the Ingresar screen: the official logo in a tinted circle, the name and the tagline. */
export function AuthBrandHeader() {
  return (
    <header className='flex flex-col items-center gap-2 pt-4 text-center'>
      <div className='flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft'>
        <Image src={Logo} width={36} height={36} alt='' priority className='h-9 w-9' />
      </div>
      <h1 className='text-headline text-foreground'>Personal Wallet</h1>
      <p className='max-w-[280px] text-sm text-muted-foreground'>
        Tus gastos, cuotas e inversiones en un solo lugar.
      </p>
    </header>
  );
}
