'use client'

import { useParams } from 'next/navigation'
import { Suspense, useSyncExternalStore, type ReactNode } from 'react'
import { FavoritesProvider } from '@/components/favorites/favorites-provider'
import { Logo } from '@/components/shell/logo'
import { TokenUnlock } from '@/components/shell/token-unlock'
import { getSession, startSession, subscribeSession } from '@/lib/access'
import { isUnauthorized } from '@/lib/api-client'
import { fetchFavorites } from '@/lib/favorites/client'

type Props = { requiresToken: boolean; children: ReactNode }

async function unlock(token: string) {
  try {
    const favorites = await fetchFavorites({ token })
    if (!getSession()) startSession(token, favorites)
    return true
  } catch (error) {
    if (isUnauthorized(error)) return false
    throw error
  }
}

/** A stored token opens the reader immediately, including when offline. */
export function AccessGate({ requiresToken, children }: Props) {
  const session = useSyncExternalStore(
    subscribeSession,
    getSession,
    () => undefined,
  )

  if (requiresToken && !session) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center bg-surface px-6 pb-[12dvh]">
        {session === undefined ? (
          <div role="status">
            <Logo className="motion-safe:animate-pulse" />
            <Suspense fallback={<span className="sr-only">Loading</span>}>
              <LoadingLabel />
            </Suspense>
          </div>
        ) : (
          <TokenUnlock onSubmit={unlock} />
        )}
      </main>
    )
  }
  return (
    <FavoritesProvider
      key={session?.id}
      initialFavorites={session?.initialFavorites}
    >
      {children}
    </FavoritesProvider>
  )
}

// The gated shell must also read the route params under Suspense. Otherwise
// generateMetadata is the only param-dependent work during prerendering.
function LoadingLabel() {
  const { id } = useParams()
  return <span className="sr-only">{id ? 'Loading lesson' : 'Loading'}</span>
}
