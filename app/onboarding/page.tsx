import { Suspense } from 'react';
import type { JSX } from 'react';
import type { Metadata } from 'next';
import { AuthGuard } from '@/components/auth-guard';
import { Loader } from '@/components/loader';
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow';

export const metadata: Metadata = {
  title: 'Configurá tu cuenta · Personal Wallet',
};

/** The onboarding every person completes once; a person who is not signed in sees the login. */
export default function OnboardingPage(): JSX.Element {
  return (
    <AuthGuard>
      <Suspense fallback={<Loader />}>
        <OnboardingFlow />
      </Suspense>
    </AuthGuard>
  );
}
