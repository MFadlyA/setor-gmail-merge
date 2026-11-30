-- ==============================================================================
-- SETOR GMAIL BY WINTER - COMPLETE DATABASE SCHEMA (SUPABASE / PUBLIC SCHEMA)
-- Regenerated from live DB via: pg_dump --schema-only --schema=public
-- Dumped from PostgreSQL 17.11 (post-Fase 2b, 2026-12-01):
-- English statuses, deposit_credentials, deposit_checks, deposit_categories,
-- without legacy columns or unused tables.
-- ==============================================================================

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: pg_database_owner
--

CREATE SCHEMA public;


ALTER SCHEMA public OWNER TO pg_database_owner;

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: pg_database_owner
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: handle_new_user(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  v_name text;
BEGIN
  v_name := COALESCE(
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'name',
    split_part(new.email, '@', 1),
    'Pengguna'
  );

  INSERT INTO public.profiles (id, name, email)
  VALUES (new.id, v_name, new.email)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.wallets (user_id, balance, minimum_withdrawal)
  VALUES (new.id, 0, 5000)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN new;
END;
$$;


ALTER FUNCTION public.handle_new_user() OWNER TO postgres;

--
-- Name: is_admin(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'auth'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u
    LEFT JOIN public.profiles p ON p.id = u.id
    WHERE u.id = auth.uid()
      AND (
        LOWER(u.email) = 'komangabiw@gmail.com'
        OR LOWER(COALESCE(p.role, '')) = 'admin'
      )
  );
$$;


ALTER FUNCTION public.is_admin() OWNER TO postgres;

--
-- Name: protect_profile_privileged_fields(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_profile_privileged_fields() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'auth'
    AS $$
DECLARE
  v_jwt_role text := COALESCE(current_setting('request.jwt.claim.role', true), '');
BEGIN
  -- Izinkan operasi internal database trigger (auth.uid() IS NULL) & service_role
  IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin') THEN
    IF auth.uid() IS NULL OR v_jwt_role = 'service_role' THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Izinkan admin terverifikasi
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.id <> auth.uid() THEN
      RAISE EXCEPTION 'Akses ditolak: Tidak dapat membuat profil untuk pengguna lain.';
    END IF;
    NEW.role := 'User';
    NEW.telegram_chat_id := NULL;
    NEW.telegram_linked_at := NULL;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Akses ditolak: ID profil tidak dapat diubah.';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Akses ditolak: Email profil tidak dapat diubah secara langsung.';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Akses ditolak: Anda tidak memiliki izin untuk mengubah role akun.';
    END IF;
    IF NEW.telegram_chat_id IS DISTINCT FROM OLD.telegram_chat_id
       OR NEW.telegram_linked_at IS DISTINCT FROM OLD.telegram_linked_at THEN
      RAISE EXCEPTION 'Akses ditolak: Hubungan Telegram hanya dapat diubah melalui server.';
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;


ALTER FUNCTION public.protect_profile_privileged_fields() OWNER TO postgres;

--
-- Name: rls_auto_enable(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


ALTER FUNCTION public.rls_auto_enable() OWNER TO postgres;

--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$;


ALTER FUNCTION public.set_updated_at() OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: app_settings; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.app_settings (
    key character varying(100) NOT NULL,
    value jsonb NOT NULL,
    description text,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);


ALTER TABLE public.app_settings OWNER TO postgres;

--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_id uuid,
    actor_email text,
    event text NOT NULL,
    target_id text,
    ip text,
    country text,
    details jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.audit_logs OWNER TO postgres;

--
-- Name: dana_webhook_logs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.dana_webhook_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    original_partner_reference_no character varying(128),
    original_reference_no character varying(128),
    merchant_id character varying(64),
    latest_transaction_status character varying(16),
    transaction_status_desc text,
    amount_value character varying(32),
    amount_currency character varying(8),
    raw_payload jsonb NOT NULL,
    verified_path text,
    received_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);


ALTER TABLE public.dana_webhook_logs OWNER TO postgres;

--
-- Name: deposit_categories; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.deposit_categories (
    id character varying(50) NOT NULL,
    label character varying(100) NOT NULL,
    price integer NOT NULL,
    description text,
    badge character varying(50),
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);


ALTER TABLE public.deposit_categories OWNER TO postgres;

--
-- Name: deposit_checks; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.deposit_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    deposit_id uuid NOT NULL,
    result text NOT NULL,
    detail text,
    source text DEFAULT 'bot'::text NOT NULL,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT deposit_checks_result_check CHECK ((result = ANY (ARRAY['pending'::text, 'live'::text, 'dead'::text, 'need_2fa'::text, 'need_phone_verify'::text, 'captcha_checkpoint'::text, 'unknown'::text])))
);


ALTER TABLE public.deposit_checks OWNER TO postgres;

--
-- Name: deposit_credentials; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.deposit_credentials (
    deposit_id uuid NOT NULL,
    password text,
    totp_secret text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.deposit_credentials OWNER TO postgres;

--
-- Name: deposits; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.deposits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    gmail character varying(255) NOT NULL,
    normalized_gmail character varying(255) NOT NULL,
    category_id character varying(50) DEFAULT 'good'::character varying NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    amount integer NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    contact_info text,
    check_status text,
    CONSTRAINT deposits_check_status_check CHECK ((check_status = ANY (ARRAY['pending'::text, 'live'::text, 'dead'::text, 'need_2fa'::text, 'need_phone_verify'::text, 'captcha_checkpoint'::text, 'unknown'::text]))),
    CONSTRAINT deposits_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'checking'::character varying, 'accepted'::character varying, 'rejected'::character varying])::text[])))
);


