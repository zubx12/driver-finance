-- =============================================================================
-- Driver Web Push Subscriptions & Daily Reminder Tracking
-- =============================================================================
-- Stores browser PushManager subscriptions per driver so both scheduled daily
-- reminders and manual Admin "Send Notification" actions can alert drivers on
-- their phone lock screens when rides are missing.
-- =============================================================================

ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS last_reminded_at date;

CREATE TABLE IF NOT EXISTS public.driver_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_id uuid NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_driver_push_subscriptions_driver_id
  ON public.driver_push_subscriptions (driver_id);

ALTER TABLE public.driver_push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Prevents driver A from reading, registering, updating, or deleting driver B's push subscriptions.
CREATE POLICY "driver_own_push_subscriptions"
  ON public.driver_push_subscriptions
  FOR ALL
  TO authenticated
  USING (driver_id = public.my_driver_id())
  WITH CHECK (driver_id = public.my_driver_id());

-- Allows admins to view active driver push endpoints and remove expired ones.
CREATE POLICY "admin_manage_push_subscriptions"
  ON public.driver_push_subscriptions
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
