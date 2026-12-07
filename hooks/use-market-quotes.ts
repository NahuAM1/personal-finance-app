'use client';

import { useCallback, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import {
  mapAcciones,
  mapBonos,
  mapCedears,
  type AccionQuote,
  type BonoQuote,
  type CedearQuote,
  type CryptoResponse,
  type DolarQuote,
  type MarketQuoteType,
} from '@/lib/investments/market-quotes';

interface UseMarketQuotesOptions {
  /** Show a destructive toast when a request fails (the full Market). Defaults to true. */
  notifyErrors?: boolean;
}

/**
 * Quotes from /api/market, shared by the full Market and the Inversiones market summary.
 * Each `fetchQuotes(type)` call refreshes one quote type; failures are kept per type in `errors`.
 */
export function useMarketQuotes({ notifyErrors = true }: UseMarketQuotesOptions = {}) {
  const [dolar, setDolar] = useState<DolarQuote[]>([]);
  const [cedears, setCedears] = useState<CedearQuote[]>([]);
  const [bonos, setBonos] = useState<BonoQuote[]>([]);
  const [acciones, setAcciones] = useState<AccionQuote[]>([]);
  const [crypto, setCrypto] = useState<CryptoResponse | null>(null);
  const [dolarCCL, setDolarCCL] = useState<number>(1500);
  const [pending, setPending] = useState(0);
  const [errors, setErrors] = useState<Partial<Record<MarketQuoteType, string>>>({});
  const { toast } = useToast();

  const fetchQuotes = useCallback(
    async (type: MarketQuoteType) => {
      setPending((count) => count + 1);
      try {
        // CEDEARs and bonds read the CCL dollar first, as the Market always did.
        if (type === 'cedears' || type === 'bonos') {
          try {
            const dolarResponse = await fetch('/api/market?type=dolar');
            if (dolarResponse.ok) {
              const dolarData: DolarQuote[] = await dolarResponse.json();
              const ccl = dolarData.find((d) => d.casa === 'contadoconliqui');
              if (ccl) setDolarCCL(ccl.venta);
            }
          } catch (error) {
            console.error('Error fetching dolar CCL:', error);
          }
        }

        const response = await fetch(`/api/market?type=${type}`);
        if (!response.ok) {
          const errorData = await response.json();
          console.error('API Error:', errorData);
          throw new Error(errorData.error || 'Error fetching data');
        }

        const data = await response.json();
        switch (type) {
          case 'dolar':
            setDolar(Array.isArray(data) ? data : []);
            break;
          case 'cedears':
            setCedears(mapCedears(data));
            break;
          case 'bonos':
            setBonos(mapBonos(data));
            break;
          case 'acciones':
            setAcciones(mapAcciones(data));
            break;
          case 'crypto':
            setCrypto(data as CryptoResponse);
            break;
        }
        setErrors((prev) => {
          if (!(type in prev)) return prev;
          const next = { ...prev };
          delete next[type];
          return next;
        });
      } catch (error) {
        console.error(`Error fetching ${type}:`, error);
        const message = error instanceof Error ? error.message : 'Error desconocido';
        setErrors((prev) => ({ ...prev, [type]: message }));
        if (notifyErrors) {
          toast({
            title: 'Error',
            description: `No se pudo obtener la información de ${type}: ${message}`,
            variant: 'destructive',
          });
        }
      } finally {
        setPending((count) => count - 1);
      }
    },
    [notifyErrors, toast]
  );

  return {
    dolar,
    cedears,
    bonos,
    acciones,
    crypto,
    dolarCCL,
    loading: pending > 0,
    errors,
    fetchQuotes,
  };
}