ALTER TABLE public.deposits OWNER TO postgres;

--
-- Name: profiles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    name character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    role character varying(20) DEFAULT 'User'::character varying NOT NULL,
    avatar_url text,
    whatsapp_channel_url text DEFAULT 'https://www.whatsapp.com/channel/0029VbEImqX7j6gFzKU9Qy1Y'::text,
    dana_number character varying(20),
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    telegram_chat_id text,
    telegram_linked_at timestamp with time zone,
    notify_telegram boolean DEFAULT true NOT NULL,
    CONSTRAINT profiles_role_check CHECK (((role)::text = ANY ((ARRAY['User'::character varying, 'Admin'::character varying, 'Reseller'::character varying])::text[])))
);


ALTER TABLE public.profiles OWNER TO postgres;

--
-- Name: telegram_bot_sessions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.telegram_bot_sessions (
    chat_id text NOT NULL,
    state jsonb NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);


ALTER TABLE public.telegram_bot_sessions OWNER TO postgres;

--
-- Name: telegram_link_codes; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.telegram_link_codes (
    code text NOT NULL,
    chat_id text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT telegram_link_codes_code_check CHECK ((code ~ '^[0-9]{6}$'::text))
);


ALTER TABLE public.telegram_link_codes OWNER TO postgres;

--
-- Name: transactions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    type character varying(20) NOT NULL,
    amount bigint NOT NULL,
    title character varying(255) NOT NULL,
    description text,
    status character varying(20) DEFAULT 'success'::character varying NOT NULL,
    reference_id uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT transactions_status_check CHECK (((status)::text = ANY ((ARRAY['success'::character varying, 'pending'::character varying, 'failed'::character varying])::text[]))),
    CONSTRAINT transactions_type_check CHECK (((type)::text = ANY ((ARRAY['deposit'::character varying, 'withdrawal'::character varying, 'bonus'::character varying, 'refund'::character varying, 'adjustment'::character varying])::text[])))
);


ALTER TABLE public.transactions OWNER TO postgres;

--
-- Name: user_activity_logs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.user_activity_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_id uuid,
    actor_email text,
    event text NOT NULL,
    target_id text,
    target_type text,
    ip text,
    country text,
    user_agent text,
    details jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.user_activity_logs OWNER TO postgres;

--
-- Name: wallets; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.wallets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    balance bigint DEFAULT 0 NOT NULL,
    total_earned bigint DEFAULT 0 NOT NULL,
    total_withdrawn bigint DEFAULT 0 NOT NULL,
    minimum_withdrawal bigint DEFAULT 5000 NOT NULL,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT wallets_balance_check CHECK ((balance >= 0)),
    CONSTRAINT wallets_minimum_withdrawal_check CHECK ((minimum_withdrawal > 0)),
    CONSTRAINT wallets_total_earned_check CHECK ((total_earned >= 0)),
    CONSTRAINT wallets_total_withdrawn_check CHECK ((total_withdrawn >= 0))
);


