'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Trip, TripMember } from '@/types/database';
import {
  calculateBalances,
  calculateSettlements,
  summarizeTrip,
  type DebtSettlement,
  type TripExpenseWithShares,
  type TripSummary,
} from '@/lib/trips';
import * as tripsApi from '@/lib/trips-api';
import { useToast } from '@/hooks/use-toast';

export interface TripDetailData {
  members: TripMember[];
  activeMembers: TripMember[];
  expenses: TripExpenseWithShares[];
  loading: boolean;
  currentMember: TripMember | null;
  isCreator: boolean;
  isAdmin: boolean;
  summary: TripSummary;
  balances: Map<string, number>;
  settlements: DebtSettlement[];
  reload: () => Promise<void>;
}

/** Members, expenses and the derived balances of the selected trip. */
export function useTripDetail(trip: Trip | null, currentUserId: string): TripDetailData {
  const { toast } = useToast();
  const [members, setMembers] = useState<TripMember[]>([]);
  const [expenses, setExpenses] = useState<TripExpenseWithShares[]>([]);
  const [loading, setLoading] = useState(true);
  const tripId = trip?.id ?? null;

  const reload = useCallback(async (): Promise<void> => {
    if (!tripId) return;
    try {
      const [membersData, expensesData] = await Promise.all([
        tripsApi.getTripMembers(tripId),
        tripsApi.getTripExpenses(tripId),
      ]);
      setMembers(membersData);
      setExpenses(expensesData);
    } catch {
      toast({ title: 'Error', description: 'No se pudieron cargar los datos del viaje', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [tripId, toast]);

  useEffect(() => {
    // Never show the previous trip's data while the selected one loads.
    setMembers([]);
    setExpenses([]);
    setLoading(true);
    reload();
  }, [reload]);

  const currentMember = useMemo(
    () => members.find((m) => m.user_id === currentUserId) ?? null,
    [members, currentUserId]
  );
  const isCreator = trip?.created_by === currentUserId;
  const isAdmin = isCreator || Boolean(currentMember?.is_admin);

  const activeMembers = useMemo(
    () => members.filter((m) => m.invite_status === 'accepted'),
    [members]
  );
  const budget = trip?.budget ?? null;
  const summary = useMemo(
    () => summarizeTrip(budget, activeMembers, expenses),
    [budget, activeMembers, expenses]
  );
  const balances = useMemo(() => calculateBalances(activeMembers, expenses), [activeMembers, expenses]);
  const settlements = useMemo(() => calculateSettlements(members, expenses), [members, expenses]);

  return {
    members,
    activeMembers,
    expenses,
    loading,
    currentMember,
    isCreator,
    isAdmin,
    summary,
    balances,
    settlements,
    reload,
  };
}
