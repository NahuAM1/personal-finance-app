'use client';

import Image from 'next/image';
import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';

interface AgentAvatarProps {
  isSpeaking: boolean;
  size?: number;
}

export function AgentAvatar({ isSpeaking, size = 64 }: AgentAvatarProps) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary ${
        isSpeaking ? 'animate-agent-pulse' : ''
      }`}
      style={{ width: size, height: size }}
    >
      <Image
        src={SmartPocketLogo}
        alt="SmartPocket Agent"
        width={size * 0.6}
        height={size * 0.6}
      />
    </div>
  );
}
