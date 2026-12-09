'use client';

import Image from 'next/image';
import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';
import { useAgentContext } from '@/contexts/agent-context';
import { AgentDrawer } from './agent-drawer';
import './agent-floating-button.css';

// The agent is everyone's: whose AI answers is chosen by the route (their own key, the app's for
// Premium, or a refusal with "Conectar tu IA").
export function AgentFloatingButton() {
  const { toggleDrawer, isOpen } = useAgentContext();

  return (
    <>
      <button
        onClick={toggleDrawer}
        className={`fixed bottom-above-nav right-4 z-50 lg:bottom-6 lg:right-6 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-colors duration-200 hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
          isOpen ? 'scale-0 opacity-0' : 'breathing-button'
        }`}
        aria-label="Abrir SmartPocket AI"
      >
        {/* Monochrome logo that follows primary-foreground: white on light, near-black on dark */}
        <Image
          src={SmartPocketLogo}
          alt="SmartPocket"
          width={32}
          height={32}
          className="brightness-0 invert dark:invert-0"
        />
      </button>

      <AgentDrawer />
    </>
  );
}
