SET local check_function_bodies = off;

CREATE TABLE "public"."cards" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "name"       character varying(100)   NOT NULL,
  "network"    character varying(20)    NOT NULL,
  "last_four"  character varying(4),
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "cards_id_user_id_key" UNIQUE (id, user_id),
  CONSTRAINT "cards_last_four_check" CHECK (((last_four)::text ~ '^[0-9]{4}$'::text)),
  CONSTRAINT "cards_name_check" CHECK ((length(btrim((name)::text)) > 0)),
  CONSTRAINT "cards_network_check"
    CHECK
    (((network)::text = ANY ((ARRAY['visa'::character varying, 'mastercard'::character varying, 'amex'::character varying, 'cabal'::character varying, 'naranja'::character varying,
    'other'::character varying])::text[]))),
  CONSTRAINT "cards_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."cards"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."credit_installments" (
  "id"                 uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "credit_purchase_id" uuid                     NOT NULL,
  "installment_number" integer                  NOT NULL,
  "due_date"           date                     NOT NULL,
  "amount"             numeric(18,2)            NOT NULL,
  "paid"               boolean                  NOT NULL DEFAULT false,
  "paid_date"          date,
  "transaction_id"     uuid,
  "created_at"         timestamp with time zone DEFAULT now(),
  "updated_at"         timestamp with time zone DEFAULT now(),
  "currency"           text                     NOT NULL,
  "original_amount"    numeric(18,2)            NOT NULL,
  "exchange_rate"      numeric(24,10)           NOT NULL DEFAULT 1,
  "rate_source"        text                     NOT NULL DEFAULT 'auto'::text,
  "base_currency"      text                     NOT NULL,
  CONSTRAINT "credit_installments_base_currency_chk" CHECK ((base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "credit_installments_credit_purchase_id_installment_number_key" UNIQUE (credit_purchase_id, installment_number),
  CONSTRAINT "credit_installments_currency_chk" CHECK ((currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "credit_installments_exchange_rate_chk" CHECK ((exchange_rate > (0)::numeric)),
  CONSTRAINT "credit_installments_installment_number_check" CHECK ((installment_number > 0)),
  CONSTRAINT "credit_installments_original_amount_chk" CHECK ((original_amount >= (0)::numeric)),
  CONSTRAINT "credit_installments_pkey" PRIMARY KEY (id),
  CONSTRAINT "credit_installments_rate_source_chk" CHECK ((rate_source = ANY (ARRAY['auto'::text, 'manual'::text])))
);

ALTER TABLE "public"."credit_installments"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."credit_purchases" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"         uuid                     NOT NULL,
  "description"     text                     NOT NULL,
  "category"        character varying(100)   NOT NULL,
  "total_amount"    numeric(18,2)            NOT NULL,
  "installments"    integer                  NOT NULL,
  "monthly_amount"  numeric(18,2)            NOT NULL,
  "start_date"      date                     NOT NULL,
  "created_at"      timestamp with time zone DEFAULT now(),
  "updated_at"      timestamp with time zone DEFAULT now(),
  "currency"        text                     NOT NULL,
  "original_amount" numeric(18,2)            NOT NULL,
  "exchange_rate"   numeric(24,10)           NOT NULL DEFAULT 1,
  "rate_source"     text                     NOT NULL DEFAULT 'auto'::text,
  "base_currency"   text                     NOT NULL,
  "card_id"         uuid,
  CONSTRAINT "credit_purchases_base_currency_chk" CHECK ((base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "credit_purchases_currency_chk" CHECK ((currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "credit_purchases_exchange_rate_chk" CHECK ((exchange_rate > (0)::numeric)),
  CONSTRAINT "credit_purchases_installments_check" CHECK ((installments > 0)),
  CONSTRAINT "credit_purchases_original_amount_chk" CHECK ((original_amount >= (0)::numeric)),
  CONSTRAINT "credit_purchases_pkey" PRIMARY KEY (id),
  CONSTRAINT "credit_purchases_rate_source_chk" CHECK ((rate_source = ANY (ARRAY['auto'::text, 'manual'::text])))
);

ALTER TABLE "public"."credit_purchases"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."exchange_rates" (
  "rate_date"    date                     NOT NULL,
  "currency"     text                     NOT NULL,
  "rate_type"    text                     NOT NULL,
  "ars_per_unit" numeric(24,10)           NOT NULL,
  "source"       text                     NOT NULL,
  "fetched_at"   timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "exchange_rates_ars_per_unit_check" CHECK ((ars_per_unit > (0)::numeric)),
  CONSTRAINT "exchange_rates_currency_check" CHECK ((currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "exchange_rates_pkey" PRIMARY KEY (currency, rate_type, rate_date),
  CONSTRAINT "exchange_rates_rate_type_check" CHECK ((rate_type = ANY (ARRAY['oficial'::text, 'blue'::text, 'bolsa'::text, 'tarjeta'::text])))
);

ALTER TABLE "public"."exchange_rates"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."exchange_rates" FROM "anon";

CREATE TABLE "public"."expense_plans" (
  "id"             uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"        uuid                     NOT NULL,
  "name"           character varying(200)   NOT NULL,
  "target_amount"  numeric(18,2)            NOT NULL,
  "current_amount" numeric(18,2)            DEFAULT 0,
  "deadline"       date                     NOT NULL,
  "category"       character varying(100)   NOT NULL,
  "created_at"     timestamp with time zone DEFAULT now(),
  "updated_at"     timestamp with time zone DEFAULT now(),
  "deleted_at"     timestamp with time zone,
  "currency"       text                     NOT NULL DEFAULT 'ARS'::text,
  CONSTRAINT "expense_plans_pkey" PRIMARY KEY (id)
);

CREATE TABLE "public"."investments" (
  "id"               uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"          uuid                     NOT NULL,
  "description"      text                     NOT NULL,
  "investment_type"  character varying(50)    NOT NULL,
  "amount"           numeric(18,2)            NOT NULL,
  "start_date"       date                     NOT NULL,
  "maturity_date"    date,
  "annual_rate"      numeric(5,2),
  "estimated_return" numeric(18,2)            DEFAULT 0,
  "is_liquidated"    boolean                  NOT NULL DEFAULT false,
  "liquidation_date" date,
  "actual_return"    numeric(18,2),
  "transaction_id"   uuid,
  "created_at"       timestamp with time zone DEFAULT now(),
  "updated_at"       timestamp with time zone DEFAULT now(),
  "currency"         text                     NOT NULL DEFAULT NULL::character varying,
  "exchange_rate"    numeric(24,10)           NOT NULL DEFAULT 1,
  "original_amount"  numeric(24,10)           NOT NULL,
  "rate_source"      text                     NOT NULL DEFAULT 'auto'::text,
  "base_currency"    text                     NOT NULL,
  CONSTRAINT "investments_amount_nonneg" CHECK ((amount >= (0)::numeric)),
  CONSTRAINT "investments_base_currency_chk" CHECK ((base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "investments_currency_chk" CHECK ((currency ~ '^[A-Z0-9]{2,10}$'::text)),
  CONSTRAINT "investments_exchange_rate_chk" CHECK ((exchange_rate > (0)::numeric)),
  CONSTRAINT "investments_investment_type_check"
    CHECK
    (((investment_type)::text = ANY ((ARRAY['plazo_fijo'::character varying, 'fci'::character varying, 'bonos'::character varying, 'acciones'::character varying,
    'crypto'::character varying,
    'letras'::character varying,
    'cedears'::character varying, 'cauciones'::character varying, 'fondos_comunes_inversion'::character varying, 'compra_divisas'::character varying])::text[]))),
  CONSTRAINT "investments_original_amount_chk" CHECK ((original_amount >= (0)::numeric)),
  CONSTRAINT "investments_pkey" PRIMARY KEY (id),
  CONSTRAINT "investments_rate_source_chk" CHECK ((rate_source = ANY (ARRAY['auto'::text, 'manual'::text])))
);

ALTER TABLE "public"."investments"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."loan_payments" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "loan_id"         uuid                     NOT NULL,
  "payment_number"  integer                  NOT NULL,
  "due_date"        date                     NOT NULL,
  "amount"          numeric(18,2)            NOT NULL,
  "paid"            boolean                  NOT NULL DEFAULT false,
  "paid_date"       date,
  "transaction_id"  uuid,
  "created_at"      timestamp with time zone DEFAULT now(),
  "updated_at"      timestamp with time zone DEFAULT now(),
  "currency"        text                     NOT NULL,
  "original_amount" numeric(18,2)            NOT NULL,
  "exchange_rate"   numeric(24,10)           NOT NULL DEFAULT 1,
  "rate_source"     text                     NOT NULL DEFAULT 'auto'::text,
  "base_currency"   text                     NOT NULL,
  CONSTRAINT "loan_payments_amount_nonneg" CHECK ((amount >= (0)::numeric)),
  CONSTRAINT "loan_payments_base_currency_chk" CHECK ((base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "loan_payments_currency_chk" CHECK ((currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "loan_payments_exchange_rate_chk" CHECK ((exchange_rate > (0)::numeric)),
  CONSTRAINT "loan_payments_loan_id_payment_number_key" UNIQUE (loan_id, payment_number),
  CONSTRAINT "loan_payments_original_amount_chk" CHECK ((original_amount >= (0)::numeric)),
  CONSTRAINT "loan_payments_payment_number_check" CHECK ((payment_number > 0)),
  CONSTRAINT "loan_payments_pkey" PRIMARY KEY (id),
  CONSTRAINT "loan_payments_rate_source_chk" CHECK ((rate_source = ANY (ARRAY['auto'::text, 'manual'::text])))
);

ALTER TABLE "public"."loan_payments"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."loans" (
  "id"                 uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"            uuid                     NOT NULL,
  "loan_type"          character varying(20)    NOT NULL,
  "counterparty_name"  character varying(200)   NOT NULL,
  "description"        text                     NOT NULL,
  "principal_amount"   numeric(18,2)            NOT NULL,
  "interest_rate"      numeric(5,2)             NOT NULL DEFAULT 0,
  "total_amount"       numeric(18,2)            NOT NULL,
  "payment_mode"       character varying(20)    NOT NULL,
  "installments_count" integer                  NOT NULL DEFAULT 1,
  "status"             character varying(20)    NOT NULL DEFAULT 'active'::character varying,
  "start_date"         date                     NOT NULL,
  "due_date"           date,
  "transaction_id"     uuid,
  "created_at"         timestamp with time zone DEFAULT now(),
  "updated_at"         timestamp with time zone DEFAULT now(),
  "currency"           text                     NOT NULL,
  "original_amount"    numeric(18,2)            NOT NULL,
  "exchange_rate"      numeric(24,10)           NOT NULL DEFAULT 1,
  "rate_source"        text                     NOT NULL DEFAULT 'auto'::text,
  "base_currency"      text                     NOT NULL,
  CONSTRAINT "loans_base_currency_chk" CHECK ((base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "loans_currency_chk" CHECK ((currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "loans_exchange_rate_chk" CHECK ((exchange_rate > (0)::numeric)),
  CONSTRAINT "loans_installments_count_check" CHECK ((installments_count > 0)),
  CONSTRAINT "loans_interest_rate_check" CHECK ((interest_rate >= (0)::numeric)),
  CONSTRAINT "loans_loan_type_check"
    CHECK (((loan_type)::text = ANY ((ARRAY['given'::character varying, 'received'::character varying, 'payment_plan'::character varying])::text[]))),
  CONSTRAINT "loans_original_amount_chk" CHECK ((original_amount >= (0)::numeric)),
  CONSTRAINT "loans_payment_mode_check" CHECK (((payment_mode)::text = ANY ((ARRAY['single'::character varying, 'installments'::character varying])::text[]))),
  CONSTRAINT "loans_pkey" PRIMARY KEY (id),
  CONSTRAINT "loans_principal_nonneg" CHECK ((principal_amount >= (0)::numeric)),
  CONSTRAINT "loans_rate_source_chk" CHECK ((rate_source = ANY (ARRAY['auto'::text, 'manual'::text]))),
  CONSTRAINT "loans_status_check" CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'completed'::character varying])::text[]))),
  CONSTRAINT "loans_total_nonneg" CHECK ((total_amount >= (0)::numeric))
);

ALTER TABLE "public"."loans"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."notifications" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"    uuid                     NOT NULL,
  "type"       text                     NOT NULL,
  "title"      text                     NOT NULL,
  "body"       text,
  "data"       jsonb                    NOT NULL DEFAULT '{}'::jsonb,
  "read_at"    timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "notifications_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."notifications"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."services" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"         uuid                     NOT NULL,
  "name"            character varying(200)   NOT NULL,
  "amount"          numeric(18,2)            NOT NULL,
  "due_day"         integer                  NOT NULL,
  "mode"            character varying(10)    NOT NULL,
  "icon"            character varying(50),
  "color"           character varying(20),
  "notes"           text,
  "is_active"       boolean                  NOT NULL DEFAULT true,
  "created_at"      timestamp with time zone DEFAULT now(),
  "updated_at"      timestamp with time zone DEFAULT now(),
  "currency"        text                     NOT NULL,
  "original_amount" numeric(18,2)            NOT NULL,
  "exchange_rate"   numeric(24,10)           NOT NULL DEFAULT 1,
  "rate_source"     text                     NOT NULL DEFAULT 'auto'::text,
  "base_currency"   text                     NOT NULL,
  CONSTRAINT "services_base_currency_chk" CHECK ((base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "services_currency_chk" CHECK ((currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "services_due_day_check" CHECK (((due_day >= 1) AND (due_day <= 31))),
  CONSTRAINT "services_exchange_rate_chk" CHECK ((exchange_rate > (0)::numeric)),
  CONSTRAINT "services_mode_check" CHECK (((mode)::text = ANY ((ARRAY['automatic'::character varying, 'manual'::character varying])::text[]))),
  CONSTRAINT "services_original_amount_chk" CHECK ((original_amount >= (0)::numeric)),
  CONSTRAINT "services_pkey" PRIMARY KEY (id),
  CONSTRAINT "services_rate_source_chk" CHECK ((rate_source = ANY (ARRAY['auto'::text, 'manual'::text])))
);

ALTER TABLE "public"."services"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."ticket_items" (
  "id"           uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "ticket_id"    uuid                     NOT NULL,
  "product_name" text                     NOT NULL,
  "quantity"     numeric(10,3)            DEFAULT 1,
  "unit_price"   numeric(12,2)            NOT NULL,
  "total_price"  numeric(12,2)            NOT NULL,
  "category"     text,
  "created_at"   timestamp with time zone DEFAULT now(),
  CONSTRAINT "ticket_items_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."ticket_items"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."tickets" (
  "id"           uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"      uuid                     NOT NULL,
  "store_name"   text                     NOT NULL,
  "total_amount" numeric(12,2)            NOT NULL,
  "ticket_date"  date                     NOT NULL,
  "image_path"   text                     NOT NULL,
  "notes"        text,
  "created_at"   timestamp with time zone DEFAULT now(),
  "updated_at"   timestamp with time zone DEFAULT now(),
  CONSTRAINT "tickets_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."tickets"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."transactions" (
  "id"                    uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "user_id"               uuid                     NOT NULL,
  "type"                  character varying(10)    NOT NULL,
  "amount"                numeric(18,2)            NOT NULL,
  "category"              character varying(100)   NOT NULL,
  "description"           text                     NOT NULL,
  "date"                  date                     NOT NULL,
  "is_recurring"          boolean                  DEFAULT false,
  "installments"          integer,
  "current_installment"   integer,
  "created_at"            timestamp with time zone DEFAULT now(),
  "updated_at"            timestamp with time zone DEFAULT now(),
  "paid"                  boolean                  DEFAULT false,
  "parent_transaction_id" uuid,
  "due_date"              date,
  "balance_total"         numeric(20,2)            DEFAULT NULL::numeric,
  "ticket_id"             uuid,
  "service_id"            uuid,
  "period_key"            text                     GENERATED ALWAYS AS
    (((((EXTRACT(year FROM date))::integer)::text || '-'::text) || lpad(((EXTRACT(month FROM date))::integer)::text, 2, '0'::text))) STORED,
  "currency"              text                     NOT NULL,
  "original_amount"       numeric(18,2)            NOT NULL,
  "exchange_rate"         numeric(24,10)           NOT NULL DEFAULT 1,
  "rate_source"           text                     NOT NULL DEFAULT 'auto'::text,
  "base_currency"         text                     NOT NULL,
  CONSTRAINT "transactions_base_currency_chk" CHECK ((base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "transactions_currency_chk" CHECK ((currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "transactions_exchange_rate_chk" CHECK ((exchange_rate > (0)::numeric)),
  CONSTRAINT "transactions_original_amount_chk" CHECK ((original_amount >= (0)::numeric)),
  CONSTRAINT "transactions_pkey" PRIMARY KEY (id),
  CONSTRAINT "transactions_rate_source_chk" CHECK ((rate_source = ANY (ARRAY['auto'::text, 'manual'::text]))),
  CONSTRAINT "transactions_type_check" CHECK (((type)::text = ANY ((ARRAY['income'::character varying, 'expense'::character varying, 'credit'::character varying])::text[])))
);

ALTER TABLE "public"."transactions"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."trip_expense_shares" (
  "id"           uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "expense_id"   uuid                     NOT NULL,
  "member_id"    uuid                     NOT NULL,
  "share_amount" numeric(18,2)            NOT NULL,
  "is_settled"   boolean                  DEFAULT false,
  "settled_at"   timestamp with time zone,
  CONSTRAINT "trip_expense_shares_expense_id_member_id_key" UNIQUE (expense_id, member_id),
  CONSTRAINT "trip_expense_shares_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."trip_expense_shares"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."trip_expenses" (
  "id"                uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "trip_id"           uuid                     NOT NULL,
  "paid_by_member_id" uuid                     NOT NULL,
  "description"       text                     NOT NULL,
  "amount"            numeric(18,2)            NOT NULL,
  "category"          text,
  "expense_date"      date                     NOT NULL,
  "split_method"      text                     DEFAULT 'equal'::text,
  "created_at"        timestamp with time zone DEFAULT now(),
  "updated_at"        timestamp with time zone DEFAULT now(),
  "transaction_id"    uuid,
  "currency"          text                     NOT NULL,
  "original_amount"   numeric(18,2)            NOT NULL,
  "exchange_rate"     numeric(24,10)           NOT NULL DEFAULT 1,
  "rate_source"       text                     NOT NULL DEFAULT 'auto'::text,
  CONSTRAINT "trip_expenses_exchange_rate_chk" CHECK ((exchange_rate > (0)::numeric)),
  CONSTRAINT "trip_expenses_pkey" PRIMARY KEY (id),
  CONSTRAINT "trip_expenses_rate_source_chk" CHECK ((rate_source = ANY (ARRAY['auto'::text, 'manual'::text]))),
  CONSTRAINT "trip_expenses_split_method_check" CHECK ((split_method = ANY (ARRAY['equal'::text, 'custom'::text, 'percentage'::text]))),
  "created_by"        uuid                     DEFAULT auth.uid()
);

ALTER TABLE "public"."trip_expenses"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."trip_members" (
  "id"            uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "trip_id"       uuid                     NOT NULL,
  "user_id"       uuid,
  "display_name"  text                     NOT NULL,
  "email"         text,
  "invite_token"  text,
  "invite_status" text                     DEFAULT 'pending'::text,
  "is_admin"      boolean                  DEFAULT false,
  "joined_at"     timestamp with time zone DEFAULT now(),
  CONSTRAINT "trip_members_invite_status_check" CHECK ((invite_status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text]))),
  CONSTRAINT "trip_members_invite_token_key" UNIQUE (invite_token),
  CONSTRAINT "trip_members_pkey" PRIMARY KEY (id),
  CONSTRAINT "trip_members_trip_id_email_key" UNIQUE (trip_id, email)
);

ALTER TABLE "public"."trip_members"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."trips" (
  "id"          uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "created_by"  uuid                     NOT NULL,
  "name"        text                     NOT NULL,
  "description" text,
  "currency"    text                     DEFAULT 'ARS'::text,
  "is_active"   boolean                  DEFAULT true,
  "created_at"  timestamp with time zone DEFAULT now(),
  "updated_at"  timestamp with time zone DEFAULT now(),
  "destination" text,
  "start_date"  date,
  "end_date"    date,
  "budget"      numeric(18,2),
  CONSTRAINT "trips_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."trips"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."user_settings" (
  "user_id"                 uuid                     NOT NULL,
  "base_currency"           text                     NOT NULL DEFAULT 'ARS'::text,
  "ars_rate_type"           text                     NOT NULL DEFAULT 'oficial'::text,
  "pending_base_currency"   text,
  "reconversion_status"     text                     NOT NULL DEFAULT 'idle'::text,
  "reconversion_started_at" timestamp with time zone,
  "reconversion_error"      text,
  "created_at"              timestamp with time zone DEFAULT now(),
  "updated_at"              timestamp with time zone DEFAULT now(),
  CONSTRAINT "user_settings_ars_rate_type_check" CHECK ((ars_rate_type = ANY (ARRAY['oficial'::text, 'blue'::text, 'bolsa'::text, 'tarjeta'::text]))),
  CONSTRAINT "user_settings_base_currency_check" CHECK ((base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "user_settings_pending_base_currency_check" CHECK ((pending_base_currency ~ '^[A-Z]{3}$'::text)),
  CONSTRAINT "user_settings_pkey" PRIMARY KEY (user_id),
  CONSTRAINT "user_settings_reconversion_status_check" CHECK ((reconversion_status = ANY (ARRAY['idle'::text, 'running'::text, 'failed'::text])))
);

ALTER TABLE "public"."user_settings"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."user_settings" FROM "anon";

CREATE OR REPLACE FUNCTION public.can_manage_trip_expense (
  eid uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  SELECT EXISTS (
    SELECT 1 FROM trip_expenses e
    JOIN trips t ON t.id = e.trip_id
    WHERE e.id = eid
      AND (e.created_by = auth.uid() OR t.created_by = auth.uid())
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_settle_trip_expense_share (
  eid uuid,
  mid uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  SELECT public.can_manage_trip_expense(eid) OR EXISTS (
    SELECT 1 FROM trip_expenses e
    JOIN trip_members m ON m.trip_id = e.trip_id
    WHERE e.id = eid
      AND m.user_id = auth.uid()
      AND m.invite_status = 'accepted'
      AND (m.id = mid OR m.id = e.paid_by_member_id)
  );
$function$;

CREATE OR REPLACE FUNCTION public.fill_money_defaults()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO 'public'
  AS $function$
DECLARE b TEXT; p_cur TEXT; p_rate NUMERIC; p_src TEXT; p_base TEXT; has_parent BOOLEAN := false; base_amt NUMERIC; old_amt NUMERIC;
BEGIN
  IF TG_TABLE_NAME = 'trip_expenses' THEN
    IF TG_OP = 'INSERT' AND NEW.currency IS NULL THEN
      SELECT currency INTO b FROM trips WHERE id = NEW.trip_id; NEW.currency := COALESCE(b, 'ARS'); END IF;
    base_amt := NEW.amount;
    IF TG_OP = 'UPDATE' THEN old_amt := OLD.amount; END IF;
  ELSE
    IF TG_OP = 'INSERT' THEN
      IF TG_TABLE_NAME = 'credit_installments' THEN
        SELECT currency, exchange_rate, rate_source, base_currency INTO p_cur, p_rate, p_src, p_base
          FROM credit_purchases WHERE id = NEW.credit_purchase_id; has_parent := FOUND;
      ELSIF TG_TABLE_NAME = 'loan_payments' THEN
        SELECT currency, exchange_rate, rate_source, base_currency INTO p_cur, p_rate, p_src, p_base
          FROM loans WHERE id = NEW.loan_id; has_parent := FOUND;
      END IF;
      IF has_parent THEN  -- child: inherit from parent
        NEW.currency := COALESCE(NEW.currency, p_cur); NEW.base_currency := COALESCE(NEW.base_currency, p_base);
        IF NEW.original_amount IS NULL THEN NEW.exchange_rate := p_rate; NEW.rate_source := p_src; END IF;
      ELSE
        IF TG_TABLE_NAME NOT IN ('credit_installments','loan_payments') THEN
          SELECT base_currency INTO b FROM user_settings WHERE user_id = NEW.user_id; END IF;
        NEW.base_currency := COALESCE(NEW.base_currency, b, 'ARS');
        NEW.currency := COALESCE(NEW.currency, NEW.base_currency);
      END IF;
    END IF;
    IF TG_TABLE_NAME IN ('credit_purchases','loans') THEN
      base_amt := NEW.total_amount; IF TG_OP = 'UPDATE' THEN old_amt := OLD.total_amount; END IF;
    ELSE
      base_amt := NEW.amount; IF TG_OP = 'UPDATE' THEN old_amt := OLD.amount; END IF;
    END IF;
  END IF;
  NEW.exchange_rate := COALESCE(NEW.exchange_rate, 1); NEW.rate_source := COALESCE(NEW.rate_source, 'auto');
  IF TG_OP = 'INSERT' THEN
    NEW.original_amount := COALESCE(NEW.original_amount, base_amt / NEW.exchange_rate);
  ELSIF base_amt IS DISTINCT FROM old_amt AND NEW.original_amount IS NOT DISTINCT FROM OLD.original_amount
        AND NEW.exchange_rate IS NOT DISTINCT FROM OLD.exchange_rate THEN
    NEW.original_amount := base_amt / NEW.exchange_rate;  -- legacy paths that update only amount
  END IF;
  RETURN NEW; END $function$;

REVOKE ALL ON FUNCTION "public"."fill_money_defaults"() FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.get_user_id_by_email (
  p_email text
)
  RETURNS uuid
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public', 'auth'
  AS $function$
  SELECT id
  FROM auth.users
  WHERE lower(email) = lower(trim(p_email))
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION "public"."get_user_id_by_email"(text) FROM PUBLIC, "anon", "authenticated";

CREATE OR REPLACE FUNCTION public.is_trip_admin (
  tid uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  SELECT EXISTS (
    SELECT 1 FROM trip_members
    WHERE trip_id = tid AND user_id = auth.uid() AND invite_status = 'accepted' AND is_admin = TRUE
  ) OR EXISTS (
    SELECT 1 FROM trips WHERE id = tid AND created_by = auth.uid()
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_trip_member (
  tid uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  SELECT EXISTS (
    SELECT 1 FROM trip_members
    WHERE trip_id = tid AND user_id = auth.uid() AND invite_status = 'accepted'
  ) OR EXISTS (
    SELECT 1 FROM trips WHERE id = tid AND created_by = auth.uid()
  );
$function$;

CREATE OR REPLACE FUNCTION public.is_trip_owner (
  tid uuid
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  SELECT EXISTS (
    SELECT 1 FROM trips WHERE id = tid AND created_by = auth.uid()
  );
$function$;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$function$;

ALTER TABLE "public"."cards"
  ADD CONSTRAINT "cards_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."credit_purchases"
  ADD CONSTRAINT "credit_purchases_card_id_user_id_fkey" FOREIGN KEY (card_id, user_id) REFERENCES public.cards(id, user_id) ON DELETE SET NULL (card_id);

ALTER TABLE "public"."credit_installments"
  ADD CONSTRAINT "credit_installments_credit_purchase_id_fkey" FOREIGN KEY (credit_purchase_id) REFERENCES public.credit_purchases(id) ON DELETE CASCADE;

ALTER TABLE "public"."credit_purchases"
  ADD CONSTRAINT "credit_purchases_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."expense_plans"
  ADD CONSTRAINT "expense_plans_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."investments"
  ADD CONSTRAINT "investments_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."loan_payments"
  ADD CONSTRAINT "loan_payments_loan_id_fkey" FOREIGN KEY (loan_id) REFERENCES public.loans(id) ON DELETE CASCADE;

ALTER TABLE "public"."loans"
  ADD CONSTRAINT "loans_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."notifications"
  ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."services"
  ADD CONSTRAINT "services_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."ticket_items"
  ADD CONSTRAINT "ticket_items_ticket_id_fkey" FOREIGN KEY (ticket_id) REFERENCES public.tickets(id) ON DELETE CASCADE;

ALTER TABLE "public"."tickets"
  ADD CONSTRAINT "tickets_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."credit_installments"
  ADD CONSTRAINT "credit_installments_transaction_id_fkey" FOREIGN KEY (transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL;

ALTER TABLE "public"."investments"
  ADD CONSTRAINT "investments_transaction_id_fkey" FOREIGN KEY (transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL;

ALTER TABLE "public"."loan_payments"
  ADD CONSTRAINT "loan_payments_transaction_id_fkey" FOREIGN KEY (transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL;

ALTER TABLE "public"."loans"
  ADD CONSTRAINT "loans_transaction_id_fkey" FOREIGN KEY (transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_service_id_fkey" FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE SET NULL;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_ticket_id_fkey" FOREIGN KEY (ticket_id) REFERENCES public.tickets(id) ON DELETE CASCADE;

ALTER TABLE "public"."transactions"
  ADD CONSTRAINT "transactions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."trip_expense_shares"
  ADD CONSTRAINT "trip_expense_shares_expense_id_fkey" FOREIGN KEY (expense_id) REFERENCES public.trip_expenses(id) ON DELETE CASCADE;

ALTER TABLE "public"."trip_expenses"
  ADD CONSTRAINT "trip_expenses_transaction_id_fkey" FOREIGN KEY (transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL;

ALTER TABLE "public"."trip_expense_shares"
  ADD CONSTRAINT "trip_expense_shares_member_id_fkey" FOREIGN KEY (member_id) REFERENCES public.trip_members(id) ON DELETE CASCADE;

ALTER TABLE "public"."trip_expenses"
  ADD CONSTRAINT "trip_expenses_paid_by_member_id_fkey" FOREIGN KEY (paid_by_member_id) REFERENCES public.trip_members(id);

ALTER TABLE "public"."trip_members"
  ADD CONSTRAINT "trip_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE "public"."trips"
  ADD CONSTRAINT "trips_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."trip_expenses"
  ADD CONSTRAINT "trip_expenses_trip_id_fkey" FOREIGN KEY (trip_id) REFERENCES public.trips(id) ON DELETE CASCADE;

ALTER TABLE "public"."trip_members"
  ADD CONSTRAINT "trip_members_trip_id_fkey" FOREIGN KEY (trip_id) REFERENCES public.trips(id) ON DELETE CASCADE;

ALTER TABLE "public"."user_settings"
  ADD CONSTRAINT "user_settings_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX idx_cards_user_id ON public.cards USING btree (user_id);

CREATE INDEX idx_credit_installments_base ON public.credit_installments USING btree (credit_purchase_id, base_currency);

CREATE INDEX idx_credit_installments_due_date ON public.credit_installments USING btree (due_date);

CREATE INDEX idx_credit_installments_paid ON public.credit_installments USING btree (paid);

CREATE INDEX idx_credit_installments_purchase_id ON public.credit_installments USING btree (credit_purchase_id);

CREATE INDEX idx_credit_installments_transaction_id ON public.credit_installments USING btree (transaction_id);

CREATE INDEX idx_credit_purchases_base ON public.credit_purchases USING btree (user_id, base_currency);

CREATE INDEX idx_credit_purchases_card_id ON public.credit_purchases USING btree (card_id);

CREATE INDEX idx_credit_purchases_start_date ON public.credit_purchases USING btree (start_date);

CREATE INDEX idx_credit_purchases_user_id ON public.credit_purchases USING btree (user_id);

CREATE INDEX idx_expense_plans_user_id ON public.expense_plans USING btree (user_id);

CREATE INDEX idx_investments_base ON public.investments USING btree (user_id, base_currency);

CREATE INDEX idx_investments_is_liquidated ON public.investments USING btree (is_liquidated);

CREATE INDEX idx_investments_maturity_date ON public.investments USING btree (maturity_date);

CREATE INDEX idx_investments_start_date ON public.investments USING btree (start_date);

CREATE INDEX idx_investments_type ON public.investments USING btree (investment_type);

CREATE INDEX idx_investments_user_id ON public.investments USING btree (user_id);

CREATE INDEX idx_loan_payments_base ON public.loan_payments USING btree (loan_id, base_currency);

CREATE INDEX idx_loan_payments_due_date ON public.loan_payments USING btree (due_date);

CREATE INDEX idx_loan_payments_loan_id ON public.loan_payments USING btree (loan_id);

CREATE INDEX idx_loan_payments_paid ON public.loan_payments USING btree (paid);

CREATE INDEX idx_loan_payments_transaction_id ON public.loan_payments USING btree (transaction_id);

CREATE INDEX idx_loans_base ON public.loans USING btree (user_id, base_currency);

CREATE INDEX idx_loans_due_date ON public.loans USING btree (due_date);

CREATE INDEX idx_loans_loan_type ON public.loans USING btree (loan_type);

CREATE INDEX idx_loans_start_date ON public.loans USING btree (start_date);

CREATE INDEX idx_loans_status ON public.loans USING btree (status);

CREATE INDEX idx_loans_user_id ON public.loans USING btree (user_id);

CREATE INDEX idx_notifications_member_id ON public.notifications USING btree (((DATA ->> 'member_id'::text)))
  WHERE (TYPE = 'trip_invite'::text);

CREATE INDEX idx_notifications_user_created ON public.notifications USING btree (user_id, created_at DESC);

CREATE INDEX idx_services_base ON public.services USING btree (user_id, base_currency);

CREATE INDEX idx_services_user_id ON public.services USING btree (user_id);

CREATE INDEX idx_ticket_items_ticket_id ON public.ticket_items USING btree (ticket_id);

CREATE INDEX idx_tickets_ticket_date ON public.tickets USING btree (ticket_date);

CREATE INDEX idx_tickets_user_id ON public.tickets USING btree (user_id);

CREATE INDEX idx_transactions_balance_total ON public.transactions USING btree (balance_total);

CREATE INDEX idx_transactions_base ON public.transactions USING btree (user_id, base_currency);

CREATE INDEX idx_transactions_date ON public.transactions USING btree (date);

CREATE INDEX idx_transactions_due_date ON public.transactions USING btree (due_date);

CREATE INDEX idx_transactions_paid ON public.transactions USING btree (paid);

CREATE INDEX idx_transactions_parent_id ON public.transactions USING btree (parent_transaction_id);

CREATE INDEX idx_transactions_service_id ON public.transactions USING btree (service_id);

CREATE INDEX idx_transactions_ticket_id ON public.transactions USING btree (ticket_id);

CREATE INDEX idx_transactions_type ON public.transactions USING btree (TYPE);

CREATE INDEX idx_transactions_user_id ON public.transactions USING btree (user_id);

CREATE INDEX idx_trip_expense_shares_expense_id ON public.trip_expense_shares USING btree (expense_id);

CREATE INDEX idx_trip_expense_shares_member_id ON public.trip_expense_shares USING btree (member_id);

CREATE INDEX idx_trip_expenses_transaction_id ON public.trip_expenses USING btree (transaction_id);

CREATE INDEX idx_trip_expenses_trip_id ON public.trip_expenses USING btree (trip_id);

CREATE INDEX idx_trip_members_invite_token ON public.trip_members USING btree (invite_token);

CREATE INDEX idx_trip_members_trip_id ON public.trip_members USING btree (trip_id);

CREATE INDEX idx_trip_members_user_id ON public.trip_members USING btree (user_id);

CREATE UNIQUE INDEX uniq_service_period ON public.transactions USING btree (service_id, period_key)
  WHERE (service_id IS NOT NULL);

CREATE TRIGGER update_cards_updated_at
  BEFORE UPDATE ON public.cards
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trg_fill_money_defaults
  BEFORE INSERT OR UPDATE ON public.credit_installments
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_money_defaults();

CREATE TRIGGER update_credit_installments_updated_at
  BEFORE UPDATE ON public.credit_installments
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trg_fill_money_defaults
  BEFORE INSERT OR UPDATE ON public.credit_purchases
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_money_defaults();

CREATE TRIGGER update_credit_purchases_updated_at
  BEFORE UPDATE ON public.credit_purchases
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_expense_plans_updated_at
  BEFORE UPDATE ON public.expense_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trg_fill_money_defaults
  BEFORE INSERT OR UPDATE ON public.investments
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_money_defaults();

CREATE TRIGGER update_investments_updated_at
  BEFORE UPDATE ON public.investments
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trg_fill_money_defaults
  BEFORE INSERT OR UPDATE ON public.loan_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_money_defaults();

CREATE TRIGGER update_loan_payments_updated_at
  BEFORE UPDATE ON public.loan_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trg_fill_money_defaults
  BEFORE INSERT OR UPDATE ON public.loans
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_money_defaults();

CREATE TRIGGER update_loans_updated_at
  BEFORE UPDATE ON public.loans
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trg_fill_money_defaults
  BEFORE INSERT OR UPDATE ON public.services
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_money_defaults();

CREATE TRIGGER update_services_updated_at
  BEFORE UPDATE ON public.services
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_tickets_updated_at
  BEFORE UPDATE ON public.tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trg_fill_money_defaults
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_money_defaults();

CREATE TRIGGER update_transactions_updated_at
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER trg_fill_money_defaults
  BEFORE INSERT OR UPDATE ON public.trip_expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_money_defaults();

CREATE TRIGGER update_trip_expenses_updated_at
  BEFORE UPDATE ON public.trip_expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_trips_updated_at
  BEFORE UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE POLICY "Users can delete their own cards" ON "public"."cards"
  FOR DELETE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users can insert their own cards" ON "public"."cards"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users can update their own cards" ON "public"."cards"
  FOR UPDATE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users can view their own cards" ON "public"."cards"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users can delete own credit installments" ON "public"."credit_installments"
  FOR DELETE
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.credit_purchases
  WHERE ((credit_purchases.id = credit_installments.credit_purchase_id) AND (credit_purchases.user_id = auth.uid())))));

CREATE POLICY "Users can insert own credit installments" ON "public"."credit_installments"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.credit_purchases
  WHERE ((credit_purchases.id = credit_installments.credit_purchase_id) AND (credit_purchases.user_id = auth.uid())))));

CREATE POLICY "Users can update own credit installments" ON "public"."credit_installments"
  FOR UPDATE
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.credit_purchases
  WHERE ((credit_purchases.id = credit_installments.credit_purchase_id) AND (credit_purchases.user_id = auth.uid())))));

CREATE POLICY "Users can view own credit installments" ON "public"."credit_installments"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.credit_purchases
  WHERE ((credit_purchases.id = credit_installments.credit_purchase_id) AND (credit_purchases.user_id = auth.uid())))));

CREATE POLICY "Users can delete own credit purchases" ON "public"."credit_purchases"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert own credit purchases" ON "public"."credit_purchases"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update own credit purchases" ON "public"."credit_purchases"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can view own credit purchases" ON "public"."credit_purchases"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "rates readable" ON "public"."exchange_rates"
  FOR SELECT
  TO "authenticated"
  USING (true);

CREATE POLICY "Users can delete own expense plans" ON "public"."expense_plans"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert own expense plans" ON "public"."expense_plans"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update own expense plans" ON "public"."expense_plans"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can view own expense plans" ON "public"."expense_plans"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can delete own investments" ON "public"."investments"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert own investments" ON "public"."investments"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update own investments" ON "public"."investments"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can view own investments" ON "public"."investments"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can delete own loan payments" ON "public"."loan_payments"
  FOR DELETE
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.loans
  WHERE ((loans.id = loan_payments.loan_id) AND (loans.user_id = auth.uid())))));

CREATE POLICY "Users can insert own loan payments" ON "public"."loan_payments"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.loans
  WHERE ((loans.id = loan_payments.loan_id) AND (loans.user_id = auth.uid())))));

CREATE POLICY "Users can update own loan payments" ON "public"."loan_payments"
  FOR UPDATE
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.loans
  WHERE ((loans.id = loan_payments.loan_id) AND (loans.user_id = auth.uid())))));

CREATE POLICY "Users can view own loan payments" ON "public"."loan_payments"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.loans
  WHERE ((loans.id = loan_payments.loan_id) AND (loans.user_id = auth.uid())))));

CREATE POLICY "Users can delete own loans" ON "public"."loans"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert own loans" ON "public"."loans"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update own loans" ON "public"."loans"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can view own loans" ON "public"."loans"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can delete own notifications" ON "public"."notifications"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can update own notifications" ON "public"."notifications"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can view own notifications" ON "public"."notifications"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can delete their own services" ON "public"."services"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert their own services" ON "public"."services"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update their own services" ON "public"."services"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can view their own services" ON "public"."services"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can delete own ticket items" ON "public"."ticket_items"
  FOR DELETE
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.tickets
  WHERE ((tickets.id = ticket_items.ticket_id) AND (tickets.user_id = auth.uid())))));

CREATE POLICY "Users can insert own ticket items" ON "public"."ticket_items"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.tickets
  WHERE ((tickets.id = ticket_items.ticket_id) AND (tickets.user_id = auth.uid())))));

CREATE POLICY "Users can update own ticket items" ON "public"."ticket_items"
  FOR UPDATE
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.tickets
  WHERE ((tickets.id = ticket_items.ticket_id) AND (tickets.user_id = auth.uid())))));

