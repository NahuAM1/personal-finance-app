'use client';

import type { FormEvent } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface CredentialsFormProps {
  /** Prefix of the field ids: "signin" renders "signin-email" and "signin-password". */
  idPrefix: 'signin' | 'signup';
  email: string;
  password: string;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  showPassword: boolean;
  onTogglePassword: () => void;
  passwordAutoComplete: 'current-password' | 'new-password';
  passwordMinLength?: number;
  /** Helper line under the password field, such as the minimum length. */
  passwordHint?: string;
  loading: boolean;
  submitDisabled: boolean;
  submitLabel: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/** Email and password form of the Ingresar card; the container owns the state and the handlers. */
export function CredentialsForm({
  idPrefix,
  email,
  password,
  onEmailChange,
  onPasswordChange,
  showPassword,
  onTogglePassword,
  passwordAutoComplete,
  passwordMinLength,
  passwordHint,
  loading,
  submitDisabled,
  submitLabel,
  onSubmit,
}: CredentialsFormProps) {
  const emailId = `${idPrefix}-email`;
  const passwordId = `${idPrefix}-password`;

  return (
    <form onSubmit={onSubmit} className='flex flex-col gap-3'>
      <div className='flex flex-col gap-1.5'>
        <Label htmlFor={emailId} className='text-label'>
          Email
        </Label>
        <Input
          id={emailId}
          type='email'
          placeholder='tu@email.com'
          value={email}
          onChange={(e) => onEmailChange(e.target.value)}
          required
          autoComplete='email'
          inputMode='email'
          spellCheck={false}
        />
      </div>

      <div className='flex flex-col gap-1.5'>
        <Label htmlFor={passwordId} className='text-label'>
          Contraseña
        </Label>
        <div className='relative'>
          <Input
            id={passwordId}
            type={showPassword ? 'text' : 'password'}
            placeholder='••••••••'
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            required
            minLength={passwordMinLength}
            autoComplete={passwordAutoComplete}
            className='pr-11'
          />
          <button
            type='button'
            onClick={onTogglePassword}
            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            aria-pressed={showPassword}
            className='absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          >
            {showPassword ? (
              <EyeOff className='h-5 w-5' aria-hidden='true' />
            ) : (
              <Eye className='h-5 w-5' aria-hidden='true' />
            )}
          </button>
        </div>
        {passwordHint && <p className='text-label text-muted-foreground'>{passwordHint}</p>}
      </div>

      <Button type='submit' className='mt-1 h-12 w-full' disabled={submitDisabled}>
        {loading && <Loader2 className='animate-spin' aria-hidden='true' />}
        {submitLabel}
      </Button>
    </form>
  );
}