ALTER TABLE public.wallets OWNER TO postgres;

--
-- Name: withdrawals; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.withdrawals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    amount bigint NOT NULL,
    tax_fee integer DEFAULT 0 NOT NULL,
    net_amount bigint NOT NULL,
    method character varying(20) NOT NULL,
    account_number character varying(20) NOT NULL,
    account_name character varying(255),
    status character varying(20) DEFAULT 'diproses'::character varying NOT NULL,
    admin_note text,
    processed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    dana_partner_reference_no character varying(64),
    dana_reference_no character varying(64),
    dana_response_code character varying(32),
    dana_response_message text,
    dana_checked_at timestamp with time zone,
    CONSTRAINT withdrawals_amount_check CHECK ((amount >= 0)),
    CONSTRAINT withdrawals_method_check CHECK (((method)::text = 'DANA'::text)),
    CONSTRAINT withdrawals_net_amount_check CHECK ((net_amount >= 0)),
    CONSTRAINT withdrawals_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying, 'success'::character varying, 'rejected'::character varying, 'failed'::character varying])::text[]))),
    CONSTRAINT withdrawals_tax_fee_check CHECK ((tax_fee >= 0))
);


ALTER TABLE public.withdrawals OWNER TO postgres;

--
-- Name: app_settings app_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.app_settings
    ADD CONSTRAINT app_settings_pkey PRIMARY KEY (key);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: dana_webhook_logs dana_webhook_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.dana_webhook_logs
    ADD CONSTRAINT dana_webhook_logs_pkey PRIMARY KEY (id);


--
-- Name: deposit_categories deposit_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.deposit_categories
    ADD CONSTRAINT deposit_categories_pkey PRIMARY KEY (id);


--
-- Name: deposit_checks deposit_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.deposit_checks
    ADD CONSTRAINT deposit_checks_pkey PRIMARY KEY (id);


--
-- Name: deposit_credentials deposit_credentials_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.deposit_credentials
    ADD CONSTRAINT deposit_credentials_pkey PRIMARY KEY (deposit_id);


--
-- Name: deposits deposits_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.deposits
    ADD CONSTRAINT deposits_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_email_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_email_key UNIQUE (email);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_telegram_chat_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_telegram_chat_id_key UNIQUE (telegram_chat_id);


--
-- Name: telegram_bot_sessions telegram_bot_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.telegram_bot_sessions
    ADD CONSTRAINT telegram_bot_sessions_pkey PRIMARY KEY (chat_id);


--
-- Name: telegram_link_codes telegram_link_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.telegram_link_codes
    ADD CONSTRAINT telegram_link_codes_pkey PRIMARY KEY (code);


--
-- Name: transactions transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_pkey PRIMARY KEY (id);


--
-- Name: user_activity_logs user_activity_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.user_activity_logs
    ADD CONSTRAINT user_activity_logs_pkey PRIMARY KEY (id);


--
-- Name: wallets wallets_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_pkey PRIMARY KEY (id);


--
-- Name: wallets wallets_user_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_user_id_key UNIQUE (user_id);


--
-- Name: withdrawals withdrawals_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.withdrawals
    ADD CONSTRAINT withdrawals_pkey PRIMARY KEY (id);


--
-- Name: deposit_checks_deposit_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX deposit_checks_deposit_id_idx ON public.deposit_checks USING btree (deposit_id, checked_at DESC);


--
-- Name: idx_audit_logs_actor_email; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_audit_logs_actor_email ON public.audit_logs USING btree (actor_email, created_at DESC);


--
-- Name: idx_audit_logs_created_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_audit_logs_created_at ON public.audit_logs USING btree (created_at DESC);


--
-- Name: idx_audit_logs_event_created; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_audit_logs_event_created ON public.audit_logs USING btree (event, created_at DESC);


--
-- Name: idx_deposits_check_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_deposits_check_status ON public.deposits USING btree (check_status, created_at DESC);


