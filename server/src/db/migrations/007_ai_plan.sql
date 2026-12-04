-- AI Plus: a monthly plan paid from the VEDA Wallet. One row per billing period; renewals add a new row.

CREATE TABLE ai_subscriptions (
  subscription_id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         uuid NOT NULL REFERENCES client_profiles(client_id),
  user_id           uuid NOT NULL REFERENCES user_accounts(user_id),
  plan              text NOT NULL DEFAULT 'ai_plus',
  price_paise       int NOT NULL CHECK (price_paise >= 0),
  minutes_included  int NOT NULL CHECK (minutes_included >= 0),
  minutes_used      int NOT NULL DEFAULT 0 CHECK (minutes_used >= 0),
  period_start      timestamptz NOT NULL DEFAULT now(),
  period_end        timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired')),
  auto_renew        boolean NOT NULL DEFAULT true,
  cancelled_at      timestamptz,
  renewed_from      uuid REFERENCES ai_subscriptions(subscription_id),
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ai_one_active_plan_per_client ON ai_subscriptions (client_id) WHERE status = 'active';
CREATE INDEX ai_subscriptions_due_idx ON ai_subscriptions (status, period_end);

ALTER TABLE ai_sessions ADD COLUMN subscription_id uuid REFERENCES ai_subscriptions(subscription_id);
ALTER TABLE ai_sessions ADD COLUMN plan_minutes_used int;

ALTER TABLE wallet_transactions DROP CONSTRAINT wallet_transactions_type_check;
ALTER TABLE wallet_transactions ADD CONSTRAINT wallet_transactions_type_check
  CHECK (type IN ('recharge','bonus','hold','release','refund','adjustment','purchase'));
ALTER TABLE wallet_transactions ADD COLUMN subscription_id uuid REFERENCES ai_subscriptions(subscription_id);

-- One personal reading per kundli, day and language; generated on first view.
CREATE TABLE ai_daily_readings (
  birth_profile_id  uuid NOT NULL REFERENCES birth_profiles(birth_profile_id) ON DELETE CASCADE,
  reading_date      date NOT NULL,
  language          text NOT NULL,
  content           text NOT NULL,
  tool_trace        jsonb NOT NULL DEFAULT '[]',
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (birth_profile_id, reading_date, language)
);
