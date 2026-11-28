export type StaffErrorCode =
  | 'invalid_credentials'
  | 'account_inactive'
  | 'staff_user_not_found'
  | 'email_in_use'
  | 'last_manager_required'
  | 'cannot_deactivate_self'

export class StaffError extends Error {
  constructor(
    readonly code: StaffErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message)
    this.name = 'StaffError'
  }
}
