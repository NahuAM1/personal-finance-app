'use client';

import type React from 'react';
import { useState, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { AuthBrandHeader } from '@/components/auth/auth-brand-header';
import { CredentialsForm } from '@/components/auth/credentials-form';
import { GoogleSignInButton } from '@/components/auth/google-sign-in-button';

function AuthDivider() {
  return (
    <div className='flex items-center gap-3'>
      <span className='h-px flex-1 bg-border' aria-hidden='true' />
      <span className='text-xs text-muted-foreground'>o</span>
      <span className='h-px flex-1 bg-border' aria-hidden='true' />
    </div>
  );
}

/** Ingresar screen (Stitch): brand header, Ingresar / Registrarse card with Google below, terms footer. */
export function LoginForm() {
  const { signIn, signUp, signInWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const { toast } = useToast();

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (cooldown > 0) {
      timer = setInterval(() => {
        setCooldown((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    const { error } = await signIn(email, password);

    if (error) {
      toast({
        title: 'Error',
        description:
          'No se pudo realizar el inicio de sesion del usuario. Intente mas tarde.',
        variant: 'destructive',
      });
    }

    setLoading(false);
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldown > 0) return;

    setLoading(true);

    const { error } = await signUp(email, password);

    if (error) {
      toast({
        title: 'Error',
        description: 'No se pudo realizar el registro del usuario.',
        variant: 'destructive',
      });
    } else {
      toast({
        title: 'Éxito',
        description:
          '¡Cuenta creada! Revisa tu email para confirmar tu cuenta.',
      });
      setCooldown(60);
    }

    setLoading(false);
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);

    const { error } = await signInWithGoogle();

    if (error) {
      toast({
        title: 'Error',
        description:
          'No se pudo realizar el inicio de sesion con Google. Intente mas tarde.',
        variant: 'destructive',
      });
      setLoading(false);
    }
    // No establecemos loading a false aquí porque la redirección a Google manejará eso
  };

  const fieldProps = {
    email,
    password,
    onEmailChange: setEmail,
    onPasswordChange: setPassword,
    showPassword,
    onTogglePassword: () => setShowPassword((shown) => !shown),
    loading,
  };

  return (
    <div className='flex min-h-dvh justify-center bg-background px-4 pb-safe pt-safe'>
      <div className='flex w-full max-w-md flex-col justify-between gap-8 py-10 sm:justify-center'>
        <AuthBrandHeader />

        <Card className='my-auto flex flex-col gap-4 p-4 sm:my-0 sm:p-6'>
          <Tabs defaultValue='signin' className='w-full'>
            <TabsList className='w-full'>
              <TabsTrigger value='signin'>Ingresar</TabsTrigger>
              <TabsTrigger value='signup'>Registrarse</TabsTrigger>
            </TabsList>

            <TabsContent value='signin'>
              <CredentialsForm
                {...fieldProps}
                idPrefix='signin'
                passwordAutoComplete='current-password'
                submitLabel='Ingresar'
                submitDisabled={loading}
                onSubmit={handleSignIn}
              />
            </TabsContent>

            <TabsContent value='signup'>
              <CredentialsForm
                {...fieldProps}
                idPrefix='signup'
                passwordAutoComplete='new-password'
                passwordMinLength={6}
                passwordHint={password.length < 6 ? 'Mínimo 6 caracteres' : undefined}
                submitLabel={cooldown > 0 ? `Espera ${cooldown}s...` : 'Crear cuenta'}
                submitDisabled={loading || cooldown > 0}
                onSubmit={handleSignUp}
              />
            </TabsContent>
          </Tabs>

          <AuthDivider />

          <GoogleSignInButton loading={loading} onClick={handleGoogleSignIn} />
        </Card>

        <p className='text-center text-xs text-subtle'>
          Al continuar, aceptás nuestros términos de servicio y política de privacidad.
        </p>
      </div>
    </div>
  );
}
