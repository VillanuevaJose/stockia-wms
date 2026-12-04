import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const pathname = request.nextUrl.pathname

  const isProtectedPath =
    pathname.startsWith('/admin') ||
    pathname.startsWith('/almacenero') ||
    pathname.startsWith('/vendedor')

  const isAuthPath = pathname.startsWith('/login') || pathname.startsWith('/registro')

  if (!isProtectedPath && !isAuthPath) {
    return supabaseResponse
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (user) {
    // Consultar rol y estado real en public.usuarios (nunca confiar en user_metadata editable)
    const { data: perfil } = await supabase
      .from('usuarios')
      .select('rol, activo, negocio_id')
      .eq('id', user.id)
      .maybeSingle()

    if (!perfil || perfil.activo === false || !perfil.negocio_id) {
      if (isProtectedPath) {
        const redirectUrl = request.nextUrl.clone()
        redirectUrl.pathname = '/login'
        redirectUrl.searchParams.set('error', perfil?.activo === false ? 'desactivado' : 'sin_perfil')
        return NextResponse.redirect(redirectUrl)
      }
      return supabaseResponse
    }

    const rol = perfil.rol

    if (isAuthPath) {
      const redirectUrl = request.nextUrl.clone()
      redirectUrl.pathname = rol === 'vendedor' ? '/vendedor' : '/admin'
      return NextResponse.redirect(redirectUrl)
    }

    if (rol === 'vendedor') {
      const allowedVendedor =
        pathname === '/vendedor' ||
        pathname.startsWith('/vendedor/') ||
        pathname === '/admin/productos' ||
        pathname.startsWith('/admin/ventas') ||
        pathname === '/admin/asistente' ||
        pathname.startsWith('/admin/asistente/')

      if (!allowedVendedor && (pathname.startsWith('/admin') || pathname.startsWith('/almacenero'))) {
        const redirectUrl = request.nextUrl.clone()
        redirectUrl.pathname = '/vendedor'
        return NextResponse.redirect(redirectUrl)
      }
    } else if (rol === 'almacenero') {
      const forbiddenAlmacenero =
        pathname.startsWith('/admin/usuarios') ||
        pathname.startsWith('/admin/configuracion') ||
        pathname.startsWith('/admin/auditoria') ||
        pathname.startsWith('/admin/ventas') ||
        pathname.startsWith('/vendedor')

      if (forbiddenAlmacenero) {
        const redirectUrl = request.nextUrl.clone()
        redirectUrl.pathname = '/admin'
        return NextResponse.redirect(redirectUrl)
      }
    }

    return supabaseResponse
  }

  if (isProtectedPath) {
    const redirectUrl = request.nextUrl.clone()
    redirectUrl.pathname = '/login'
    return NextResponse.redirect(redirectUrl)
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
