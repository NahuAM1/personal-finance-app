'use client';

import { useState, useEffect, useRef } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Dashboard, type QuickAction } from '@/components/dashboard';
import { NewMovementSheet } from '@/components/new-movement/new-movement-sheet';
import type { MovementKind } from '@/lib/new-movement/draft';
import type { MovementChanges, MovementEditLock } from '@/lib/movement-edit';
import { CreditCardForm } from '@/components/credit-card-form';
import { CreditPaymentFormNew } from '@/components/credit-payment-form-new';
import { CreditCardOverviewNew } from '@/components/credit-card-overview-new';
import { Loans } from '@/components/loans';
import { InversionesScreen } from '@/components/investments/inversiones-screen';
import { History } from '@/components/history';
import { Services } from '@/components/services';
import { Trips } from '@/components/trips/trips';
import { NAVIGATE_TAB_EVENT, DATA_CHANGED_EVENT } from '@/lib/app-events';
import { ReconversionProgress } from '@/components/currency/reconversion-progress';
import {
  BarChart3,
  PlusCircle,
  CreditCard,
  PiggyBank,
  ClipboardList,
  TrendingUp,
  Wallet,
  Receipt,
  Plane,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { AuthGuard } from '@/components/auth-guard';
import * as api from '@/lib/database-api';
import { useToast } from '@/hooks/use-toast';

import type { Transaction, ExpensePlan, CreditPurchase, CreditInstallment, Investment, Loan, LoanPayment, Service, OmitNew } from '@/types/database';
import { USER_ROLES } from '@/types/database';
import { AppTopBar } from '@/components/app-shell/app-top-bar';
import { BottomNav } from '@/components/app-shell/bottom-nav';
import { SideNav } from '@/components/app-shell/side-nav';
import { MoreScreen } from '@/components/app-shell/more-screen';
import { isAppTab, resolveStoredTab, type AppTab } from '@/components/app-shell/nav-items';
import { useFormContext } from '@/contexts/form-context';
import { Loader } from '@/components/loader';
import { AccessControl } from '@/components/access-control';
import { AgentFloatingButton } from '@/components/agent/agent-floating-button';
import { useAgentContext } from '@/contexts/agent-context';
import { ChartPreferencesProvider } from '@/contexts/chart-preferences-context';
import { roundAmount, type MoneyFields } from '@/lib/currency/money';
import { resolveRate } from '@/lib/currency/resolve-money';
import { isSupportedCurrency } from '@/lib/currency/currencies';
import { useCurrency } from '@/hooks/use-currency';

/** Full-width segmented control that scrolls sideways when its options do not fit (360px phones). */
const SCROLLABLE_TABS =
  'flex w-full justify-start overflow-x-auto scrollbar-none [&>button]:w-auto [&>button]:flex-1 [&>button]:shrink-0';

type InstallmentWithPurchase = CreditInstallment & {
  credit_purchase: CreditPurchase;
};

function FinanceAppContent() {
  const { user, hasRole } = useAuth();
  const { rateType, baseCurrency } = useCurrency();
  const { toast } = useToast();
  const { setOnActionCompleted, openReceiptScanner } = useAgentContext();
  const [loading, setLoading] = useState(true);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [expensePlans, setExpensePlans] = useState<ExpensePlan[]>([]);
  const [creditPurchases, setCreditPurchases] = useState<CreditPurchase[]>([]);
  const [creditInstallments, setCreditInstallments] = useState<CreditInstallment[]>([]);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loanPayments, setLoanPayments] = useState<LoanPayment[]>([]);
  const [services, setServices] = useState<Service[]>([]);

  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    const stored = resolveStoredTab(sessionStorage.getItem('activeTab'));
    return stored === 'expenses' ? 'dashboard' : stored;
  });

  // Nuevo / Editar movimiento sheet. `editingMovement` is cleared on the next open, not on close,
  // so the title does not flip while the sheet animates out.
  const [movementSheet, setMovementSheet] = useState<{ open: boolean; type: MovementKind }>({
    open: false,
    type: 'expense',
  });
  const [editingMovement, setEditingMovement] = useState<{
    movement: Transaction;
    lock: MovementEditLock | null;
  } | null>(null);
  // Bumped after every save so Movimientos (which loads its own list) refetches.
  const [movementsVersion, setMovementsVersion] = useState(0);

  const openNewMovement = (type: MovementKind = 'expense') => {
    setEditingMovement(null);
    setMovementSheet({ open: true, type });
  };

  const handleTabChange = (value: string) => {
    if (!isAppTab(value)) return;
    if (value === 'expenses') {
      openNewMovement();
      return;
    }
    setActiveTab(value);
    sessionStorage.setItem('activeTab', value);
    // A new screen starts at the top, like a native app.
    window.scrollTo({ top: 0 });
  };

  // Lets global UI (e.g. accepting a trip invite from the bell) switch tabs.
  useEffect(() => {
    const handler = (event: Event) => {
      const tab = (event as CustomEvent<string>).detail;
      if (typeof tab !== 'string' || !isAppTab(tab)) return;
      if (tab === 'expenses') {
        openNewMovement();
        return;
      }
      setActiveTab(tab);
      sessionStorage.setItem('activeTab', tab);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener(NAVIGATE_TAB_EVENT, handler);
    return () => window.removeEventListener(NAVIGATE_TAB_EVENT, handler);
  }, []);

  const {
    setIncomeMoney,
    setIncomeCategory,
    setIncomeDescription,
    setExpenseMoney,
    setExpenseCategory,
    setExpenseDescription,
  } = useFormContext();

  const loadData = async (showLoader = false) => {
    if (!user) return;

    try {
      if (showLoader) setLoading(true);
      const [transactionsData, plansData, purchasesData, installmentsData, investmentsData, loansData, loanPaymentsData, servicesData] = await Promise.all([
        api.getTransactions(user.id),
        api.getExpensePlans(user.id),
        api.getCreditPurchases(user.id),
        api.getAllCreditInstallments(user.id),
        api.getInvestments(user.id),
        api.getLoans(user.id),
        api.getAllLoanPayments(user.id),
        api.getServices(user.id),
      ]);

      setTransactions(transactionsData || []);
      setExpensePlans(plansData || []);
      setCreditPurchases(purchasesData || []);
      setCreditInstallments(installmentsData || []);
      setInvestments(investmentsData || []);
      setLoans(loansData || []);
      setLoanPayments(loanPaymentsData || []);
      setServices(servicesData || []);
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudieron cargar los datos',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  // Reload everything after the base currency was reconverted.
  useEffect(() => {
    const handler = () => { void loadData(); };
    window.addEventListener(DATA_CHANGED_EVENT, handler);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, handler);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const hasLoadedOnce = useRef(false);

  useEffect(() => {
    const isFirstLoad = !hasLoadedOnce.current;
    hasLoadedOnce.current = true;
    loadData(isFirstLoad);
  }, [user]);

  useEffect(() => {
    setOnActionCompleted(loadData);
  }, [setOnActionCompleted]);

  const addTransaction = async (
    transaction: OmitNew<
      Transaction,
      'id' | 'user_id' | 'created_at' | 'updated_at'
    >
  ): Promise<boolean> => {
    if (!user) {
      return false;
    }

    try {
      const newTransaction = await api.addTransaction({
        ...transaction,
        user_id: user.id,
        is_recurring: transaction.is_recurring || null,
        installments: transaction.installments || null,
        current_installment: transaction.current_installment || null,
        paid: transaction.paid || null,
        parent_transaction_id: transaction.parent_transaction_id || null,
        due_date: transaction.due_date || null,
      });
      setTransactions((prev) => [newTransaction, ...prev]);
      toast({
        title: 'Éxito',
        description: 'Transacción agregada correctamente',
      });
      return true;
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo agregar la transacción',
        variant: 'destructive',
      });
      return false;
    }
  };

  const createMovement = async (transaction: Parameters<typeof addTransaction>[0]) => {
    const saved = await addTransaction(transaction);
    if (saved) setMovementsVersion((version) => version + 1);
    return saved;
  };

  const openEditMovement = async (movement: Transaction) => {
    try {
      const lock = await api.getMovementEditLock(movement);
      setEditingMovement({ movement, lock });
      setMovementSheet({ open: true, type: movement.type === 'income' ? 'income' : 'expense' });
    } catch {
      toast({
        title: 'Error',
        description: 'No se pudo abrir el movimiento. Revisá tu conexión e intentá de nuevo.',
        variant: 'destructive',
      });
    }
  };

  // Rejects on failure so the sheet stays open with the changes.
  const updateMovement = async (id: string, changes: MovementChanges) => {
    if (!user) throw new Error('No hay una sesión activa.');
    try {
      await api.updateMovement(id, user.id, changes);
    } catch (error) {
      toast({
        title: 'Error',
        description: error instanceof Error ? error.message : 'No se pudo actualizar el movimiento',
        variant: 'destructive',
      });
      throw error;
    }
    toast({ title: 'Éxito', description: 'Movimiento actualizado' });
    setMovementsVersion((version) => version + 1);
    void loadData();
  };

  // Escanear ticket is Premium/Admin, like the receipt scanner itself.
  const canScanReceipt = hasRole([USER_ROLES.PREMIUM, USER_ROLES.ADMIN]);

  const handleQuickAction = (action: QuickAction) => {
    if (action === 'scan-receipt') {
      openReceiptScanner();
      return;
    }
    if (action === 'pay-installment') {
      handleTabChange('installments');
      return;
    }
    openNewMovement(action);
  };

  const addCreditPurchase = async (data: {
    purchase: OmitNew<CreditPurchase, 'id' | 'user_id' | 'created_at' | 'updated_at'>;
    installments: OmitNew<CreditInstallment, 'id' | 'credit_purchase_id' | 'created_at' | 'updated_at'>[];
  }) => {
    if (!user) {
      return;
    }

    try {
      const purchaseWithUser = {
        ...data.purchase,
        user_id: user.id,
      };

      const result = await api.createCreditPurchase(purchaseWithUser, data.installments);

      setCreditPurchases((prev) => [result.purchase, ...prev]);
      setCreditInstallments((prev) => [...result.installments, ...prev]);

      toast({
        title: 'Éxito',
        description: `Compra en ${data.installments.length} cuotas registrada correctamente`,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo registrar la compra',
        variant: 'destructive',
      });
    }
  };

  const payCreditInstallment = async (installmentId: string, money?: MoneyFields) => {
    if (!user) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      await api.payCreditInstallment(installmentId, user.id, today, money);

      toast({
        title: 'Éxito',
        description: 'Cuota pagada y transacción creada correctamente',
      });

      // Reload all data to update dashboard and balance
      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo pagar la cuota',
        variant: 'destructive',
      });
    }
  };

  const payCreditInstallments = async (installmentIds: string[]) => {
    if (!user || installmentIds.length === 0) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      const paid = await api.payCreditInstallments(installmentIds, user.id, today);

      toast({
        title: 'Éxito',
        description: `${paid} cuotas pagadas y transacciones creadas correctamente`,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudieron pagar las cuotas',
        variant: 'destructive',
      });
    } finally {
      // Reload even on failure: some installments may have been paid already
      await loadData();
    }
  };

  const addInvestment = async (
    investment: OmitNew<Investment, 'id' | 'user_id' | 'created_at' | 'updated_at'>
  ) => {
    if (!user) return;

    try {
      const investmentWithUser = {
        ...investment,
        user_id: user.id,
      };

      const newInvestment = await api.createInvestment(investmentWithUser);
      setInvestments((prev) => [newInvestment, ...prev]);

      toast({
        title: 'Éxito',
        description: 'Inversión registrada correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo registrar la inversión',
        variant: 'destructive',
      });
    }
  };

  const liquidateInvestment = async (investmentId: string, actualReturn: number) => {
    if (!user) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      await api.liquidateInvestment(investmentId, user.id, today, actualReturn);

      toast({
        title: 'Éxito',
        description: 'Inversión liquidada y diferencia registrada correctamente',
      });

      // Reload all data to update dashboard and balance
      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo liquidar la inversión',
        variant: 'destructive',
      });
    }
  };

  const sellCurrency = async (investmentId: string, unitsSold: number, sellExchangeRate: number) => {
    if (!user) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      const result = await api.partialSellCurrency(investmentId, user.id, unitsSold, sellExchangeRate, today);

      toast({
        title: 'Éxito',
        description: result.isFullSale
          ? 'Venta total completada y diferencia registrada correctamente'
          : 'Venta parcial completada y diferencia registrada. La inversión se actualizó con las unidades restantes.',
      });

      // Reload all data to update dashboard and balance
      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo realizar la venta',
        variant: 'destructive',
      });
    }
  };

  const updateInvestment = async (investmentId: string, updates: Partial<Investment>) => {
    if (!user) return;

    try {
      const updatedInvestment = await api.updateInvestment(investmentId, user.id, updates);
      setInvestments((prev) =>
        prev.map((inv) => (inv.id === investmentId ? updatedInvestment : inv))
      );

      toast({
        title: 'Éxito',
        description: 'Inversión actualizada correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo actualizar la inversión',
        variant: 'destructive',
      });
    }
  };

  const deleteInvestment = async (investmentId: string) => {
    if (!user) return;

    try {
      await api.deleteInvestment(investmentId, user.id);
      setInvestments((prev) => prev.filter((inv) => inv.id !== investmentId));

      toast({
        title: 'Éxito',
        description: 'Inversión eliminada correctamente',
      });

      // Reload data to update balance if a liquidated investment was deleted
      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo eliminar la inversión',
        variant: 'destructive',
      });
    }
  };

  const updateCreditPurchase = async (purchaseId: string, updates: Partial<CreditPurchase>) => {
    if (!user) return;

    try {
      const updatedPurchase = await api.updateCreditPurchase(purchaseId, user.id, updates);
      setCreditPurchases((prev) =>
        prev.map((p) => (p.id === purchaseId ? updatedPurchase : p))
      );

      toast({
        title: 'Éxito',
        description: 'Compra actualizada correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo actualizar la compra',
        variant: 'destructive',
      });
    }
  };

  const pushCreditPurchaseForward = async (purchaseId: string) => {
    if (!user) return;

    try {
      const updated = await api.pushCreditPurchaseInstallments(purchaseId, user.id);

      if (updated.length === 0) {
        toast({
          title: 'Sin cambios',
          description: 'No hay cuotas pendientes para mover',
        });
        return;
      }

      const updatedMap = new Map(updated.map((u) => [u.id, u]));
      setCreditInstallments((prev) =>
        prev.map((inst) => updatedMap.get(inst.id) ?? inst)
      );

      toast({
        title: 'Éxito',
        description: `${updated.length} cuota(s) movidas un mes hacia adelante`,
      });
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudieron mover las cuotas',
        variant: 'destructive',
      });
    }
  };

  const deleteCreditPurchase = async (purchaseId: string) => {
    if (!user) return;

    try {
      await api.deleteCreditPurchase(purchaseId, user.id);
      setCreditPurchases((prev) => prev.filter((p) => p.id !== purchaseId));

      toast({
        title: 'Éxito',
        description: 'Compra eliminada correctamente',
      });

      // Reload data to update balance and installments
      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo eliminar la compra',
        variant: 'destructive',
      });
    }
  };

  const addExpensePlan = async (
    plan: OmitNew<ExpensePlan, 'id' | 'user_id' | 'deleted_at' | 'created_at' | 'updated_at'>
  ) => {
    if (!user) return;

    try {
      const newPlan = await api.addExpensePlan({
        ...plan,
        user_id: user.id,
        current_amount: plan.current_amount || 0,
      });
      setExpensePlans((prev) => [...prev, newPlan]);
      toast({
        title: 'Éxito',
        description: 'Plan de gasto agregado correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudo agregar el plan de gasto',
        variant: 'destructive',
      });
    }
  };

  // `amount` is in `depositCurrency` (defaults to the plan currency) and is converted to the plan
  // currency at the deposit date.
  const updateExpensePlan = async (id: string, amount: number, depositCurrency?: string) => {
    const plan = expensePlans.find((p) => p.id === id);
    if (!plan) return;

    try {
      let amountInPlanCurrency = amount;
      if (depositCurrency && depositCurrency !== plan.currency) {
        const today = new Date().toISOString().split('T')[0];
        const rate = await resolveRate(depositCurrency, plan.currency, today, rateType);
        amountInPlanCurrency = roundAmount(amount * rate);
      }
      const newAmount = Math.min(
        plan.current_amount + amountInPlanCurrency,
        plan.target_amount
      );
      const updatedPlan = await api.updateExpensePlan(id, {
        current_amount: newAmount,
      });
      setExpensePlans((prev) =>
        prev.map((p) => (p.id === id ? updatedPlan : p))
      );
      toast({
        title: 'Éxito',
        description: 'Plan de gasto actualizado correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudo actualizar el plan de gasto',
        variant: 'destructive',
      });
    }
  };

  const deleteExpensePlan = async (id: string) => {
    if (!user) return;

    try {
      await api.deleteExpensePlan(id, user.id);
      setExpensePlans((prev) => prev.filter((p) => p.id !== id));
      toast({
        title: 'Éxito',
        description: 'Plan de gasto eliminado correctamente',
      });
    } catch (error) {
      toast({
        title: 'Error',
        description: 'No se pudo eliminar el plan de gasto',
        variant: 'destructive',
      });
    }
  };

  const addLoan = async (data: {
    loan: OmitNew<Loan, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'transaction_id'>;
    payments: OmitNew<LoanPayment, 'id' | 'loan_id' | 'created_at' | 'updated_at'>[];
  }) => {
    if (!user) return;

    try {
      const loanWithUser = {
        ...data.loan,
        user_id: user.id,
      };

      await api.createLoan(loanWithUser, data.payments);

      toast({
        title: 'Exito',
        description: 'Prestamo registrado correctamente',
      });

      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo registrar el prestamo',
        variant: 'destructive',
      });
    }
  };

  const payLoanPayment = async (paymentId: string, money?: MoneyFields) => {
    if (!user) return;

    try {
      const today = new Date().toISOString().split('T')[0];
      await api.payLoanPayment(paymentId, user.id, today, money);

      toast({
        title: 'Exito',
        description: 'Pago registrado y transaccion creada correctamente',
      });

      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo registrar el pago',
        variant: 'destructive',
      });
    }
  };

  const updateLoan = async (
    loanId: string,
    fields: api.LoanEditableFields,
    rate?: api.LoanRateOverride
  ) => {
    if (!user) return;

    try {
      await api.updateLoan(loanId, user.id, fields, rate);

      toast({
        title: 'Exito',
        description: 'Prestamo actualizado correctamente',
      });

      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo actualizar el prestamo',
        variant: 'destructive',
      });
    }
  };

  const updateLoanPayment = async (
    paymentId: string,
    fields: Pick<LoanPayment, 'amount' | 'due_date'>
  ) => {
    if (!user) return;

    try {
      await api.updateLoanPayment(paymentId, user.id, fields);

      toast({
        title: 'Exito',
        description: 'Cuota actualizada correctamente',
      });

      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo actualizar la cuota',
        variant: 'destructive',
      });
    }
  };

  const deleteLoan = async (loanId: string) => {
    if (!user) return;

    try {
      await api.deleteLoan(loanId, user.id);

      toast({
        title: 'Exito',
        description: 'Prestamo eliminado correctamente',
      });

      await loadData();
    } catch (error) {
      toast({
        title: 'Error',
        description:
          error instanceof Error
            ? error.message
            : 'No se pudo eliminar el prestamo',
        variant: 'destructive',
      });
    }
  };

  const transcriptionHandler = (
    rawResponse:
      | string
      | {
          type: 'income' | 'expense';
          amount: number;
          category: string;
          description: string;
          currency?: string | null;
        }
  ): void => {
    let response: {
      type: 'income' | 'expense';
      amount: number;
      category: string;
      description: string;
      currency?: string | null;
    };

    if (typeof rawResponse === 'string') {
      const jsonMatch =
        rawResponse.match(/```json([\s\S]*?)```/) ||
        rawResponse.match(/```([\s\S]*?)```/);
      const cleanJson = jsonMatch ? jsonMatch[1].trim() : rawResponse;

      try {
        response = JSON.parse(cleanJson);
      } catch (error) {
        console.error('Error al parsear la respuesta:', error);
        return;
      }
    } else {
      response = rawResponse;
    }

    const { type, amount, category, description } = response;
    // Detected currency (default: the base currency); the form prefills the rate for it.
    const detected = typeof response.currency === 'string' ? response.currency.toUpperCase() : null;
    const currency =
      detected && isSupportedCurrency(detected) && detected !== baseCurrency ? detected : null;
    const money = { amount: amount.toString(), currency, rate: '', rateSource: 'auto' as const };

    if (type === 'income') {
      setIncomeMoney(money);
      setIncomeCategory(category);
      setIncomeDescription(description);
    } else if (type === 'expense') {
      setExpenseMoney(money);
      setExpenseCategory(category);
      setExpenseDescription(description);
    }

    toast({
      title: 'Éxito',
      description:
        'Transacción generada con IA exitosamente. Ya puede registrarla.',
    });
  };

  if (loading) {
    return <Loader />;
  }

  return (
    <div className='min-h-dvh bg-background'>
      <SideNav activeTab={activeTab} onNavigate={handleTabChange} />

      <div className='lg:pl-64'>
        <AppTopBar activeTab={activeTab} onNavigate={handleTabChange} />

        <main className='mx-auto max-w-5xl px-4 pb-bottom-nav pt-4 lg:px-8 lg:pb-10 lg:pt-6'>
        <ReconversionProgress className='mb-4' />
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsContent value='dashboard'>
            <Dashboard
              transactions={transactions}
              expensePlans={expensePlans}
              creditPurchases={creditPurchases}
              creditInstallments={creditInstallments}
              investments={investments}
              loans={loans}
              loanPayments={loanPayments}
              services={services}
              onQuickAction={handleQuickAction}
              canScanReceipt={canScanReceipt}
              onNavigate={handleTabChange}
            />
          </TabsContent>

          <TabsContent value='installments'>
            <Tabs defaultValue='tarjetas' className='space-y-4'>
              <div className='flex items-center justify-center'>
                <TabsList className={SCROLLABLE_TABS}>
                  <TabsTrigger value='tarjetas'>Tarjetas</TabsTrigger>
                  <TabsTrigger value='prestamos'>Préstamos</TabsTrigger>
                  <TabsTrigger value='planes'>Planes de Pago</TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value='tarjetas'>
                <Tabs defaultValue='nueva' className='space-y-4'>
                  <div className='flex items-center justify-center'>
                    <TabsList className={SCROLLABLE_TABS}>
                      <TabsTrigger value='nueva'>Nueva Compra</TabsTrigger>
                      <TabsTrigger value='pagar'>Pagar Cuota</TabsTrigger>
                      <TabsTrigger value='ver'>Ver Compras</TabsTrigger>
                    </TabsList>
                  </div>

                  <TabsContent value='nueva'>
                    <Card>
                      <CardHeader>
                        <CardTitle>Nueva Compra con Tarjeta</CardTitle>
                        <CardDescription>
                          Registra una nueva compra en cuotas
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <CreditCardForm onSubmit={addCreditPurchase} />
                      </CardContent>
                    </Card>
                  </TabsContent>

                  <TabsContent value='pagar'>
                    <Card>
                      <CardHeader>
                        <CardTitle>Pagar Cuota Manualmente</CardTitle>
                        <CardDescription>
                          Selecciona y registra el pago de cuotas pendientes
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <CreditPaymentFormNew
                          installments={creditInstallments
                            .filter((inst) => !inst.paid)
                            .map((inst): InstallmentWithPurchase | null => {
                              const purchase = creditPurchases.find((p) => p.id === inst.credit_purchase_id);
                              return purchase ? { ...inst, credit_purchase: purchase } : null;
                            })
                            .filter((x): x is InstallmentWithPurchase => x !== null)}
                          onPayInstallment={payCreditInstallment}
                          onPayInstallments={payCreditInstallments}
                        />
                      </CardContent>
                    </Card>
                  </TabsContent>

                  <TabsContent value='ver'>
                    <CreditCardOverviewNew
                      purchases={creditPurchases}
                      installments={creditInstallments}
                      onDelete={deleteCreditPurchase}
                      onUpdate={updateCreditPurchase}
                      onPushForward={pushCreditPurchaseForward}
                    />
                  </TabsContent>
                </Tabs>
              </TabsContent>

              <TabsContent value='prestamos'>
                <Loans
                  loans={loans}
                  loanPayments={loanPayments}
                  onAddLoan={addLoan}
                  onPayLoanPayment={payLoanPayment}
                  onDeleteLoan={deleteLoan}
                  onUpdateLoan={updateLoan}
                  onUpdateLoanPayment={updateLoanPayment}
                  mode='loans'
                />
              </TabsContent>

              <TabsContent value='planes'>
                <Loans
                  loans={loans}
                  loanPayments={loanPayments}
                  onAddLoan={addLoan}
                  onPayLoanPayment={payLoanPayment}
                  onDeleteLoan={deleteLoan}
                  onUpdateLoan={updateLoan}
                  onUpdateLoanPayment={updateLoanPayment}
                  mode='payment_plans'
                />
              </TabsContent>
            </Tabs>
          </TabsContent>

          <TabsContent value='growth'>
            <InversionesScreen
              investments={investments}
              expensePlans={expensePlans}
              onAddInvestment={addInvestment}
              onLiquidateInvestment={liquidateInvestment}
              onSellCurrency={sellCurrency}
              onUpdateInvestment={updateInvestment}
              onDeleteInvestment={deleteInvestment}
              onAddPlan={addExpensePlan}
              onUpdatePlan={updateExpensePlan}
              onDeletePlan={deleteExpensePlan}
            />
          </TabsContent>

          <TabsContent value='servicios'>
            <Services />
          </TabsContent>

          <TabsContent value='trips'>
            <Trips onTransactionsChanged={() => loadData()} />
          </TabsContent>

          <TabsContent value='history'>
            <History
              onTransactionDeleted={loadData}
              investments={investments}
              onAddMovement={() => openNewMovement()}
              onEditMovement={openEditMovement}
              refreshKey={movementsVersion}
            />
          </TabsContent>

          <TabsContent value='more'>
            <MoreScreen onNavigate={handleTabChange} />
          </TabsContent>
        </Tabs>
        </main>
      </div>

      <NewMovementSheet
        open={movementSheet.open}
        onOpenChange={(open) => setMovementSheet((sheet) => ({ ...sheet, open }))}
        initialType={movementSheet.type}
        onSubmit={createMovement}
        onTranscription={transcriptionHandler}
        movement={editingMovement?.movement ?? null}
        editLock={editingMovement?.lock ?? null}
        onUpdate={updateMovement}
      />
      <BottomNav activeTab={activeTab} onNavigate={handleTabChange} />
      <AgentFloatingButton />
    </div>
  );
}

export default function FinanceApp() {
  return (
    <AuthGuard>
      <ChartPreferencesProvider>
        <FinanceAppContent />
      </ChartPreferencesProvider>
    </AuthGuard>
  );
}
