'use client';

import { useState, useEffect, type ReactNode } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  RefreshCw,
  Star,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface DolarData {
  casa: string;
  nombre: string;
  compra: number;
  venta: number;
  fechaActualizacion: string;
}

interface CedearData {
  ticker: string;
  price_ars?: number;
  change_ars?: number;
  price_usd?: number;
  change_usd?: number;
  ratio?: number;
}

interface BonoData {
  ticker: string;
  name?: string;
  price_ars?: number;
  change_ars?: number;
  price_usd?: number;
  change_usd?: number;
  ratio?: number;
}

interface AccionData {
  ticker: string;
  price_ars: number;
  change_ars: number;
  price_usd?: number;
  change_usd?: number;
}

interface RawStockData {
  symbol: string;
  c: number;
  pct_change: number;
}

interface CryptoItem {
  instrumentId: number;
  name: string;
  displayName: string;
  iconUrl: string;
  slug: string;
  price: number;
  precision: number;
  aboveDollarPrecision: number;
  deltaPercent: number;
  sellCurrencyId: number;
}

interface CryptoMarketData {
  priceData: {
    price: number;
    officialClosingPrice: number;
    delta: number;
    deltaPercent: number;
  };
  priceHistory: {
    priceDeltas: Record<string, { delta: number; deltaPercent: number }>;
  };
  financialData: {
    cryptoMarketCapitalization: number;
    cryptoVolume24Hours: number;
  };
}

interface CryptoResponse {
  instrumentId: number;
  displayName: string;
  name: string;
  iconUrl: string;
  marketData: CryptoMarketData;
  popular: CryptoItem[];
  trending: CryptoItem[];
  dailyRaisers: CryptoItem[];
  dailyFallers: CryptoItem[];
}

// Dollar quote highlighted in the quotes grid (MEP, as in the Stitch mockup).
const HIGHLIGHTED_DOLAR = 'bolsa';

/** Percent change with a trend icon: success for gains, destructive for losses. */
function ChangeValue({ value, className }: { value: number; className?: string }) {
  return (
    <span
      className={cn(
        'flex items-center justify-end gap-1 font-semibold',
        value >= 0 ? 'text-success' : 'text-destructive',
        className
      )}
    >
      {value >= 0 ? (
        <TrendingUp className='h-3 w-3' aria-hidden='true' />
      ) : (
        <TrendingDown className='h-3 w-3' aria-hidden='true' />
      )}
      {value.toFixed(2)}%
    </span>
  );
}

/** Bordered list of quote rows with a column header; columns align from md up. */
function QuoteList({
  nameLabel,
  priceLabel,
  changeLabel,
  children,
}: {
  nameLabel: string;
  priceLabel: string;
  changeLabel: string;
  children: ReactNode;
}) {
  return (
    <div className='overflow-hidden rounded-md border'>
      <div className='flex items-end justify-between gap-3 border-b bg-muted px-4 py-2 text-label text-muted-foreground'>
        <span>{nameLabel}</span>
        <span className='flex flex-col items-end md:flex-row md:items-center md:gap-6'>
          <span className='md:w-36 md:text-right'>{priceLabel}</span>
          <span className='md:w-24 md:text-right'>{changeLabel}</span>
        </span>
      </div>
      <ul className='divide-y'>{children}</ul>
    </div>
  );
}

/**
 * Price and change of a quote row: stacked on mobile, side by side from md up.
 * `compact` keeps them stacked at every width (narrow columns).
 */
function QuoteValues({
  price,
  change,
  compact = false,
}: {
  price: ReactNode;
  change: ReactNode;
  compact?: boolean;
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 flex-col items-end gap-0.5',
        !compact && 'md:flex-row md:items-center md:gap-6'
      )}
    >
      <span className={cn('text-title-sm text-foreground tabular-nums', !compact && 'md:w-36 md:text-right')}>
        {price}
      </span>
      <span className={cn('flex justify-end text-label tabular-nums', !compact && 'md:w-24 md:text-sm')}>
        {change}
      </span>
    </span>
  );
}

