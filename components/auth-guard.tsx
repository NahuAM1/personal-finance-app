'use client';

import type React from 'react';
import { useAuth } from '@/contexts/auth-context';
import { useOnboardingBackstop } from '@/components/onboarding/use-onboarding-backstop';
import { LoginForm } from './login-form';
import { Loader } from '@/components/loader';

interface AuthGuardProps {
  children: React.ReactNode;
}

export function AuthGuard({ children }: AuthGuardProps): React.JSX.Element {
  const { user, loading } = useAuth();
  // Outside /onboarding, a person who has not completed it is sent there first.
  const mayRender = useOnboardingBackstop(user?.id ?? null);

  if (loading) {
    return <Loader />;
  }

  if (!user) {
    return <LoginForm />;
  }

  if (!mayRender) {
    return <Loader />;
  }

  return <>{children}</>;
}