CREATE POLICY "Users can view own ticket items" ON "public"."ticket_items"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.tickets
  WHERE ((tickets.id = ticket_items.ticket_id) AND (tickets.user_id = auth.uid())))));

CREATE POLICY "Users can delete own tickets" ON "public"."tickets"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert own tickets" ON "public"."tickets"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update own tickets" ON "public"."tickets"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can view own tickets" ON "public"."tickets"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can delete own transactions" ON "public"."transactions"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can insert own transactions" ON "public"."transactions"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can update own transactions" ON "public"."transactions"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Users can view own transactions" ON "public"."transactions"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "Expense managers can delete shares" ON "public"."trip_expense_shares"
  FOR DELETE
  TO PUBLIC
  USING (public.can_manage_trip_expense(expense_id));

CREATE POLICY "Expense managers can insert shares" ON "public"."trip_expense_shares"
  FOR INSERT
  TO PUBLIC
  WITH CHECK (public.can_manage_trip_expense(expense_id));

CREATE POLICY "Involved members can settle shares" ON "public"."trip_expense_shares"
  FOR UPDATE
  TO PUBLIC
  USING (public.can_settle_trip_expense_share(expense_id, member_id))
  WITH CHECK (public.can_settle_trip_expense_share(expense_id, member_id));

