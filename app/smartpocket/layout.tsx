'use client';

import type React from 'react';
import { useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';

export default function SmartPocketLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Radix Dialog/Select/Popover content portals into document.body, outside the
  // wrapper below, so the purple token scope is mirrored on <body> while mounted.
  useEffect(() => {
    document.body.classList.add('smartpocket');
    return () => {
      document.body.classList.remove('smartpocket');
    };
  }, []);

  return (
    <div className="smartpocket min-h-screen bg-background pb-safe text-foreground">
      <header className="sticky top-0 z-30 border-b bg-background/95 pt-safe backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-2 px-2 sm:px-4">
          <Button asChild variant="ghost" className="min-w-11 px-2 sm:px-3">
            <Link href="/">
              <ArrowLeft aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Volver</span>
            </Link>
          </Button>
          <div className="flex min-w-0 items-center gap-2">
            <Image src={SmartPocketLogo} alt="" width={28} height={28} aria-hidden="true" className="h-7 w-7 shrink-0" />
            <h1 className="truncate text-headline text-foreground">
              SmartPocket
            </h1>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl px-4 py-4 lg:py-6">
        {children}
      </main>
    </div>
  );
}
