import { redirect } from 'next/navigation'
import { createClient } from '../../lib/supabase/server'
import { getActiveUserProfile } from '../../lib/auth'
import { PuntoDeVenta } from '../../components/ventas/PuntoDeVenta'

export const dynamic = 'force-dynamic'

export default async function VendedorPage() {
  const profile = await getActiveUserProfile()
  if (!profile) redirect('/login')

  const supabase = await createClient()

  // Consultar almacenes, inventario por sede, productos, clientes y política comercial del negocio en paralelo
  const [
    { data: usuarioExtra },
    { data: almacenesDb },
    { data: invRows },
    { data: prods },
    { data: clientesDb },
    { data: negocio },
  ] = await Promise.all([
    supabase
      .from('usuarios')
      .select('almacen:almacen_id(nombre, codigo)')
      .eq('id', profile.id)
      .maybeSingle(),
    supabase
      .from('almacen')
      .select('id, nombre, es_principal')
      .eq('negocio_id', profile.negocio_id)
      .eq('activo', true)
      .order('es_principal', { ascending: false }),
    supabase
      .from('inventario')
      .select('almacen_id, producto_id, stock_actual, almacen:almacen_id!inner(negocio_id)')
      .eq('almacen.negocio_id', profile.negocio_id),
    supabase
      .from('productos')
      .select(`
        id,
        sku,
        codigo_barras,
        nombre,
        precio_soles,
        stock,
        unidad_medida:unidad_medida_id (codigo)
      `)
      .eq('negocio_id', profile.negocio_id)
      .eq('activo', true)
      .order('nombre')
      .limit(1000),
    supabase
      .from('cliente')
      .select('id, nombre_o_razon_social, tipo_documento, numero_documento')
      .eq('negocio_id', profile.negocio_id)
      .order('nombre_o_razon_social')
      .limit(300),
    supabase
      .from('negocio')
      .select(
        'nombre, ruc, direccion, telefono, logo_url, politica_reembolso_dias, exigir_empaque_sellado, permitir_devolucion_parcial, politica_reembolso_texto'
      )
      .eq('id', profile.negocio_id)
      .maybeSingle(),
  ])

  const almacenes = almacenesDb || []
  const initialAlmacenId =
    almacenes.find((a) => a.id === profile.almacen_id)?.id ||
    almacenes.find((a) => a.es_principal)?.id ||
    almacenes[0]?.id ||
    ''

  const stockPorAlmacen: Record<string, Record<string, number>> = {}
  if (invRows) {
    for (const r of invRows) {
      if (!stockPorAlmacen[r.producto_id]) {
        stockPorAlmacen[r.producto_id] = {}
      }
      stockPorAlmacen[r.producto_id][r.almacen_id] = Number(r.stock_actual) || 0
    }
  }

  const items = (prods || []).map((p) => {
    const uniRel = Array.isArray(p.unidad_medida) ? p.unidad_medida[0] : p.unidad_medida
    return {
      id: p.id,
      sku: p.sku || 'S/N',
      codigo_barras: p.codigo_barras,
      nombre: p.nombre,
      precio: Number(p.precio_soles) || 0,
      stock: stockPorAlmacen[p.id]?.[initialAlmacenId] ?? 0,
      unidad: (uniRel as { codigo?: string } | null)?.codigo || 'UND',
    }
  })

  const culqiPub = process.env.NEXT_PUBLIC_CULQI_PUBLIC_KEY || ''
  const culqiSec = process.env.CULQI_SECRET_KEY || ''
  const hasCulqiConfigured = Boolean(culqiPub && culqiSec)
  const isCulqiSandbox = !hasCulqiConfigured || culqiPub.startsWith('pk_test_') || culqiSec.startsWith('sk_test_')

  const almacenRel = Array.isArray(usuarioExtra?.almacen)
    ? usuarioExtra.almacen[0]
    : usuarioExtra?.almacen
  const sedeNombre =
    (almacenRel as { nombre?: string } | null)?.nombre ||
    almacenes.find((a) => a.id === initialAlmacenId)?.nombre ||
    null

  return (
    <div className="space-y-6 font-sans">
      <div className="border-b border-[#E7E5DF] pb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-[28px] font-bold tracking-tight text-[#16201C] leading-[1.15]">
              Punto de Venta y Mostrador
            </h1>
            <p className="text-[12px] text-[#6B7A72] mt-0.5">
              Control de emisión de comprobantes, cobro multicanal y salida automática de stock en sede.
            </p>
          </div>
          <span className="font-sans text-[12px] text-[#6B7A72] tabular-nums">
            Comprobantes: <span className="font-bold text-[#16201C]">Boleta B001 / Factura F001</span>
          </span>
        </div>
      </div>

      <PuntoDeVenta
        hasCulqiConfigured={hasCulqiConfigured}
        isCulqiSandbox={isCulqiSandbox}
        initialProductos={items}
        sedeNombre={sedeNombre}
        almacenes={almacenes}
        stockPorAlmacen={stockPorAlmacen}
        initialAlmacenId={initialAlmacenId}
        clientes={clientesDb || []}
        vendedorNombre={profile.nombre_completo || 'Cajero'}
        negocioInfo={{
          nombre: negocio?.nombre || 'Empresa',
          ruc: negocio?.ruc || null,
          direccion: negocio?.direccion || null,
          telefono: negocio?.telefono || null,
          logo_url: negocio?.logo_url || null,
          permitirParcial: negocio?.permitir_devolucion_parcial ?? true,
        }}
        politicaReembolso={{
          dias: negocio?.politica_reembolso_dias ?? 7,
          exigirSellado: negocio?.exigir_empaque_sellado ?? true,
          texto: negocio?.politica_reembolso_texto || null,
        }}
        esAdmin={profile.rol === 'admin'}
      />
    </div>
  )
}
