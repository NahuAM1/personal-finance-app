'use client';

import { Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAgentContext } from '@/contexts/agent-context';

export function AgentTTSToggle() {
  const { voiceEnabled, toggleVoice } = useAgentContext();

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleVoice}
      className="rounded-full"
      aria-label={voiceEnabled ? 'Desactivar voz' : 'Activar voz'}
    >
      {voiceEnabled ? (
        <Volume2 className="h-5 w-5 text-primary" />
      ) : (
        <VolumeX className="h-5 w-5 text-muted-foreground" />
      )}
    </Button>
  );
}
