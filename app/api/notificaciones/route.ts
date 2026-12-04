import { NextResponse } from 'next/server'
import { getActiveUserProfile } from '@/lib/auth'
import { getNotificacionesParaUsuario } from '@/lib/queries/notificaciones'

export const dynamic = 'force-dynamic'

export async function GET() {
  const profile = await getActiveUserProfile()
  if (!profile) {
    return NextResponse.json({ error: 'Sesión no iniciada.' }, { status: 401 })
  }

  const items = await getNotificacionesParaUsuario(profile)
  return NextResponse.json({
    rol: profile.rol,
    items,
  })
}
