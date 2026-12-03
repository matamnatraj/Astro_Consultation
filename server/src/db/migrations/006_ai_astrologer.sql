-- AI Astrologer (chat and voice), astrologer-approved interpretation rules, chat translations,
-- and human voice calls (WebRTC) on consultations.

ALTER TABLE client_profiles ADD COLUMN ai_consent_at timestamptz;

CREATE TABLE ai_sessions (
  session_id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         uuid NOT NULL REFERENCES client_profiles(client_id),
  user_id           uuid NOT NULL REFERENCES user_accounts(user_id),
  birth_profile_id  uuid NOT NULL REFERENCES birth_profiles(birth_profile_id),
  mode              text NOT NULL CHECK (mode IN ('chat','voice')),
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
  language          text NOT NULL DEFAULT 'en',
  is_free           boolean NOT NULL DEFAULT false,
  rate_paise        int NOT NULL DEFAULT 0,
  minutes           int NOT NULL DEFAULT 0,
  held_paise        int NOT NULL DEFAULT 0,
  charged_paise     int,
  questions         int NOT NULL DEFAULT 0,
  started_at        timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz,
  ended_at          timestamptz,
  end_reason        text,
  flagged           boolean NOT NULL DEFAULT false,
  flag_reason       text,
  reviewed_at       timestamptz,
  reviewed_by       uuid REFERENCES user_accounts(user_id),
  handoff_summary   text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_sessions_client_idx ON ai_sessions (client_id, created_at DESC);
CREATE INDEX ai_sessions_active_idx ON ai_sessions (status, expires_at);
CREATE UNIQUE INDEX ai_one_active_per_client ON ai_sessions (client_id) WHERE status = 'active';

CREATE TABLE ai_messages (
  message_id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     uuid NOT NULL REFERENCES ai_sessions(session_id) ON DELETE CASCADE,
  role           text NOT NULL CHECK (role IN ('user','assistant','notice')),
  content        text NOT NULL,
  model          text,
  tool_trace     jsonb NOT NULL DEFAULT '[]',
  usage          jsonb,
  safety         jsonb,
  reported       boolean NOT NULL DEFAULT false,
  report_reason  text,
  created_at     timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ai_messages_session_idx ON ai_messages (session_id, created_at);

CREATE TABLE ai_rules (
  rule_id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  topic        text NOT NULL,
  title        text NOT NULL,
  body         text NOT NULL,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','retired')),
  approved_by  text,
  updated_by   uuid REFERENCES user_accounts(user_id),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE wallet_transactions ADD COLUMN ai_session_id uuid REFERENCES ai_sessions(session_id);
CREATE INDEX wallet_txn_ai_idx ON wallet_transactions (ai_session_id);

CREATE TABLE message_translations (
  message_id  uuid NOT NULL REFERENCES messages(message_id) ON DELETE CASCADE,
  lang        text NOT NULL,
  text        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, lang)
);
