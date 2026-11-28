import type {
  StaffPermission,
  StaffRole,
} from '@bowlbox/shared'

export interface AuthenticatedStaffUser {
  id: string
  venueId: string
  email: string
  displayName: string
  role: StaffRole
  active: boolean
}

export interface AuthenticatedStaff {
  sessionId: string
  expiresAt: Date
  user: AuthenticatedStaffUser
  permissions: readonly StaffPermission[]
}

declare global {
  namespace Express {
    interface Request {
      staff?: AuthenticatedStaff
    }
  }
}
