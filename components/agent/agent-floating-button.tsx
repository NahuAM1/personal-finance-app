'use client';

import Image from 'next/image';
import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';
import { useAgentContext } from '@/contexts/agent-context';
import { AccessControl } from '@/components/access-control';
import { USER_ROLES } from '@/types/database';
import { AgentDrawer } from './agent-drawer';
import './agent-floating-button.css';

export function AgentFloatingButton() {
  const { toggleDrawer, isOpen } = useAgentContext();

  return (
    <AccessControl allowedRoles={[USER_ROLES.PREMIUM]}>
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
    </AccessControl>
  );
}
