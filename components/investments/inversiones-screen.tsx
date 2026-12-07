'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { InvestmentForm } from '@/components/investment-form';
import { InvestmentLiquidateForm } from '@/components/investment-liquidate-form';
import { HoldingsSection } from '@/components/investments/holdings-section';
import { InvestmentActionCard } from '@/components/investments/investment-action-card';
import { MarketSummary } from '@/components/investments/market-summary';
import { PortfolioHeroCard } from '@/components/investments/portfolio-hero-card';
import {
  SavingsGoalsSection,
  type SavingsGoalsSectionProps,
} from '@/components/investments/savings-goals-section';
import { useIsDesktop } from '@/components/investments/use-is-desktop';
import { Market } from '@/components/market';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useMarketQuotes } from '@/hooks/use-market-quotes';
import { selectCryptoRows, selectDollarTiles } from '@/lib/investments/market-quotes';
import { summarizePortfolio } from '@/lib/investments/portfolio';
import type { Investment, OmitNew } from '@/types/database';

type InversionesTab = 'ver' | 'nueva' | 'liquidar' | 'mercado';

export interface InversionesScreenProps {
  investments: Investment[];
  expensePlans: SavingsGoalsSectionProps['expensePlans'];
  onAddInvestment: (investment: OmitNew<Investment, 'id' | 'user_id' | 'created_at' | 'updated_at'>) => void;
  onLiquidateInvestment: (investmentId: string, actualReturn: number) => void;
  onSellCurrency: (investmentId: string, unitsSold: number, sellExchangeRate: number) => void;
  onUpdateInvestment: (investmentId: string, updates: Partial<Investment>) => void;
  onDeleteInvestment: (investmentId: string) => void;
  onAddPlan: SavingsGoalsSectionProps['onAddPlan'];
  onUpdatePlan: SavingsGoalsSectionProps['onUpdatePlan'];
  onDeletePlan: SavingsGoalsSectionProps['onDeletePlan'];
}

/**
 * Inversiones as the Stitch screen: portfolio card, Ver / Nueva / Liquidar / Mercado segments
 * (Ver first), holdings and savings goals. Nueva and Liquidar open the existing forms in dialogs.
 * From lg the market summary sits next to the holdings and Mercado shows the full market.
 */