CREATE POLICY "Members can view expense shares" ON "public"."trip_expense_shares"
  FOR SELECT
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.trip_expenses e
  WHERE ((e.id = trip_expense_shares.expense_id) AND public.is_trip_member(e.trip_id)))));

CREATE POLICY "Members can view trip expenses" ON "public"."trip_expenses"
  FOR SELECT
  TO PUBLIC
  USING (public.is_trip_member(trip_id));

CREATE POLICY "Members can add guests and creators themselves" ON "public"."trip_members"
  FOR INSERT
  TO PUBLIC
  WITH
    CHECK
    ((((user_id IS NULL) AND (email IS NULL) AND (invite_status = 'accepted'::text) AND (is_admin = false) AND public.is_trip_member(trip_id)) OR ((user_id = auth.uid()) AND
    (EXISTS ( SELECT 1
   FROM public.trips t
  WHERE ((t.id = trip_members.trip_id) AND (t.created_by = auth.uid())))))));

CREATE POLICY "Members can view trip members" ON "public"."trip_members"
  FOR SELECT
  TO PUBLIC
  USING ((public.is_trip_member(trip_id) OR (user_id = auth.uid())));

CREATE POLICY "Trip admins can delete members" ON "public"."trip_members"
  FOR DELETE
  TO PUBLIC
  USING (public.is_trip_admin(trip_id));

