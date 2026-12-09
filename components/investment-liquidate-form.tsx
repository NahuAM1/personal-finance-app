'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NumericInput } from '@/components/ui/numeric-input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { format, differenceInDays } from 'date-fns';
import { es } from 'date-fns/locale/es';
import type { Investment } from '@/types/database';
import { TrendingUp, Calendar, DollarSign, Percent } from 'lucide-react';
import { AmountWithCurrencyInput } from '@/components/currency/amount-with-currency-input';
import { RateInput } from '@/components/currency/rate-input';
import { useCurrency } from '@/hooks/use-currency';
import { isSupportedCurrency } from '@/lib/currency/currencies';
import type { RateSource } from '@/lib/currency/money';
import { emptyMoneyInput, moneyInputToFields, parseDecimal, type MoneyInputState } from '@/lib/currency/money-input';

interface InvestmentLiquidateFormProps {
  investments: Investment[];
  onLiquidate: (investmentId: string, actualReturn: number) => void;
  onCurrencySale: (investmentId: string, unitsSold: number, sellExchangeRate: number) => void;
  /** Active investment selected when the form opens, e.g. from a holding's detail. */
  initialInvestmentId?: string;
}

/** Proceeds default to the currency the investment is held in. */
function receivedFor(investment: Investment | undefined, baseCurrency: string): MoneyInputState {
  return {
    ...emptyMoneyInput(),
    currency: investment && investment.currency !== baseCurrency ? investment.currency : null,
  };
}

function sellRateSourceFor(investment: Investment | undefined): RateSource {
  return investment && isSupportedCurrency(investment.currency) ? 'auto' : 'manual';
}

const investmentTypeLabels: Record<string, string> = {
  plazo_fijo: 'Plazo Fijo',
  fci: 'FCI',
  bonos: 'Bonos',
  acciones: 'Acciones',
  crypto: 'Crypto',
  letras: 'Letras',
  cedears: 'CEDEARs',
  cauciones: 'Cauciones',
  fondos_comunes_inversion: 'Fondos Comunes de Inversión',
  compra_divisas: 'Compra de Divisas',
};