--
-- Name: idx_deposits_created_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_deposits_created_at ON public.deposits USING btree (created_at DESC);


--
-- Name: idx_deposits_normalized_gmail; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_deposits_normalized_gmail ON public.deposits USING btree (normalized_gmail);


--
-- Name: idx_deposits_normalized_lower; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_deposits_normalized_lower ON public.deposits USING btree (lower((normalized_gmail)::text));


--
-- Name: idx_deposits_status_created; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_deposits_status_created ON public.deposits USING btree (status, created_at DESC);


--
-- Name: idx_deposits_user_created; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_deposits_user_created ON public.deposits USING btree (user_id, created_at DESC);


--
-- Name: idx_deposits_user_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_deposits_user_status ON public.deposits USING btree (user_id, status);


--
-- Name: idx_profiles_email; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_profiles_email ON public.profiles USING btree (email);


--
-- Name: idx_telegram_bot_sessions_expires; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_telegram_bot_sessions_expires ON public.telegram_bot_sessions USING btree (expires_at);


--
-- Name: idx_telegram_link_codes_chat; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_telegram_link_codes_chat ON public.telegram_link_codes USING btree (chat_id);


--
-- Name: idx_telegram_link_codes_expires; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_telegram_link_codes_expires ON public.telegram_link_codes USING btree (expires_at);


--
-- Name: idx_transactions_created_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_transactions_created_at ON public.transactions USING btree (created_at DESC);


--
-- Name: idx_transactions_user_created; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_transactions_user_created ON public.transactions USING btree (user_id, created_at DESC);


--
-- Name: idx_transactions_user_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_transactions_user_id ON public.transactions USING btree (user_id);


--
-- Name: idx_user_activity_logs_actor_created; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_user_activity_logs_actor_created ON public.user_activity_logs USING btree (actor_id, created_at DESC);


--
-- Name: idx_user_activity_logs_created_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_user_activity_logs_created_at ON public.user_activity_logs USING btree (created_at DESC);


--
-- Name: idx_user_activity_logs_email_created; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_user_activity_logs_email_created ON public.user_activity_logs USING btree (actor_email, created_at DESC);


--
-- Name: idx_user_activity_logs_event_created; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_user_activity_logs_event_created ON public.user_activity_logs USING btree (event, created_at DESC);


--
-- Name: idx_wallets_user_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_wallets_user_id ON public.wallets USING btree (user_id);


--
-- Name: idx_withdrawals_created_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_withdrawals_created_at ON public.withdrawals USING btree (created_at DESC);


--
-- Name: idx_withdrawals_dana_partner_ref_unique; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX idx_withdrawals_dana_partner_ref_unique ON public.withdrawals USING btree (dana_partner_reference_no) WHERE (dana_partner_reference_no IS NOT NULL);


--
-- Name: idx_withdrawals_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_withdrawals_status ON public.withdrawals USING btree (status);


--
-- Name: idx_withdrawals_status_dana_ref; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_withdrawals_status_dana_ref ON public.withdrawals USING btree (status, dana_partner_reference_no);


--
-- Name: idx_withdrawals_user_created; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_withdrawals_user_created ON public.withdrawals USING btree (user_id, created_at DESC);


--
-- Name: idx_withdrawals_user_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_withdrawals_user_id ON public.withdrawals USING btree (user_id);


--
-- Name: profiles trg_protect_profile_privileged_fields; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_protect_profile_privileged_fields BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privileged_fields();


--
-- Name: deposits trigger_deposits_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trigger_deposits_updated_at BEFORE UPDATE ON public.deposits FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: profiles trigger_profiles_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trigger_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: wallets trigger_wallets_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trigger_wallets_updated_at BEFORE UPDATE ON public.wallets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: withdrawals trigger_withdrawals_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trigger_withdrawals_updated_at BEFORE UPDATE ON public.withdrawals FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: deposit_checks deposit_checks_deposit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.deposit_checks
    ADD CONSTRAINT deposit_checks_deposit_id_fkey FOREIGN KEY (deposit_id) REFERENCES public.deposits(id) ON DELETE CASCADE;


