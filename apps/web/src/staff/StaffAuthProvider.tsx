import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  roleHasPermission,
  type StaffPermission,
  type StaffRole,
  type StaffSessionResponse,
  type StaffUser,
} from '@bowlbox/shared'

import {
  ApiClientError,
  fetchStaffSession,
  getApiErrorMessage,
  loginStaff,
  logoutStaff,
} from '../api/client.ts'

type StaffAuthStatus = 'loading' | 'anonymous' | 'authenticated'

interface StaffAuthContextValue {
  status: StaffAuthStatus
  user: StaffUser | null
  role: StaffRole | null
  permissions: readonly StaffPermission[]
  expiresAt: string | null
  loadError: string | null
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  hasPermission: (permission: StaffPermission) => boolean
}

interface LoadingAuthState {
  status: 'loading'
  user: null
  role: null
  permissions: readonly StaffPermission[]
  expiresAt: null
  loadError: null
}

interface AnonymousAuthState {
  status: 'anonymous'
  user: null
  role: null
  permissions: readonly StaffPermission[]
  expiresAt: null
  loadError: string | null
}

interface AuthenticatedAuthState {
  status: 'authenticated'
  user: StaffUser
  role: StaffRole
  permissions: readonly StaffPermission[]
  expiresAt: string
  loadError: null
}

type StaffAuthState =
  | LoadingAuthState
  | AnonymousAuthState
  | AuthenticatedAuthState

const StaffAuthContext = createContext<StaffAuthContextValue | null>(null)

function authFromSession(
  session: StaffSessionResponse,
): AuthenticatedAuthState {
  return {
    user: session.user,
    role: session.user.role,
    permissions: session.permissions,
    expiresAt: session.expiresAt,
    loadError: null,
    status: 'authenticated',
  }
}

const anonymousState: AnonymousAuthState = {
  user: null,
  role: null,
  permissions: [],
  expiresAt: null,
  loadError: null,
  status: 'anonymous',
}

export function StaffAuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StaffAuthState>({
    status: 'loading',
    user: null,
    role: null,
    permissions: [],
    expiresAt: null,
    loadError: null,
  })

  useEffect(() => {
    const controller = new AbortController()

    void fetchStaffSession(controller.signal)
      .then((session) => {
        setState(authFromSession(session))
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return
        }

        if (error instanceof ApiClientError && error.status === 401) {
          setState(anonymousState)
          return
        }

        setState({
          ...anonymousState,
          loadError: getApiErrorMessage(error),
        })
      })

    return () => {
      controller.abort()
    }
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const session = await loginStaff({ email, password })
    setState(authFromSession(session))
  }, [])

  const logout = useCallback(async () => {
    try {
      await logoutStaff()
    } finally {
      setState(anonymousState)
    }
  }, [])

  const value = useMemo<StaffAuthContextValue>(() => {
    if (state.status === 'loading') {
      return {
        status: 'loading',
        user: null,
        role: null,
        permissions: [],
        expiresAt: null,
        loadError: null,
        login,
        logout,
        hasPermission: () => false,
      }
    }

    return {
      status: state.status,
      user: state.user,
      role: state.role,
      permissions: state.permissions,
      expiresAt: state.expiresAt,
      loadError: state.loadError,
      login,
      logout,
      hasPermission: (permission) =>
        state.role !== null && roleHasPermission(state.role, permission),
    }
  }, [state, login, logout])

  return (
    <StaffAuthContext.Provider value={value}>
      {children}
    </StaffAuthContext.Provider>
  )
}

export function useStaffAuth(): StaffAuthContextValue {
  const context = useContext(StaffAuthContext)

  if (!context) {
    throw new Error('useStaffAuth must be used inside StaffAuthProvider.')
  }

  return context
}
