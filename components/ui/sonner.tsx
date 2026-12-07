'use client';

import { useTheme } from 'next-themes';
import { Toaster as Sonner } from 'sonner';
import type { ComponentProps } from 'react';

type ToasterProps = ComponentProps<typeof Sonner>;

export function Toaster(props: ToasterProps) {
  const { resolvedTheme } = useTheme();
  const theme: ToasterProps['theme'] = resolvedTheme === 'dark' ? 'dark' : 'light';
  return <Sonner theme={theme} {...props} />;
}