--
-- Name: deposit_credentials deposit_credentials_deposit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.deposit_credentials
    ADD CONSTRAINT deposit_credentials_deposit_id_fkey FOREIGN KEY (deposit_id) REFERENCES public.deposits(id) ON DELETE CASCADE;


--
-- Name: deposits deposits_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.deposits
    ADD CONSTRAINT deposits_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.deposit_categories(id);


--
-- Name: deposits deposits_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.deposits
    ADD CONSTRAINT deposits_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: transactions transactions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: wallets wallets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: withdrawals withdrawals_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.withdrawals
    ADD CONSTRAINT withdrawals_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: deposit_categories Public read categories; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "Public read categories" ON public.deposit_categories FOR SELECT USING (true);


--
-- Name: app_settings Public read settings; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "Public read settings" ON public.app_settings FOR SELECT USING (true);


--
-- Name: deposits User manage own deposits; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "User manage own deposits" ON public.deposits USING ((auth.uid() = user_id));


--
-- Name: withdrawals User manage own withdrawals; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "User manage own withdrawals" ON public.withdrawals USING ((auth.uid() = user_id));


--
-- Name: profiles User read own profile; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "User read own profile" ON public.profiles FOR SELECT USING ((auth.uid() = id));


--
-- Name: transactions User read own transactions; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "User read own transactions" ON public.transactions FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: wallets User read own wallet; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "User read own wallet" ON public.wallets FOR SELECT USING ((auth.uid() = user_id));


--
-- Name: profiles User update own profile; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "User update own profile" ON public.profiles FOR UPDATE USING ((auth.uid() = id));


--
-- Name: app_settings; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

--
-- Name: app_settings app_settings_admin_all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY app_settings_admin_all ON public.app_settings USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: app_settings app_settings_read_all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY app_settings_read_all ON public.app_settings FOR SELECT USING (true);


--
-- Name: audit_logs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: deposit_categories categories_admin_all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY categories_admin_all ON public.deposit_categories USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: deposit_categories categories_read_all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY categories_read_all ON public.deposit_categories FOR SELECT USING (true);


--
-- Name: dana_webhook_logs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.dana_webhook_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: deposit_categories; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.deposit_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: deposit_checks; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.deposit_checks ENABLE ROW LEVEL SECURITY;

--
-- Name: deposit_credentials; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.deposit_credentials ENABLE ROW LEVEL SECURITY;

--
-- Name: deposits; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.deposits ENABLE ROW LEVEL SECURITY;

--
-- Name: deposits deposits_admin_write; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY deposits_admin_write ON public.deposits FOR INSERT WITH CHECK (public.is_admin());


--
-- Name: deposits deposits_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY deposits_select_own ON public.deposits FOR SELECT USING (((auth.uid() = user_id) OR public.is_admin()));


--
-- Name: deposits deposits_update_admin; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY deposits_update_admin ON public.deposits FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles profiles_insert_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY profiles_insert_own ON public.profiles FOR INSERT WITH CHECK ((((auth.uid() = id) AND ((role)::text = 'User'::text)) OR public.is_admin()));


--
-- Name: profiles profiles_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY profiles_select_own ON public.profiles FOR SELECT USING (((auth.uid() = id) OR public.is_admin()));


--
-- Name: profiles profiles_update_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE USING (((auth.uid() = id) OR public.is_admin())) WITH CHECK (((auth.uid() = id) OR public.is_admin()));


--
-- Name: telegram_bot_sessions; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.telegram_bot_sessions ENABLE ROW LEVEL SECURITY;

--
-- Name: telegram_link_codes; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.telegram_link_codes ENABLE ROW LEVEL SECURITY;

--
-- Name: transactions; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

--
-- Name: transactions transactions_admin_all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY transactions_admin_all ON public.transactions USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: transactions transactions_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY transactions_select_own ON public.transactions FOR SELECT USING (((auth.uid() = user_id) OR public.is_admin()));


--
-- Name: user_activity_logs; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.user_activity_logs ENABLE ROW LEVEL SECURITY;

--
-- Name: wallets; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;

--
-- Name: wallets wallets_admin_all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY wallets_admin_all ON public.wallets USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: wallets wallets_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY wallets_select_own ON public.wallets FOR SELECT USING (((auth.uid() = user_id) OR public.is_admin()));