CREATE POLICY "Trip admins can update members" ON "public"."trip_members"
  FOR UPDATE
  TO PUBLIC
  USING (public.is_trip_admin(trip_id));

CREATE POLICY "Members can view their trips" ON "public"."trips"
  FOR SELECT
  TO PUBLIC
  USING (((created_by = auth.uid()) OR public.is_trip_member(id)));

CREATE POLICY "Trip admins can update trips" ON "public"."trips"
  FOR UPDATE
  TO PUBLIC
  USING (public.is_trip_admin(id));

CREATE POLICY "Trip creators can delete trips" ON "public"."trips"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = created_by));

CREATE POLICY "Users can create trips" ON "public"."trips"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = created_by));

CREATE POLICY "own settings insert" ON "public"."user_settings"
  FOR INSERT
  TO "authenticated"
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "own settings select" ON "public"."user_settings"
  FOR SELECT
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "own settings update" ON "public"."user_settings"
  FOR UPDATE
  TO "authenticated"
  USING ((( SELECT auth.uid() AS uid) = user_id))
  WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users can delete own receipts" ON "storage"."objects"
  FOR DELETE
  TO PUBLIC
  USING (((bucket_id = 'receipts'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));

CREATE POLICY "Users can upload own receipts" ON "storage"."objects"
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((bucket_id = 'receipts'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));

CREATE POLICY "Users can view own receipts" ON "storage"."objects"
  FOR SELECT
  TO PUBLIC
  USING (((bucket_id = 'receipts'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));

COMMENT ON COLUMN "public"."credit_installments"."paid" IS 'Indicates if installment has been paid';

COMMENT ON COLUMN "public"."credit_installments"."paid_date" IS 'Actual date when installment was paid (NULL if not paid)';

COMMENT ON COLUMN "public"."credit_installments"."transaction_id" IS 'References the transaction created when this installment was paid (NULL until paid)';

COMMENT ON COLUMN "public"."investments"."actual_return" IS 'Actual profit received upon liquidation';

COMMENT ON COLUMN "public"."investments"."amount" IS 'Initial investment amount (capital)';

COMMENT ON COLUMN "public"."investments"."annual_rate" IS 'Annual interest rate (TNA) in percentage';

COMMENT ON COLUMN "public"."investments"."currency" IS 'Currency code for foreign currency purchases (USD, EUR, etc.)';

COMMENT ON COLUMN "public"."investments"."estimated_return" IS 'Estimated profit at maturity';

COMMENT ON COLUMN "public"."investments"."exchange_rate" IS 'Exchange rate in ARS at the time of purchase';

COMMENT ON COLUMN "public"."investments"."investment_type" IS 'Type of investment: plazo_fijo, fci, bonos, acciones, crypto, letras, cedears, cauciones, fondos_comunes_inversion, compra_divisas';

COMMENT ON COLUMN "public"."investments"."is_liquidated" IS 'Whether the investment has been liquidated/cashed out';

COMMENT ON COLUMN "public"."investments"."transaction_id" IS 'References the transaction created when investment is liquidated (NULL until liquidated)';

COMMENT ON COLUMN "public"."loan_payments"."transaction_id" IS 'References the transaction created when this payment was made (NULL until paid)';

COMMENT ON COLUMN "public"."loans"."counterparty_name" IS 'Name of the person/entity the loan is with';

COMMENT ON COLUMN "public"."loans"."interest_rate" IS 'Simple interest rate as percentage (0 = no interest)';

COMMENT ON COLUMN "public"."loans"."loan_type" IS 'given = money lent to someone, received = money borrowed from someone';

COMMENT ON COLUMN "public"."loans"."payment_mode" IS 'single = one-time payment, installments = multiple payments';

COMMENT ON COLUMN "public"."loans"."principal_amount" IS 'Original loan amount without interest';

COMMENT ON COLUMN "public"."loans"."total_amount" IS 'Total amount including interest (principal * (1 + rate/100))';

COMMENT ON COLUMN "public"."loans"."transaction_id" IS 'References the transaction created when loan was originated';

COMMENT ON COLUMN "public"."transactions"."balance_total" IS 'Cumulative balance after this transaction. NULL for legacy transactions (created before this feature), calculated value for new transactions.';

COMMENT ON COLUMN "public"."transactions"."due_date" IS 'Due date for the installment payment';

COMMENT ON COLUMN "public"."transactions"."paid" IS 'Indicates if a credit installment has been paid';

COMMENT ON COLUMN "public"."transactions"."parent_transaction_id" IS 'Groups installments from the same credit card purchase';

COMMENT ON TABLE "public"."credit_installments" IS 'Individual installments for credit card purchases. Transactions are created only when marked as paid.';

COMMENT ON TABLE "public"."credit_purchases" IS 'Stores credit card purchases with installment plans';

COMMENT ON TABLE "public"."investments" IS 'Stores user investments with tracking of liquidation status';

COMMENT ON TABLE "public"."loan_payments" IS 'Individual payments/installments for loans. Transactions are created when payments are registered.';

COMMENT ON TABLE "public"."loans" IS 'Stores loans given to others and received from others';

COMMENT ON TABLE "public"."transactions" IS 'Financial transactions. Transactions with balance_total = NULL are legacy records created before balance tracking was implemented.';

GRANT EXECUTE ON FUNCTION "public"."can_manage_trip_expense"(uuid) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."can_manage_trip_expense"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_manage_trip_expense"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_manage_trip_expense"(uuid) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."can_settle_trip_expense_share"(uuid, uuid) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."can_settle_trip_expense_share"(uuid, uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_settle_trip_expense_share"(uuid, uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_settle_trip_expense_share"(uuid, uuid) TO "service_role";

REVOKE ALL ON FUNCTION "public"."fill_money_defaults"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."fill_money_defaults"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."fill_money_defaults"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."get_user_id_by_email"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_user_id_by_email"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."get_user_id_by_email"(text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_trip_admin"(uuid) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."is_trip_admin"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_trip_admin"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_trip_admin"(uuid) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_trip_member"(uuid) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."is_trip_member"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_trip_member"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_trip_member"(uuid) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_trip_owner"(uuid) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."is_trip_owner"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_trip_owner"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_trip_owner"(uuid) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."update_updated_at_column"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cards" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."cards" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cards" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."cards" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credit_installments" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."credit_installments" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credit_installments" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credit_installments" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credit_purchases" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."credit_purchases" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credit_purchases" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."credit_purchases" TO "service_role";

REVOKE ALL ON TABLE "public"."exchange_rates" FROM "authenticated";

GRANT SELECT ON TABLE "public"."exchange_rates" TO "authenticated";

REVOKE ALL ON TABLE "public"."exchange_rates" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."exchange_rates" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."exchange_rates" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."expense_plans" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."expense_plans" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."expense_plans" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."expense_plans" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."investments" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."investments" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."investments" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."investments" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."loan_payments" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."loan_payments" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."loan_payments" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."loan_payments" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."loans" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."loans" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."loans" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."loans" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notifications" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."notifications" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notifications" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."notifications" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."services" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."services" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."services" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."services" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."ticket_items" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."ticket_items" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."ticket_items" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."ticket_items" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."tickets" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."tickets" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."tickets" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."tickets" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."transactions" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."transactions" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."transactions" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."transactions" TO "service_role";

REVOKE ALL ON TABLE "public"."trip_expense_shares" FROM "anon";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."trip_expense_shares" TO "anon";

REVOKE ALL ON TABLE "public"."trip_expense_shares" FROM "authenticated";

REVOKE ALL ("is_settled") ON TABLE "public"."trip_expense_shares" FROM "authenticated";

GRANT UPDATE ("is_settled") ON TABLE "public"."trip_expense_shares" TO "authenticated";

REVOKE ALL ("settled_at") ON TABLE "public"."trip_expense_shares" FROM "authenticated";

GRANT UPDATE ("settled_at") ON TABLE "public"."trip_expense_shares" TO "authenticated";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE "public"."trip_expense_shares" TO "authenticated";

REVOKE ALL ON TABLE "public"."trip_expense_shares" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_expense_shares" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_expense_shares" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_expenses" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."trip_expenses" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_expenses" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_expenses" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_members" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."trip_members" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_members" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_members" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trips" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."trips" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trips" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trips" TO "service_role";

REVOKE ALL ON TABLE "public"."user_settings" FROM "authenticated";

REVOKE ALL ("ars_rate_type") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("ars_rate_type"), UPDATE ("ars_rate_type") ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ("updated_at") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT UPDATE ("updated_at") ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ("user_id") ON TABLE "public"."user_settings" FROM "authenticated";

GRANT INSERT ("user_id") ON TABLE "public"."user_settings" TO "authenticated";

GRANT SELECT ON TABLE "public"."user_settings" TO "authenticated";

REVOKE ALL ON TABLE "public"."user_settings" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."user_settings" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."user_settings" TO "service_role";

ALTER TABLE "public"."trip_expenses"
  ADD CONSTRAINT "trip_expenses_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX idx_trip_expenses_created_by ON public.trip_expenses USING btree (created_by);

CREATE POLICY "Members can insert own trip expenses" ON "public"."trip_expenses"
  FOR INSERT
  TO PUBLIC
  WITH CHECK (((created_by = ( SELECT auth.uid() AS uid)) AND public.is_trip_member(trip_id) AND (EXISTS ( SELECT 1
   FROM public.trip_members m
  WHERE ((m.id = trip_expenses.paid_by_member_id) AND (m.trip_id = trip_expenses.trip_id))))));

CREATE POLICY "Owners and creators can delete trip expenses" ON "public"."trip_expenses"
  FOR DELETE
  TO PUBLIC
  USING (((created_by = ( SELECT auth.uid() AS uid)) OR public.is_trip_owner(trip_id)));

CREATE POLICY "Owners and creators can update trip expenses" ON "public"."trip_expenses"
  FOR UPDATE
  TO PUBLIC
  USING (((created_by = ( SELECT auth.uid() AS uid)) OR public.is_trip_owner(trip_id)))
  WITH CHECK ((((created_by = ( SELECT auth.uid() AS uid)) OR public.is_trip_owner(trip_id)) AND public.is_trip_member(trip_id) AND (EXISTS ( SELECT 1
   FROM public.trip_members m
  WHERE ((m.id = trip_expenses.paid_by_member_id) AND (m.trip_id = trip_expenses.trip_id))))));

