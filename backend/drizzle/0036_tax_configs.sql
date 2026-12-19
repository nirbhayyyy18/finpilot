-- Config-driven India income tax slabs, rebates, surcharge, cess, and deduction caps (PRD 11.14, 12.2).
CREATE TABLE IF NOT EXISTS public.tax_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  fy text NOT NULL,
  regime text NOT NULL CHECK (regime IN ('old', 'new')),
  config jsonb NOT NULL,
  source_url text,
  effective_from date,
  verified_at date
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_tax_configs_fy_regime ON public.tax_configs (fy, regime);
--> statement-breakpoint
ALTER TABLE public.tax_configs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tax_configs TO finpilot_app;
--> statement-breakpoint
DROP POLICY IF EXISTS tax_configs_select_all ON public.tax_configs;
DROP POLICY IF EXISTS tax_configs_insert_admin ON public.tax_configs;
DROP POLICY IF EXISTS tax_configs_update_admin ON public.tax_configs;
DROP POLICY IF EXISTS tax_configs_delete_admin ON public.tax_configs;
CREATE POLICY tax_configs_select_all ON public.tax_configs FOR SELECT TO finpilot_app USING (true);
CREATE POLICY tax_configs_insert_admin ON public.tax_configs FOR INSERT TO finpilot_app
WITH CHECK (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY tax_configs_update_admin ON public.tax_configs FOR UPDATE TO finpilot_app
USING (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid))
WITH CHECK (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY tax_configs_delete_admin ON public.tax_configs FOR DELETE TO finpilot_app
USING (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint
INSERT INTO public.tax_configs (fy, regime, config, source_url, effective_from, verified_at)
VALUES
  (
    '2024-25',
    'old',
    '{
      "standardDeductionMinor": "5000000",
      "slabs": [
        {"upToMinor": "25000000", "rateBps": 0},
        {"upToMinor": "50000000", "rateBps": 500},
        {"upToMinor": "100000000", "rateBps": 2000},
        {"upToMinor": null, "rateBps": 3000}
      ],
      "rebate": {"taxableIncomeLimitMinor": "50000000", "maximumMinor": "1250000"},
      "surchargeTiers": [
        {"aboveMinor": "500000000", "rateBps": 1000},
        {"aboveMinor": "1000000000", "rateBps": 1500},
        {"aboveMinor": "2000000000", "rateBps": 2500},
        {"aboveMinor": "5000000000", "rateBps": 3700}
      ],
      "cessBps": 400,
      "deductionCaps": {
        "sec80CMinor": "15000000",
        "sec80DMinor": "10000000",
        "sec80CCD1BMinor": "5000000",
        "homeLoanInterestMinor": "20000000",
        "hraAllowed": true
      }
    }'::jsonb,
    'https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1',
    '2024-04-01',
    '2026-12-18'
  ),
  (
    '2024-25',
    'new',
    '{
      "standardDeductionMinor": "7500000",
      "slabs": [
        {"upToMinor": "30000000", "rateBps": 0},
        {"upToMinor": "70000000", "rateBps": 500},
        {"upToMinor": "100000000", "rateBps": 1000},
        {"upToMinor": "120000000", "rateBps": 1500},
        {"upToMinor": "150000000", "rateBps": 2000},
        {"upToMinor": null, "rateBps": 3000}
      ],
      "rebate": {"taxableIncomeLimitMinor": "70000000", "maximumMinor": "2500000"},
      "surchargeTiers": [
        {"aboveMinor": "500000000", "rateBps": 1000},
        {"aboveMinor": "1000000000", "rateBps": 1500},
        {"aboveMinor": "2000000000", "rateBps": 2500}
      ],
      "cessBps": 400,
      "deductionCaps": {
        "sec80CMinor": "0",
        "sec80DMinor": "0",
        "sec80CCD1BMinor": "0",
        "homeLoanInterestMinor": "0",
        "hraAllowed": false
      }
    }'::jsonb,
    'https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1',
    '2024-04-01',
    '2026-12-18'
  ),
  (
    '2025-26',
    'old',
    '{
      "standardDeductionMinor": "5000000",
      "slabs": [
        {"upToMinor": "25000000", "rateBps": 0},
        {"upToMinor": "50000000", "rateBps": 500},
        {"upToMinor": "100000000", "rateBps": 2000},
        {"upToMinor": null, "rateBps": 3000}
      ],
      "rebate": {"taxableIncomeLimitMinor": "50000000", "maximumMinor": "1250000"},
      "surchargeTiers": [
        {"aboveMinor": "500000000", "rateBps": 1000},
        {"aboveMinor": "1000000000", "rateBps": 1500},
        {"aboveMinor": "2000000000", "rateBps": 2500},
        {"aboveMinor": "5000000000", "rateBps": 3700}
      ],
      "cessBps": 400,
      "deductionCaps": {
        "sec80CMinor": "15000000",
        "sec80DMinor": "10000000",
        "sec80CCD1BMinor": "5000000",
        "homeLoanInterestMinor": "20000000",
        "hraAllowed": true
      }
    }'::jsonb,
    'https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1',
    '2025-04-01',
    '2026-12-18'
  ),
  (
    '2025-26',
    'new',
    '{
      "standardDeductionMinor": "7500000",
      "slabs": [
        {"upToMinor": "40000000", "rateBps": 0},
        {"upToMinor": "80000000", "rateBps": 500},
        {"upToMinor": "120000000", "rateBps": 1000},
        {"upToMinor": "160000000", "rateBps": 1500},
        {"upToMinor": "200000000", "rateBps": 2000},
        {"upToMinor": "240000000", "rateBps": 2500},
        {"upToMinor": null, "rateBps": 3000}
      ],
      "rebate": {"taxableIncomeLimitMinor": "120000000", "maximumMinor": "6000000"},
      "surchargeTiers": [
        {"aboveMinor": "500000000", "rateBps": 1000},
        {"aboveMinor": "1000000000", "rateBps": 1500},
        {"aboveMinor": "2000000000", "rateBps": 2500}
      ],
      "cessBps": 400,
      "deductionCaps": {
        "sec80CMinor": "0",
        "sec80DMinor": "0",
        "sec80CCD1BMinor": "0",
        "homeLoanInterestMinor": "0",
        "hraAllowed": false
      }
    }'::jsonb,
    'https://www.incometax.gov.in/iec/foportal/help/individual/return-applicable-1',
    '2025-04-01',
    '2026-12-18'
  )
ON CONFLICT (fy, regime) DO NOTHING;
