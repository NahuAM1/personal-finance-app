import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('keeps a custom font size next to a text color', () => {
    expect(cn('text-title text-foreground')).toBe('text-title text-foreground');
    expect(cn('text-label text-muted-foreground')).toBe('text-label text-muted-foreground');
    expect(cn('text-headline-sm text-primary')).toBe('text-headline-sm text-primary');
  });

  it('lets a later custom font size replace an earlier font size', () => {
    expect(cn('text-sm', 'text-title')).toBe('text-title');
    expect(cn('text-label', 'text-display-mobile')).toBe('text-display-mobile');
  });

  it('still lets a later text color replace an earlier one', () => {
    expect(cn('text-foreground', 'text-primary')).toBe('text-primary');
  });
});
