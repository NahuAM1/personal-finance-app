'use client';

import { Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Receipt, ShoppingCart } from 'lucide-react';
import { AuthGuard } from '@/components/auth-guard';
import { AccessControl } from '@/components/access-control';
import { USER_ROLES } from '@/types/database';
import { ReceiptScanner } from '@/components/smartpocket/receipt-scanner';
import { ReceiptList } from '@/components/smartpocket/receipt-list';
import { ReceiptDetail } from '@/components/smartpocket/receipt-detail';
import { ShoppingDashboard } from '@/components/smartpocket/shopping-dashboard';
import { ShoppingRecommendations } from '@/components/smartpocket/shopping-recommendations';
import { useTickets } from '@/hooks/use-tickets';
import { Loader } from '@/components/loader';

import SmartPocketLogo from '@/assets/images/smartPocketLogo.svg';

const VALID_TABS = ['tickets', 'shopping'] as const;
type TabValue = (typeof VALID_TABS)[number];

function SmartPocketContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const rawTab = searchParams.get('tab');
  const activeTab: TabValue = VALID_TABS.includes(rawTab as TabValue)
    ? (rawTab as TabValue)
    : 'tickets';

  const {
    tickets,
    loading: ticketsLoading,
    selectedTicket,
    selectTicket,
    clearSelectedTicket,
    refetchTickets,
    deleteTicket,
  } = useTickets();

  const handleTabChange = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', value);
    router.replace(`?${params.toString()}`, { scroll: false });
  };

  if (ticketsLoading) {
    return <Loader />;
  }

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange}>
      <div className="flex items-center justify-center">
        <TabsList className="w-full sm:max-w-md">
          <TabsTrigger value="tickets">
            <Receipt className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Tickets</span>
          </TabsTrigger>
          <TabsTrigger value="shopping">
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Compras Inteligentes</span>
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="tickets">
        {selectedTicket ? (
          <ReceiptDetail
            ticket={selectedTicket}
            onBack={clearSelectedTicket}
            onDelete={async (id) => {
              await deleteTicket(id);
              clearSelectedTicket();
            }}
            onUpdate={refetchTickets}
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <ReceiptScanner onScanComplete={refetchTickets} />
            <ReceiptList
              tickets={tickets}
              onSelectTicket={selectTicket}
              onDelete={deleteTicket}
            />
          </div>
        )}
      </TabsContent>

      <TabsContent value="shopping">
        <div className="space-y-4">
          <ShoppingDashboard tickets={tickets} />
          <ShoppingRecommendations />
        </div>
      </TabsContent>
    </Tabs>
  );
}

function SmartPocketPremiumGate() {
  return (
    <AccessControl
      allowedRoles={[USER_ROLES.PREMIUM, USER_ROLES.ADMIN]}
      fallback={
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
          <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-brand-soft">
            <Image src={SmartPocketLogo} alt="" width={48} height={48} aria-hidden="true" className="h-12 w-12" />
          </div>
          <h2 className="mb-2 text-headline text-foreground">
            SmartPocket es Premium
          </h2>
          <p className="mb-6 max-w-md text-muted-foreground">
            Accede a funcionalidades avanzadas como el scanner de tickets con IA
            y el dashboard inteligente de compras.
          </p>
          <Button asChild size="lg">
            <a href="/">
              Volver a Personal Wallet
            </a>
          </Button>
        </div>
      }
    >
      <Suspense fallback={<Loader />}>
        <SmartPocketContent />
      </Suspense>
    </AccessControl>
  );
}

export default function SmartPocketPage() {
  return (
    <AuthGuard>
      <SmartPocketPremiumGate />
    </AuthGuard>
  );
}