--
-- Name: withdrawals; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;

--
-- Name: withdrawals withdrawals_admin_insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY withdrawals_admin_insert ON public.withdrawals FOR INSERT WITH CHECK (public.is_admin());


--
-- Name: withdrawals withdrawals_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY withdrawals_select_own ON public.withdrawals FOR SELECT USING (((auth.uid() = user_id) OR public.is_admin()));


--
-- Name: withdrawals withdrawals_update_admin; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY withdrawals_update_admin ON public.withdrawals FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION handle_new_user(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.handle_new_user() TO anon;
GRANT ALL ON FUNCTION public.handle_new_user() TO authenticated;
GRANT ALL ON FUNCTION public.handle_new_user() TO service_role;


--
-- Name: FUNCTION is_admin(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_admin() TO anon;
GRANT ALL ON FUNCTION public.is_admin() TO authenticated;
GRANT ALL ON FUNCTION public.is_admin() TO service_role;


--
-- Name: FUNCTION protect_profile_privileged_fields(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.protect_profile_privileged_fields() TO anon;
GRANT ALL ON FUNCTION public.protect_profile_privileged_fields() TO authenticated;
GRANT ALL ON FUNCTION public.protect_profile_privileged_fields() TO service_role;


--
-- Name: FUNCTION rls_auto_enable(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.rls_auto_enable() TO anon;
GRANT ALL ON FUNCTION public.rls_auto_enable() TO authenticated;
GRANT ALL ON FUNCTION public.rls_auto_enable() TO service_role;


--
-- Name: FUNCTION set_updated_at(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.set_updated_at() TO anon;
GRANT ALL ON FUNCTION public.set_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.set_updated_at() TO service_role;


--
-- Name: TABLE app_settings; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.app_settings TO anon;
GRANT ALL ON TABLE public.app_settings TO authenticated;
GRANT ALL ON TABLE public.app_settings TO service_role;


--
-- Name: TABLE audit_logs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.audit_logs TO service_role;


--
-- Name: TABLE dana_webhook_logs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.dana_webhook_logs TO anon;
GRANT ALL ON TABLE public.dana_webhook_logs TO authenticated;
GRANT ALL ON TABLE public.dana_webhook_logs TO service_role;


--
-- Name: TABLE deposit_categories; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.deposit_categories TO anon;
GRANT ALL ON TABLE public.deposit_categories TO authenticated;
GRANT ALL ON TABLE public.deposit_categories TO service_role;


--
-- Name: TABLE deposit_checks; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.deposit_checks TO anon;
GRANT ALL ON TABLE public.deposit_checks TO authenticated;
GRANT ALL ON TABLE public.deposit_checks TO service_role;


--
-- Name: TABLE deposit_credentials; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.deposit_credentials TO anon;
GRANT ALL ON TABLE public.deposit_credentials TO authenticated;
GRANT ALL ON TABLE public.deposit_credentials TO service_role;


--
-- Name: TABLE deposits; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.deposits TO anon;
GRANT ALL ON TABLE public.deposits TO authenticated;
GRANT ALL ON TABLE public.deposits TO service_role;


--
-- Name: TABLE profiles; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.profiles TO anon;
GRANT ALL ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;


--
-- Name: TABLE telegram_bot_sessions; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.telegram_bot_sessions TO service_role;


--
-- Name: TABLE telegram_link_codes; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.telegram_link_codes TO service_role;


--
-- Name: TABLE transactions; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.transactions TO anon;
GRANT ALL ON TABLE public.transactions TO authenticated;
GRANT ALL ON TABLE public.transactions TO service_role;


--
-- Name: TABLE user_activity_logs; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.user_activity_logs TO service_role;


--
-- Name: TABLE wallets; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.wallets TO anon;
GRANT ALL ON TABLE public.wallets TO authenticated;
GRANT ALL ON TABLE public.wallets TO service_role;


--
-- Name: TABLE withdrawals; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.withdrawals TO anon;
GRANT ALL ON TABLE public.withdrawals TO authenticated;
GRANT ALL ON TABLE public.withdrawals TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO service_role;