export function InversionesScreen({
  investments,
  expensePlans,
  onAddInvestment,
  onLiquidateInvestment,
  onSellCurrency,
  onUpdateInvestment,
  onDeleteInvestment,
  onAddPlan,
  onUpdatePlan,
  onDeletePlan,
}: InversionesScreenProps) {
  const [tab, setTab] = useState<InversionesTab>('ver');
  const [newOpen, setNewOpen] = useState(false);
  const [liquidateOpen, setLiquidateOpen] = useState(false);
  const [liquidateTarget, setLiquidateTarget] = useState<string | undefined>(undefined);
  const [fullMarket, setFullMarket] = useState(false);
  const isDesktop = useIsDesktop();

  const summary = useMemo(() => summarizePortfolio(investments), [investments]);

  // Quotes load the first time the market is on screen: the Mercado segment, or the desktop side card.
  const { dolar, crypto, loading: quotesLoading, errors: quoteErrors, fetchQuotes } = useMarketQuotes({
    notifyErrors: false,
  });
  const quotesRequested = useRef(false);
  const marketVisible = isDesktop || tab === 'mercado';
  useEffect(() => {
    if (!marketVisible || quotesRequested.current) return;
    quotesRequested.current = true;
    fetchQuotes('dolar');
    fetchQuotes('crypto');
  }, [marketVisible, fetchQuotes]);

  const dollarTiles = useMemo(() => selectDollarTiles(dolar), [dolar]);
  const cryptoRows = useMemo(() => selectCryptoRows(crypto), [crypto]);
  const quotesFailed = Boolean(quoteErrors.dolar || quoteErrors.crypto);
  const retryQuotes = () => {
    if (quoteErrors.dolar) fetchQuotes('dolar');
    if (quoteErrors.crypto) fetchQuotes('crypto');
  };

  const openLiquidate = (investmentId?: string) => {
    setLiquidateTarget(investmentId);
    setLiquidateOpen(true);
  };

  const openFullMarket = () => {
    setTab('mercado');
    setFullMarket(true);
  };

  const marketSummary = (title?: string) => (
    <MarketSummary
      title={title}
      dollarTiles={dollarTiles}
      cryptoRows={cryptoRows}
      loading={quotesLoading}
      failed={quotesFailed}
      onRetry={retryQuotes}
      onOpenFullMarket={openFullMarket}
    />
  );

  return (
    <div className='flex flex-col gap-4 lg:gap-6'>
      <PortfolioHeroCard summary={summary} />

      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value as InversionesTab);
          if (value !== 'mercado') setFullMarket(false);
        }}
        className='flex flex-col gap-4'
      >
        <TabsList className='grid w-full grid-cols-4 lg:max-w-md'>
          <TabsTrigger value='ver'>Ver</TabsTrigger>
          <TabsTrigger value='nueva'>Nueva</TabsTrigger>
          <TabsTrigger value='liquidar'>Liquidar</TabsTrigger>
          <TabsTrigger value='mercado'>Mercado</TabsTrigger>
        </TabsList>

        <TabsContent value='ver' className='mt-0'>
          <div className='grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6'>
            <div className='flex min-w-0 flex-col gap-4'>
              <HoldingsSection
                investments={investments}
                onDelete={onDeleteInvestment}
                onUpdate={onUpdateInvestment}
                onLiquidate={openLiquidate}
                onCreate={() => setNewOpen(true)}
              />
              <SavingsGoalsSection
                expensePlans={expensePlans}
                onAddPlan={onAddPlan}
                onUpdatePlan={onUpdatePlan}
                onDeletePlan={onDeletePlan}
              />
            </div>
            {isDesktop && <aside className='min-w-0 lg:sticky lg:top-24'>{marketSummary('Mercado')}</aside>}
          </div>
        </TabsContent>

        <TabsContent value='nueva' className='mt-0'>
          <InvestmentActionCard
            title='Crear nueva inversión'
            description='Plazo fijo, FCI, bonos, acciones, CEDEARs, crypto o compra de divisas. El dinero quedará congelado hasta que liquides la inversión.'
            actionLabel='Registrar inversión'
            onAction={() => setNewOpen(true)}
          />
        </TabsContent>

        <TabsContent value='liquidar' className='mt-0'>
          <InvestmentActionCard
            title='Rescatar o vender una inversión'
            description={
              summary.activeCount > 0
                ? 'Registrá la liquidación y se crea el movimiento automáticamente: solo la diferencia, como ingreso o gasto.'
                : 'No tenés inversiones activas para liquidar.'
            }
            actionLabel='Liquidar inversión'
            variant='secondary'
            onAction={() => openLiquidate()}
            disabled={summary.activeCount === 0}
          />
        </TabsContent>

        <TabsContent value='mercado' className='mt-0'>
          {isDesktop || fullMarket ? (
            <div className='flex flex-col gap-3'>
              {!isDesktop && (
                <Button variant='ghost' className='self-start' onClick={() => setFullMarket(false)}>
                  <ArrowLeft className='h-4 w-4' aria-hidden='true' />
                  Volver al resumen
                </Button>
              )}
              <Market />
            </div>
          ) : (
            marketSummary()
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className='sm:max-w-3xl lg:max-w-4xl'>
          <DialogHeader>
            <DialogTitle>Registrar nueva inversión</DialogTitle>
            <DialogDescription>El dinero quedará congelado hasta que liquides la inversión</DialogDescription>
          </DialogHeader>
          <InvestmentForm
            onSubmit={(investment) => {
              onAddInvestment(investment);
              setNewOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={liquidateOpen} onOpenChange={setLiquidateOpen}>
        <DialogContent className='sm:max-w-3xl lg:max-w-4xl'>
          <DialogHeader>
            <DialogTitle>Liquidar inversión</DialogTitle>
            <DialogDescription>
              Al liquidar, se registrará solo la diferencia: ganancia como ingreso o pérdida como gasto
            </DialogDescription>
          </DialogHeader>
          <InvestmentLiquidateForm
            key={liquidateTarget ?? 'none'}
            investments={investments}
            initialInvestmentId={liquidateTarget}
            onLiquidate={(investmentId, actualReturn) => {
              onLiquidateInvestment(investmentId, actualReturn);
              setLiquidateOpen(false);
            }}
            onCurrencySale={(investmentId, unitsSold, sellExchangeRate) => {
              onSellCurrency(investmentId, unitsSold, sellExchangeRate);
              setLiquidateOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
