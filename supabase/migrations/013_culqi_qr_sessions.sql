-- Sesiones efímeras de cobro por QR / Link Culqi hacia el dispositivo del cliente
CREATE TABLE IF NOT EXISTS public.culqi_checkout_session (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  negocio_id UUID NOT NULL REFERENCES public.negocio(id) ON DELETE CASCADE,
  almacen_id UUID NOT NULL REFERENCES public.almacen(id) ON DELETE CASCADE,
  usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  cliente_id UUID REFERENCES public.cliente(id) ON DELETE SET NULL,
  serie TEXT NOT NULL DEFAULT 'B001' CHECK (serie IN ('B001', 'F001')),
  items JSONB NOT NULL,
  total_soles NUMERIC(12, 2) NOT NULL CHECK (total_soles > 0),
  empresa_nombre TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'PAGADA', 'EXPIRADA', 'CANCELADA')),
  culqi_charge_id TEXT,
  venta_id UUID REFERENCES public.venta(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '15 minutes'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_culqi_session_negocio_estado
  ON public.culqi_checkout_session(negocio_id, estado);

-- Acceso exclusivo desde API Routes de servidor mediante service role (sin exposición directa en cliente)
ALTER TABLE public.culqi_checkout_session ENABLE ROW LEVEL SECURITY;