export function InvestmentLiquidateForm({
  investments,
  onLiquidate,
  onCurrencySale,
  initialInvestmentId,
}: InvestmentLiquidateFormProps) {
  const { baseCurrency, format: formatCurrency } = useCurrency();
  const activeInvestments = investments.filter((inv) => !inv.is_liquidated);
  // Read once on mount: the preselected investment initialises the selection like choosing it.
  const initialInvestment = initialInvestmentId
    ? activeInvestments.find((inv) => inv.id === initialInvestmentId)
    : undefined;

  const [selectedInvestment, setSelectedInvestment] = useState(initialInvestment?.id ?? '');
  // For regular investments: total amount received (any currency, converted to the base)
  const [received, setReceived] = useState<MoneyInputState>(() =>
    initialInvestment ? receivedFor(initialInvestment, baseCurrency) : emptyMoneyInput()
  );
  const [sellRateSource, setSellRateSource] = useState<RateSource>(() =>
    initialInvestment ? sellRateSourceFor(initialInvestment) : 'auto'
  );
  const today = format(new Date(), 'yyyy-MM-dd');
  // For currency investments
  const [unitsToSell, setUnitsToSell] = useState('');
  const [sellExchangeRate, setSellExchangeRate] = useState('');

  const selectedInvestmentData = activeInvestments.find(
    (inv) => inv.id === selectedInvestment
  );

  const isCurrencyInvestment = selectedInvestmentData?.investment_type === 'compra_divisas';
  const heldCurrency = selectedInvestmentData?.currency ?? baseCurrency;
  const sellsBaseCurrency = heldCurrency === baseCurrency;
  const effectiveSellRate = sellsBaseCurrency ? '1' : sellExchangeRate;
  const receivedFields = moneyInputToFields(received, baseCurrency);
  const receivedBase = receivedFields ? receivedFields.amount : 0;

  // Calculate total currency units available
  const totalCurrencyUnits = isCurrencyInvestment && selectedInvestmentData?.exchange_rate
    ? selectedInvestmentData.amount / selectedInvestmentData.exchange_rate
    : 0;

  // Calculate profit/loss for currency investments
  const currencySaleAmount = unitsToSell && effectiveSellRate
    ? Number.parseFloat(unitsToSell) * Number.parseFloat(effectiveSellRate)
    : 0;

  // Calculate the proportional cost of the units being sold
  const proportionalCost = isCurrencyInvestment && selectedInvestmentData?.exchange_rate && unitsToSell
    ? Number.parseFloat(unitsToSell) * selectedInvestmentData.exchange_rate
    : 0;

  const currencyReturn = currencySaleAmount - proportionalCost;

  // Calculate profit/loss for regular investments
  const regularReturn = receivedFields && selectedInvestmentData
    ? receivedBase - selectedInvestmentData.amount
    : 0;

  const handleLiquidate = () => {
    if (!selectedInvestment || !selectedInvestmentData) return;

    if (isCurrencyInvestment) {
      if (!unitsToSell || !effectiveSellRate) return;
      // Use the new currency sale function that handles partial sales
      onCurrencySale(
        selectedInvestment,
        Number.parseFloat(unitsToSell),
        Number.parseFloat(effectiveSellRate)
      );
    } else {
      if (!receivedFields) return;
      onLiquidate(selectedInvestment, regularReturn);
    }

    // Reset form
    setSelectedInvestment('');
    setReceived(emptyMoneyInput());
    setUnitsToSell('');
    setSellExchangeRate('');
    setSellRateSource('auto');
  };

  // Set all units when selecting currency investment
  const handleSetAllUnits = () => {
    setUnitsToSell(totalCurrencyUnits.toFixed(2));
  };

  if (activeInvestments.length === 0) {
    return (
      <div className='flex flex-col items-center py-8 text-center'>
        <span className='mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground'>
          <TrendingUp className='h-7 w-7' />
        </span>
        <h3 className='mb-2 text-title text-foreground'>
          No hay inversiones activas
        </h3>
        <p className='text-sm text-muted-foreground'>
          Creá una inversión desde la pestaña &quot;Nueva&quot;
        </p>
      </div>
    );
  }

  return (
    <div className='space-y-6'>
      <div className='grid gap-6 lg:grid-cols-2 lg:items-start'>
        {/* Left column: choose the investment and review it */}
        <div className='min-w-0 space-y-4'>
          <div className='space-y-2'>
            <Label htmlFor='investment-select'>Selecciona la inversión a liquidar</Label>
            <Select
              value={selectedInvestment}
              onValueChange={(value) => {
                setSelectedInvestment(value);
                const chosen = activeInvestments.find((inv) => inv.id === value);
                setReceived(receivedFor(chosen, baseCurrency));
                setUnitsToSell('');
                setSellExchangeRate('');
                setSellRateSource(sellRateSourceFor(chosen));
              }}
            >
              <SelectTrigger id='investment-select'>
                <SelectValue placeholder='Elige la inversión' />
              </SelectTrigger>
              <SelectContent>
                {activeInvestments.map((investment) => {
                  const isMatured = investment.maturity_date
                    ? new Date() >= new Date(investment.maturity_date)
                    : false;
                  return (
                    <SelectItem key={investment.id} value={investment.id}>
                      <div className='flex items-center justify-between gap-4 w-full'>
                        <span className='font-medium'>{investment.description}</span>
                        <span className='text-label text-muted-foreground'>
                          {investmentTypeLabels[investment.investment_type]}
                        </span>
                        <span className='font-semibold tabular-nums'>
                          {formatCurrency(investment.amount)}
                        </span>
                        {isMatured && <span className='text-label font-semibold text-success'>✓ Vencida</span>}
                      </div>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          {selectedInvestmentData && (
            <div className='space-y-3 rounded-md border p-4'>
              <div className='flex items-center justify-between gap-3'>
                <span className='text-sm text-muted-foreground'>
                  Inversión:
                </span>
                <span className='min-w-0 break-words text-right font-medium text-foreground'>
                  {selectedInvestmentData.description}
                </span>
              </div>

              <div className='flex items-center justify-between gap-3'>
                <span className='text-sm text-muted-foreground'>
                  Tipo:
                </span>
                <span className='font-medium text-foreground'>
                  {investmentTypeLabels[selectedInvestmentData.investment_type]}
                </span>
              </div>

              <div className='flex items-center justify-between gap-3'>
                <span className='flex items-center gap-1 text-sm text-muted-foreground'>
                  <DollarSign className='h-4 w-4' />
                  Capital Invertido:
                </span>
                <span className='font-medium text-foreground tabular-nums'>
                  {formatCurrency(selectedInvestmentData.amount)}
                </span>
              </div>

              <div className='flex items-center justify-between gap-3'>
                <span className='flex items-center gap-1 text-sm text-muted-foreground'>
                  <Calendar className='h-4 w-4' />
                  Inicio:
                </span>
                <span className='font-medium text-foreground'>
                  {format(new Date(selectedInvestmentData.start_date), "dd 'de' MMMM, yyyy", { locale: es })}
                </span>
              </div>

              {selectedInvestmentData.maturity_date && (
                <div className='flex items-center justify-between gap-3'>
                  <span className='flex items-center gap-1 text-sm text-muted-foreground'>
                    <Calendar className='h-4 w-4' />
                    Vencimiento:
                  </span>
                  <span className='font-medium text-foreground'>
                    {format(new Date(selectedInvestmentData.maturity_date), "dd 'de' MMMM, yyyy", { locale: es })}
                  </span>
                </div>
              )}

              {selectedInvestmentData.annual_rate && (
                <div className='flex items-center justify-between gap-3'>
                  <span className='flex items-center gap-1 text-sm text-muted-foreground'>
                    <Percent className='h-4 w-4' />
                    TNA:
                  </span>
                  <span className='font-medium text-foreground tabular-nums'>
                    {selectedInvestmentData.annual_rate}%
                  </span>
                </div>
              )}

              {/* Currency specific info */}
              {isCurrencyInvestment && selectedInvestmentData.currency && selectedInvestmentData.exchange_rate && (
                <>
                  <div className='flex items-center justify-between gap-3'>
                    <span className='text-sm text-muted-foreground'>
                      Divisa:
                    </span>
                    <span className='font-medium text-foreground'>
                      {selectedInvestmentData.currency}
                    </span>
                  </div>
                  <div className='flex items-center justify-between gap-3'>
                    <span className='text-sm text-muted-foreground'>
                      TC Compra:
                    </span>
                    <span className='font-medium text-foreground tabular-nums'>
                      {formatCurrency(selectedInvestmentData.exchange_rate)}
                    </span>
                  </div>
                  <div className='flex items-center justify-between gap-3'>
                    <span className='text-sm text-muted-foreground'>
                      Unidades Disponibles:
                    </span>
                    <span className='font-semibold text-primary tabular-nums'>
                      {totalCurrencyUnits.toLocaleString('es-AR', { minimumFractionDigits: 2 })} {selectedInvestmentData.currency}
                    </span>
                  </div>
                </>
              )}

              {!isCurrencyInvestment && selectedInvestmentData.estimated_return > 0 && (
                <div className='border-t pt-3'>
                  <div className='flex items-center justify-between gap-3 text-sm'>
                    <span className='text-muted-foreground'>
                      Ganancia estimada:
                    </span>
                    <span className='font-semibold text-success tabular-nums'>
                      +{formatCurrency(selectedInvestmentData.estimated_return)}
                    </span>
                  </div>
                </div>
              )}

              <div className='text-label text-muted-foreground'>
                Días transcurridos: {differenceInDays(new Date(), new Date(selectedInvestmentData.start_date))}
              </div>
            </div>
          )}
        </div>

        {/* Right column: sale data, result preview and confirmation */}
        <div className='min-w-0 space-y-4'>
          {/* Currency Investment Liquidation Form */}
          {selectedInvestment && isCurrencyInvestment && selectedInvestmentData && (
            <div className='space-y-4'>
              <div className='space-y-2'>
                <div className='flex items-center justify-between gap-3'>
                  <Label htmlFor='units-to-sell'>Cantidad de {selectedInvestmentData.currency} a vender</Label>
                  <Button
                    type='button'
                    variant='outline'
                    onClick={handleSetAllUnits}
                  >
                    Vender todo
                  </Button>
                </div>
                <NumericInput
                  id='units-to-sell'
                  placeholder={`Máx: ${totalCurrencyUnits.toFixed(2)}`}
                  value={unitsToSell}
                  onChange={(e) => {
                    const value = Number.parseFloat(e.target.value);
                    if (value > totalCurrencyUnits) {
                      setUnitsToSell(totalCurrencyUnits.toFixed(2));
                    } else {
                      setUnitsToSell(e.target.value);
                    }
                  }}
                  max={totalCurrencyUnits}
                  required
                />
              </div>

              <RateInput
                currency={heldCurrency}
                value={{ rate: sellExchangeRate, rateSource: sellRateSource }}
                onChange={(next) => {
                  setSellExchangeRate(next.rate);
                  setSellRateSource(next.rateSource);
                }}
                date={today}
                amount={null}
                idPrefix='sell'
                autoFetch={isSupportedCurrency(heldCurrency)}
                hideEquivalent
              />

              {unitsToSell && effectiveSellRate && Number.parseFloat(effectiveSellRate) > 0 && Number.parseFloat(unitsToSell) > 0 && (
                <div className='space-y-2 rounded-md bg-muted p-4'>
                  <div className='flex items-center justify-between gap-3 text-sm'>
                    <span className='text-muted-foreground'>
                      Vendiendo:
                    </span>
                    <span className='font-medium text-foreground tabular-nums'>
                      {Number.parseFloat(unitsToSell).toLocaleString('es-AR', { minimumFractionDigits: 2 })} {selectedInvestmentData.currency}
                    </span>
                  </div>
                  <div className='flex items-center justify-between gap-3 text-sm'>
                    <span className='text-muted-foreground'>
                      Costo proporcional:
                    </span>
                    <span className='font-medium text-foreground tabular-nums'>
                      {formatCurrency(proportionalCost)}
                    </span>
                  </div>
                  <div className='flex items-center justify-between gap-3 text-sm'>
                    <span className='text-muted-foreground'>
                      Monto a recibir:
                    </span>
                    <span className='font-medium text-foreground tabular-nums'>
                      {formatCurrency(currencySaleAmount)}
                    </span>
                  </div>
                  <div className='border-t' />
                  <div className='flex items-center justify-between gap-3'>
                    <span className='font-semibold text-foreground'>
                      {currencyReturn >= 0 ? 'Ganancia:' : 'Pérdida:'}
                    </span>
                    <span className={`text-headline-sm tabular-nums ${currencyReturn >= 0 ? 'text-success' : 'text-destructive'}`}>
                      {currencyReturn >= 0 ? '+' : ''}{formatCurrency(currencyReturn)}
                    </span>
                  </div>
                  <div className='flex items-center justify-between gap-3 text-label'>
                    <span className='text-muted-foreground'>
                      Variación TC:
                    </span>
                    <span className={`tabular-nums ${currencyReturn >= 0 ? 'text-success' : 'text-destructive'}`}>
                      {(((Number.parseFloat(effectiveSellRate) - (selectedInvestmentData.exchange_rate || 0)) / (selectedInvestmentData.exchange_rate || 1)) * 100).toFixed(2)}%
                    </span>
                  </div>
                  {/* Show remaining units if partial sale */}
                  {Number.parseFloat(unitsToSell) < totalCurrencyUnits && (
                    <>
                      <div className='border-t' />
                      <div className='flex items-center justify-between gap-3 rounded-md bg-card p-2 text-sm'>
                        <span className='font-medium text-muted-foreground'>
                          Unidades restantes:
                        </span>
                        <span className='font-semibold text-foreground tabular-nums'>
                          {(totalCurrencyUnits - Number.parseFloat(unitsToSell)).toLocaleString('es-AR', { minimumFractionDigits: 2 })} {selectedInvestmentData.currency}
                        </span>
                      </div>
                      <p className='text-center text-label text-muted-foreground'>
                        La inversión permanecerá activa con las unidades restantes
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Regular Investment Liquidation Form */}
          {selectedInvestment && !isCurrencyInvestment && selectedInvestmentData && (
            <div className='space-y-4'>
              <div className='space-y-2'>
                <AmountWithCurrencyInput
                  idPrefix='total-received'
                  label='Monto Total Recibido'
                  value={received}
                  onChange={setReceived}
                  date={today}
                />
                <p className='text-label text-muted-foreground'>
                  Ingresa el monto total que recibiste (capital + intereses/ganancias)
                </p>
              </div>

              {receivedFields && receivedFields.original_amount > 0 && (
                <div className='space-y-2 rounded-md bg-muted p-4'>
                  <div className='flex items-center justify-between gap-3 text-sm'>
                    <span className='text-muted-foreground'>
                      Capital invertido:
                    </span>
                    <span className='font-medium text-foreground tabular-nums'>
                      {formatCurrency(selectedInvestmentData.amount)}
                    </span>
                  </div>
                  <div className='flex items-center justify-between gap-3 text-sm'>
                    <span className='text-muted-foreground'>
                      Total recibido:
                    </span>
                    <span className='font-medium text-foreground tabular-nums'>
                      {formatCurrency(receivedBase)}
                    </span>
                  </div>
                  <div className='border-t' />
                  <div className='flex items-center justify-between gap-3'>
                    <span className='font-semibold text-foreground'>
                      {regularReturn >= 0 ? 'Ganancia:' : 'Pérdida:'}
                    </span>
                    <span className={`text-headline-sm tabular-nums ${regularReturn >= 0 ? 'text-success' : 'text-destructive'}`}>
                      {regularReturn >= 0 ? '+' : ''}{formatCurrency(regularReturn)}
                    </span>
                  </div>
                  {selectedInvestmentData.estimated_return > 0 && (
                    <div className='flex items-center justify-between gap-3 text-label'>
                      <span className='text-muted-foreground'>
                        vs Estimado:
                      </span>
                      <span className={`tabular-nums ${regularReturn >= selectedInvestmentData.estimated_return ? 'text-success' : 'text-warning'}`}>
                        {regularReturn >= selectedInvestmentData.estimated_return ? '+' : ''}
                        {formatCurrency((regularReturn - selectedInvestmentData.estimated_return))}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <Button
            onClick={handleLiquidate}
            disabled={
              !selectedInvestment ||
              (isCurrencyInvestment
                ? (!unitsToSell || !effectiveSellRate || Number.parseFloat(unitsToSell) <= 0)
                : (!receivedFields || receivedFields.original_amount <= 0)
              )
            }
            size='lg'
            className='h-auto min-h-12 w-full whitespace-normal py-3'
          >
            <TrendingUp className='h-4 w-4' />
            {isCurrencyInvestment && unitsToSell && Number.parseFloat(unitsToSell) < totalCurrencyUnits
              ? 'Vender Parcialmente y Registrar Diferencia'
              : 'Liquidar Inversión y Registrar Diferencia'
            }
          </Button>
        </div>
      </div>
    </div>
  );
}
