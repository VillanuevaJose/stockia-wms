import { redirect } from 'next/navigation'
import { getActiveUserProfile } from '../../lib/auth'
import { AppLayoutClient } from '../../components/layout/AppLayoutClient'

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const profile = await getActiveUserProfile()
  if (!profile) {
    redirect('/login')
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