/** Selectable crypto row: icon, names, price and change. */
function CryptoRow({
  crypto,
  selected,
  onSelect,
  change,
  compact = false,
}: {
  crypto: CryptoItem;
  selected: boolean;
  onSelect: (instrumentId: number) => void;
  change: ReactNode;
  compact?: boolean;
}) {
  return (
    <li>
      <button
        type='button'
        onClick={() => onSelect(crypto.instrumentId)}
        className={cn(
          'flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          selected ? 'bg-brand-soft' : 'hover:bg-muted/50'
        )}
      >
        <span className='flex min-w-0 items-center gap-3'>
          <img
            src={crypto.iconUrl}
            alt={crypto.displayName}
            className='h-10 w-10 shrink-0 rounded-full'
          />
          <span className='min-w-0'>
            <span className='block truncate text-title-sm text-foreground'>{crypto.name}</span>
            <span className='block truncate text-label text-muted-foreground'>{crypto.displayName}</span>
          </span>
        </span>
        <QuoteValues
          price={
            <>
              US${' '}{crypto.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: crypto.aboveDollarPrecision })}
            </>
          }
          change={change}
          compact={compact}
        />
      </button>
    </li>
  );
}

export function Market() {
  const [activeTab, setActiveTab] = useState('dolar');
  const [dolarData, setDolarData] = useState<DolarData[]>([]);
  const [cedearData, setCedearData] = useState<CedearData[]>([]);
  const [bonoData, setBonoData] = useState<BonoData[]>([]);
  const [accionData, setAccionData] = useState<AccionData[]>([]);
  const [cryptoData, setCryptoData] = useState<CryptoResponse | null>(null);
  const [selectedCryptoDetail, setSelectedCryptoDetail] = useState<CryptoResponse | null>(null);
  const [loadingCryptoDetail, setLoadingCryptoDetail] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [dolarCCL, setDolarCCL] = useState<number>(1500);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const { toast } = useToast();

  const fetchData = async (type: string) => {
    setLoading(true);
    try {
      console.log(`Fetching ${type} data...`);

      let dolarCCLValue = dolarCCL;
      if (type === 'cedears' || type === 'bonos') {
        try {
          const dolarResponse = await fetch('/api/market?type=dolar');
          if (dolarResponse.ok) {
            const dolarData = await dolarResponse.json();
            const ccl = dolarData.find((d: DolarData) => d.casa === 'contadoconliqui');
            if (ccl) {
              dolarCCLValue = ccl.venta;
              setDolarCCL(dolarCCLValue);
              console.log(`Using dolar CCL: ${dolarCCLValue}`);
            }
          }
        } catch (error) {
          console.error('Error fetching dolar CCL:', error);
        }
      }

      const response = await fetch(`/api/market?type=${type}`);
      console.log(`Response status:`, response.status);

      if (!response.ok) {
        const errorData = await response.json();
        console.error('API Error:', errorData);
        throw new Error(errorData.error || 'Error fetching data');
      }

      const data = await response.json();
      console.log(`Data received for ${type}:`, data);

      if (Array.isArray(data) && data.length > 0) {
        console.log(`First ${type} item structure:`, data[0]);
        console.log(`${type} property keys:`, Object.keys(data[0]));
      }

      switch (type) {
        case 'dolar':
          setDolarData(Array.isArray(data) ? data : []);
          break;
        case 'cedears':
          const mappedCedears = Array.isArray(data) ? data.map((item: Record<string, number | string>) => ({
            ticker: item.symbol as string,
            price_ars: item.c as number,
            change_ars: item.pct_change as number,
            price_usd: undefined,
            change_usd: undefined,
            ratio: undefined,
          })) : [];
          console.log(`Mapped ${mappedCedears.length} CEDEARs. First item:`, mappedCedears[0]);
          setCedearData(mappedCedears);
          break;
        case 'bonos':
          const mappedBonos = Array.isArray(data) ? data.map((item: Record<string, number | string>) => ({
            ticker: item.symbol as string,
            name: item.name as string,
            price_ars: item.c as number,
            change_ars: item.pct_change as number,
            price_usd: undefined,
            change_usd: undefined,
            ratio: undefined,
          })) : [];
          console.log(`Mapped ${mappedBonos.length} Bonos. First item:`, mappedBonos[0]);
          setBonoData(mappedBonos);
          break;
        case 'acciones':
          const rawStocks: RawStockData[] = Array.isArray(data) ? data : [];
          const allSymbols = new Set(rawStocks.map(s => s.symbol));
          const stockMap = new Map<string, AccionData>();

          for (const stock of rawStocks) {
            const symbol = stock.symbol;

            if (symbol.includes('.')) continue;

            if (symbol.endsWith('D')) {
              const baseSymbol = symbol.slice(0, -1);
              if (allSymbols.has(baseSymbol)) continue;

              stockMap.set(symbol, {
                ticker: symbol,
                price_ars: 0,
                change_ars: 0,
                price_usd: stock.c,
                change_usd: stock.pct_change,
              });
              continue;
            }

            stockMap.set(symbol, {
              ticker: symbol,
              price_ars: stock.c,
              change_ars: stock.pct_change,
              price_usd: undefined,
              change_usd: undefined,
            });
          }

          for (const stock of rawStocks) {
            const symbol = stock.symbol;
            if (symbol.endsWith('D') && !symbol.includes('.')) {
              const baseSymbol = symbol.slice(0, -1);
              const existingStock = stockMap.get(baseSymbol);
              if (existingStock) {
                existingStock.price_usd = stock.c;
                existingStock.change_usd = stock.pct_change;
              }
            }
            if (symbol.includes('.D')) {
              const baseSymbol = symbol.replace('.D', '');
              const existingStock = stockMap.get(baseSymbol);
              if (existingStock) {
                existingStock.price_usd = stock.c;
                existingStock.change_usd = stock.pct_change;
              }
            }
          }

          const mappedAcciones = Array.from(stockMap.values())
            .sort((a, b) => a.ticker.localeCompare(b.ticker));
          console.log(`Mapped ${mappedAcciones.length} Acciones. First item:`, mappedAcciones[0]);
          setAccionData(mappedAcciones);
          break;
        case 'crypto':
          setCryptoData(data as CryptoResponse);
          setSelectedCryptoDetail(data as CryptoResponse);
          break;
      }

      console.log(`Successfully loaded ${type} data`);
    } catch (error) {
      console.error(`Error fetching ${type}:`, error);
      toast({
        title: 'Error',
        description: `No se pudo obtener la información de ${type}: ${error instanceof Error ? error.message : 'Error desconocido'}`,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab) {
      fetchData(activeTab);
    }
  }, [activeTab]);

  const fetchCryptoDetail = async (instrumentId: number) => {
    setLoadingCryptoDetail(true);
    try {
      const response = await fetch(`/api/market?type=crypto&instrumentId=${instrumentId}`);
      if (!response.ok) throw new Error('Error fetching crypto detail');
      const data = await response.json();
      setSelectedCryptoDetail(data as CryptoResponse);
    } catch (error) {
      console.error('Error fetching crypto detail:', error);
      toast({
        title: 'Error',
        description: 'No se pudo obtener el detalle de la crypto',
        variant: 'destructive',
      });
    } finally {
      setLoadingCryptoDetail(false);
    }
  };

  const filterData = <T extends { ticker?: string; nombre?: string; name?: string }>(
    data: T[]
  ) => {
    if (!searchTerm) return data;
    return data.filter((item) => {
      const searchString =
        item.ticker?.toLowerCase() ||
        item.nombre?.toLowerCase() ||
        item.name?.toLowerCase() ||
        '';
      return searchString.includes(searchTerm.toLowerCase());
    });
  };

  return (
    <div className='space-y-6'>
      <Card>
        <CardHeader>
          <div className='flex flex-wrap items-start justify-between gap-3'>
            <div className='min-w-0'>
              <CardTitle className='flex items-center gap-2'>
                <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-primary'>
                  <DollarSign className='h-5 w-5' aria-hidden='true' />
                </span>
                Mercado en Tiempo Real
              </CardTitle>
              <CardDescription className='mt-1'>
                Información actualizada del mercado financiero argentino
              </CardDescription>
            </div>
            <Button
              onClick={() => fetchData(activeTab)}
              variant='outline'
              disabled={loading}
              aria-label='Actualizar datos del mercado'
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Actualizar
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className='flex w-full justify-start overflow-x-auto scrollbar-none [&>button]:w-auto [&>button]:flex-1 [&>button]:shrink-0'>
              <TabsTrigger value='dolar'>Dólar</TabsTrigger>
              <TabsTrigger value='cedears'>CEDEARs</TabsTrigger>
              <TabsTrigger value='bonos'>Bonos</TabsTrigger>
              <TabsTrigger value='acciones'>Acciones</TabsTrigger>
              <TabsTrigger value='crypto'>Crypto</TabsTrigger>
            </TabsList>

            <TabsContent value='dolar' className='space-y-4'>
              <div className='grid grid-cols-2 gap-3 lg:grid-cols-3'>
                {dolarData.map((dolar) => {
                  const highlighted = dolar.casa === HIGHLIGHTED_DOLAR;
                  return (
                    <div
                      key={dolar.casa}
                      className={cn(
                        'min-w-0 space-y-3 rounded-md p-3 sm:p-4',
                        highlighted ? 'border border-brand-border bg-brand-soft' : 'bg-muted'
                      )}
                    >
                      <div className={cn('truncate text-title-sm', highlighted ? 'text-primary' : 'text-foreground')}>
                        {dolar.nombre}
                      </div>
                      <div className='space-y-1'>
                        <div className='flex flex-wrap items-baseline justify-between gap-x-2'>
                          <span className='text-label text-muted-foreground'>Compra</span>
                          <span className='text-title-sm text-foreground tabular-nums'>
                            ${' '}{dolar.compra.toLocaleString()}
                          </span>
                        </div>
                        <div className='flex flex-wrap items-baseline justify-between gap-x-2'>
                          <span className='text-label text-muted-foreground'>Venta</span>
                          <span className='text-title-sm text-foreground tabular-nums'>
                            ${' '}{dolar.venta.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </TabsContent>

            <TabsContent value='cedears' className='space-y-4'>
              <div>
                <label htmlFor='search-cedears' className='sr-only'>Buscar CEDEARs</label>
                <Input
                  id='search-cedears'
                  name='search-cedears'
                  type='search'
                  placeholder='Buscar por ticker…'
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  autoComplete='off'
                  spellCheck={false}
                />
              </div>
              <QuoteList nameLabel='Ticker' priceLabel='Precio ARS' changeLabel='Cambio %'>
                {filterData(cedearData).slice(0, 20).map((cedear) => (
                  <li
                    key={cedear.ticker}
                    className='flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/50'
                  >
                    <span className='min-w-0 truncate text-title-sm text-foreground'>
                      {cedear.ticker}
                    </span>
                    <QuoteValues
                      price={<>${' '}{cedear.price_ars?.toLocaleString() || '-'}</>}
                      change={cedear.change_ars !== undefined ? <ChangeValue value={cedear.change_ars} /> : '-'}
                    />
                  </li>
                ))}
              </QuoteList>
            </TabsContent>

            <TabsContent value='bonos' className='space-y-4'>
              <div>
                <label htmlFor='search-bonos' className='sr-only'>Buscar Bonos</label>
                <Input
                  id='search-bonos'
                  name='search-bonos'
                  type='search'
                  placeholder='Buscar por ticker…'
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  autoComplete='off'
                  spellCheck={false}
                />
              </div>
              <QuoteList nameLabel='Ticker' priceLabel='Precio ARS' changeLabel='Cambio %'>
                {filterData(bonoData).map((bono) => (
                  <li
                    key={bono.ticker}
                    className='flex min-h-14 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/50'
                  >
                    <span className='min-w-0 truncate text-title-sm text-foreground'>
                      {bono.ticker}
                    </span>
                    <QuoteValues
                      price={<>${' '}{bono.price_ars?.toLocaleString() || '-'}</>}
                      change={bono.change_ars !== undefined ? <ChangeValue value={bono.change_ars} /> : '-'}
                    />
                  </li>
                ))}
              </QuoteList>
            </TabsContent>

            <TabsContent value='acciones' className='space-y-4'>
              <div>
                <label htmlFor='search-acciones' className='sr-only'>Buscar Acciones</label>
                <Input
                  id='search-acciones'
                  name='search-acciones'
                  type='search'
                  placeholder='Buscar por ticker…'
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  autoComplete='off'
                  spellCheck={false}
                />
              </div>
              <div className='overflow-x-auto rounded-md border'>
                <table className='w-full text-sm'>
                  <thead className='border-b bg-muted text-label text-muted-foreground'>
                    <tr>
                      <th
                        className='cursor-pointer select-none px-4 py-3 text-left font-medium transition-colors hover:text-foreground'
                        onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
                      >
                        <span className='flex items-center gap-1'>
                          Ticker
                          <span className='text-label'>{sortOrder === 'asc' ? '↑' : '↓'}</span>
                        </span>
                      </th>
                      <th className='whitespace-nowrap px-4 py-3 text-right font-medium'>Precio ARS</th>
                      <th className='whitespace-nowrap px-4 py-3 text-right font-medium'>Cambio ARS</th>
                      <th className='whitespace-nowrap px-4 py-3 text-right font-medium'>$ Precio USD</th>
                      <th className='whitespace-nowrap px-4 py-3 text-right font-medium'>$ Cambio USD</th>
                    </tr>
                  </thead>
                  <tbody className='divide-y'>
                    {filterData(accionData)
                      .sort((a, b) => sortOrder === 'asc'
                        ? a.ticker.localeCompare(b.ticker)
                        : b.ticker.localeCompare(a.ticker))
                      .map((accion) => (
                      <tr
                        key={accion.ticker}
                        className='transition-colors hover:bg-muted/50'
                      >
                        <td className='h-14 px-4 py-3 text-title-sm text-foreground'>
                          {accion.ticker}
                        </td>
                        <td className='whitespace-nowrap px-4 py-3 text-right font-medium text-foreground tabular-nums'>
                          {accion.price_ars > 0
                            ? `$${' '}${accion.price_ars.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
                            : '-'}
                        </td>
                        <td className='whitespace-nowrap px-4 py-3 text-right tabular-nums'>
                          {accion.price_ars > 0 ? (
                            <ChangeValue value={accion.change_ars} />
                          ) : '-'}
                        </td>
                        <td className='whitespace-nowrap px-4 py-3 text-right font-medium text-foreground tabular-nums'>
                          {accion.price_usd !== undefined
                            ? `US$${' '}${accion.price_usd.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`
                            : '-'}
                        </td>
                        <td className='whitespace-nowrap px-4 py-3 text-right tabular-nums'>
                          {accion.change_usd !== undefined ? (
                            <ChangeValue value={accion.change_usd} />
                          ) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            <TabsContent value='crypto' className='space-y-6'>
              {cryptoData && (
                <>
                  {/* Dynamic Hero Card */}
                  {selectedCryptoDetail && (
                    <div className={`rounded-md border p-4 transition-opacity ${loadingCryptoDetail ? 'opacity-50' : ''}`}>
                      <div className='flex flex-col gap-3 md:flex-row md:items-center md:justify-between'>
                        <div className='flex min-w-0 items-center gap-3'>
                          <img
                            src={selectedCryptoDetail.iconUrl}
                            alt={selectedCryptoDetail.displayName}
                            className='h-10 w-10 shrink-0 rounded-full'
                          />
                          <div className='min-w-0'>
                            <div className='truncate text-title text-foreground'>{selectedCryptoDetail.displayName}</div>
                            <div className='truncate text-sm text-muted-foreground'>{selectedCryptoDetail.name}</div>
                          </div>
                          {loadingCryptoDetail && (
                            <RefreshCw className='h-4 w-4 shrink-0 animate-spin text-subtle' aria-hidden='true' />
                          )}
                        </div>
                        <div className='md:text-right'>
                          <div className='text-headline text-foreground tabular-nums'>
                            US${' '}{selectedCryptoDetail.marketData.priceData.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                          <ChangeValue
                            value={selectedCryptoDetail.marketData.priceData.deltaPercent}
                            className='justify-start text-sm md:justify-end'
                          />
                        </div>
                      </div>
                      <div className='mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4'>
                        {selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneWeek && (
                          <div className='rounded-md bg-muted p-2 text-center'>
                            <div className='text-label text-muted-foreground'>7 días</div>
                            <div className={`font-semibold tabular-nums ${selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneWeek.deltaPercent >= 0 ? 'text-success' : 'text-destructive'}`}>
                              {selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneWeek.deltaPercent.toFixed(2)}%
                            </div>
                          </div>
                        )}
                        {selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneMonth && (
                          <div className='rounded-md bg-muted p-2 text-center'>
                            <div className='text-label text-muted-foreground'>30 días</div>
                            <div className={`font-semibold tabular-nums ${selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneMonth.deltaPercent >= 0 ? 'text-success' : 'text-destructive'}`}>
                              {selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneMonth.deltaPercent.toFixed(2)}%
                            </div>
                          </div>
                        )}
                        {selectedCryptoDetail.marketData.priceHistory.priceDeltas.SixMonths && (
                          <div className='rounded-md bg-muted p-2 text-center'>
                            <div className='text-label text-muted-foreground'>6 meses</div>
                            <div className={`font-semibold tabular-nums ${selectedCryptoDetail.marketData.priceHistory.priceDeltas.SixMonths.deltaPercent >= 0 ? 'text-success' : 'text-destructive'}`}>
                              {selectedCryptoDetail.marketData.priceHistory.priceDeltas.SixMonths.deltaPercent.toFixed(2)}%
                            </div>
                          </div>
                        )}
                        {selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneYear && (
                          <div className='rounded-md bg-muted p-2 text-center'>
                            <div className='text-label text-muted-foreground'>1 año</div>
                            <div className={`font-semibold tabular-nums ${selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneYear.deltaPercent >= 0 ? 'text-success' : 'text-destructive'}`}>
                              {selectedCryptoDetail.marketData.priceHistory.priceDeltas.OneYear.deltaPercent.toFixed(2)}%
                            </div>
                          </div>
                        )}
                      </div>
                      <div className='mt-3 grid grid-cols-2 gap-3 text-sm'>
                        <div className='rounded-md bg-muted p-2 text-center'>
                          <div className='text-label text-muted-foreground'>Market Cap</div>
                          <div className='font-semibold text-foreground tabular-nums'>
                            US${' '}{(selectedCryptoDetail.marketData.financialData.cryptoMarketCapitalization / 1e9).toFixed(1)}B
                          </div>
                        </div>
                        <div className='rounded-md bg-muted p-2 text-center'>
                          <div className='text-label text-muted-foreground'>Volumen 24h</div>
                          <div className='font-semibold text-foreground tabular-nums'>
                            US${' '}{(selectedCryptoDetail.marketData.financialData.cryptoVolume24Hours / 1e9).toFixed(1)}B
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Popular Cryptos */}
                  <section>
                    <h3 className='mb-3 flex items-center gap-1 text-title-sm text-muted-foreground'>
                      <Star className='h-4 w-4' aria-hidden='true' />
                      Populares
                    </h3>
                    <QuoteList nameLabel='Crypto' priceLabel='Precio USD' changeLabel='Cambio %'>
                      {cryptoData.popular.map((crypto) => (
                        <CryptoRow
                          key={crypto.instrumentId}
                          crypto={crypto}
                          selected={selectedCryptoDetail?.instrumentId === crypto.instrumentId}
                          onSelect={fetchCryptoDetail}
                          change={<ChangeValue value={crypto.deltaPercent} />}
                        />
                      ))}
                    </QuoteList>
                  </section>

                  {/* Trending */}
                  {cryptoData.trending.length > 0 && (
                    <section>
                      <h3 className='mb-3 flex items-center gap-1 text-title-sm text-muted-foreground'>
                        <TrendingUp className='h-4 w-4' aria-hidden='true' />
                        Tendencias
                      </h3>
                      <QuoteList nameLabel='Crypto' priceLabel='Precio USD' changeLabel='Cambio %'>
                        {cryptoData.trending.map((crypto) => (
                          <CryptoRow
                            key={crypto.instrumentId}
                            crypto={crypto}
                            selected={selectedCryptoDetail?.instrumentId === crypto.instrumentId}
                            onSelect={fetchCryptoDetail}
                            change={<ChangeValue value={crypto.deltaPercent} />}
                          />
                        ))}
                      </QuoteList>
                    </section>
                  )}

                  {/* Daily Raisers & Fallers */}
                  <div className='grid grid-cols-1 gap-6 md:grid-cols-2'>
                    {cryptoData.dailyRaisers.length > 0 && (
                      <section>
                        <h3 className='mb-3 flex items-center gap-1 text-title-sm text-muted-foreground'>
                          <TrendingUp className='h-4 w-4 text-success' aria-hidden='true' />
                          Mayores subas del día
                        </h3>
                        <ul className='divide-y overflow-hidden rounded-md border'>
                          {cryptoData.dailyRaisers.map((crypto) => (
                            <CryptoRow
                              key={crypto.instrumentId}
                              crypto={crypto}
                              selected={selectedCryptoDetail?.instrumentId === crypto.instrumentId}
                              onSelect={fetchCryptoDetail}
                              compact
                              change={
                                <Badge variant='success' className='tabular-nums'>
                                  +{crypto.deltaPercent.toFixed(2)}%
                                </Badge>
                              }
                            />
                          ))}
                        </ul>
                      </section>
                    )}

                    {cryptoData.dailyFallers.length > 0 && (
                      <section>
                        <h3 className='mb-3 flex items-center gap-1 text-title-sm text-muted-foreground'>
                          <TrendingDown className='h-4 w-4 text-destructive' aria-hidden='true' />
                          Mayores bajas del día
                        </h3>
                        <ul className='divide-y overflow-hidden rounded-md border'>
                          {cryptoData.dailyFallers.map((crypto) => (
                            <CryptoRow
                              key={crypto.instrumentId}
                              crypto={crypto}
                              selected={selectedCryptoDetail?.instrumentId === crypto.instrumentId}
                              onSelect={fetchCryptoDetail}
                              compact
                              change={
                                <Badge variant='destructive' className='tabular-nums'>
                                  {crypto.deltaPercent.toFixed(2)}%
                                </Badge>
                              }
                            />
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                </>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
    </div>
  );
}
