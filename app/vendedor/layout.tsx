import { redirect } from 'next/navigation'
import { getActiveUserProfile } from '../../lib/auth'
import { AppLayoutClient } from '../../components/layout/AppLayoutClient'

export default async function VendedorLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const profile = await getActiveUserProfile()
  if (!profile) {
    redirect('/login')
  }

  if (profile.rol === 'almacenero') {
    redirect('/admin')
  }

  return (
    <AppLayoutClient
      userName={profile.nombre_completo}
      userRole={profile.rol}
      userEmail={profile.email}
    >
      {children}
    </AppLayoutClient>
  )
}
