import { z } from 'zod'
import { getCulqiQrSessionPublic } from '@/lib/culqi/server'
import { PagarQrClient } from './PagarQrClient'

export const dynamic = 'force-dynamic'

export default async function PagarQrPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  if (!z.string().uuid().safeParse(id).success) {
    return <PagarQrClient initialSession={null} />
  }

  const session = await getCulqiQrSessionPublic(id)
  if (!session) {
    return <PagarQrClient initialSession={null} />
  }

  return (
    <PagarQrClient
      initialSession={{
        id: session.id,
        empresaNombre: session.empresaNombre,
        serie: session.serie,
        items: session.items,
        totalSoles: session.totalSoles,
        estado: session.estado,
        chargeId: session.chargeId,
      }}
    />
  )
}
