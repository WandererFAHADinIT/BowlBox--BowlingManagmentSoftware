import {
  apiErrorResponseSchema,
  auditEventListResponseSchema,
  availabilityResponseSchema,
  bookingDetailsSchema,
  bookingHoldRequestSchema,
  bookingHoldResponseSchema,
  cancelPendingPaymentResponseSchema,
  cashPaymentResponseSchema,
  checkoutResponseSchema,
  createLaneBlockRequestSchema,
  createStaffUserRequestSchema,
  createWalkInBookingRequestSchema,
  paymentCompletionResponseSchema,
  simulatePaymentRequestSchema,
  staffDashboardOverviewSchema,
  staffLaneBlockSchema,
  staffLaneListResponseSchema,
  staffLaneSchema,
  staffLoginRequestSchema,
  staffReportsResponseSchema,
  staffSessionResponseSchema,
  staffBookingListResponseSchema,
  staffBookingSchema,
  staffUserListResponseSchema,
  staffUserSchema,
  staffWalkInBookingListResponseSchema,
  staffWalkInBookingSchema,
  updateLaneStatusRequestSchema,
  updateStaffUserRequestSchema,
  venueSettingsSchema,
  walkInOnlinePaymentSchema,
  type ApiErrorDetails,
  type AuditEventListResponse,
  type AuditEventQuery,
  type AvailabilityResponse,
  type BookingDetails,
  type BookingHoldRequest,
  type BookingHoldResponse,
  type CancelPendingPaymentResponse,
  type CashPaymentResponse,
  type CheckoutResponse,
  type CreateLaneBlockRequest,
  type CreateStaffUserRequest,
  type CreateWalkInBookingRequest,
  type LaneStatus,
  type PaymentCompletionResponse,
  type ReportsQuery,
  type SimulatedPaymentOutcome,
  type StaffBooking,
  type StaffBookingListResponse,
  type StaffDashboardOverview,
  type StaffLane,
  type StaffLaneBlock,
  type StaffLaneListResponse,
  type StaffLoginRequest,
  type StaffReportsResponse,
  type StaffSessionResponse,
  type StaffUser,
  type StaffUserListResponse,
  type StaffWalkInBooking,
  type StaffWalkInBookingListResponse,
  type UpdateStaffUserRequest,
  type VenueSettings,
  type WalkInOnlinePayment,
} from '@bowlbox/shared'

const DEFAULT_BASE_URL = '/api'

const baseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(
  /\/+$/,
  '',
)

interface ResponseSchema<T> {
  parse: (value: unknown) => T
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH'
  body?: unknown
  signal?: AbortSignal
}

export class ApiClientError extends Error {
  readonly code: string
  readonly status?: number
  readonly details?: ApiErrorDetails

  constructor(code: string, message: string, status?: number, details?: ApiErrorDetails) {
    super(message)
    this.name = 'ApiClientError'
    this.code = code
    this.status = status
    this.details = details
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function unexpectedResponse(status?: number): ApiClientError {
  return new ApiClientError(
    'unexpected_response',
    'The booking service returned an unexpected response.',
    status,
  )
}

async function request<T>(
  path: string,
  schema: ResponseSchema<T>,
  options: RequestOptions = {},
): Promise<T> {
  let response: Response

  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers:
        options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
      credentials: 'same-origin',
    })
  } catch (error) {
    if (isAbortError(error)) {
      throw error
    }

    throw new ApiClientError(
      'network_error',
      'Could not connect to the booking service. Make sure the API is running.',
    )
  }

  const responseText = await response.text()
  let payload: unknown = null

  if (responseText) {
    try {
      payload = JSON.parse(responseText)
    } catch {
      throw unexpectedResponse(response.status)
    }
  }

  if (!response.ok) {
    const parsedError = apiErrorResponseSchema.safeParse(payload)

    if (parsedError.success) {
      throw new ApiClientError(
        parsedError.data.error.code,
        parsedError.data.error.message,
        response.status,
        parsedError.data.error.details,
      )
    }

    throw unexpectedResponse(response.status)
  }

  if (!responseText) {
    throw unexpectedResponse(response.status)
  }

  try {
    return schema.parse(payload)
  } catch {
    throw unexpectedResponse(response.status)
  }
}

async function requestVoid(
  path: string,
  options: RequestOptions = {},
): Promise<void> {
  let response: Response

  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers:
        options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
      credentials: 'same-origin',
    })
  } catch (error) {
    if (isAbortError(error)) {
      throw error
    }

    throw new ApiClientError(
      'network_error',
      'Could not connect to the booking service. Make sure the API is running.',
    )
  }

  if (response.ok) {
    return
  }

  const responseText = await response.text()
  let payload: unknown = null

  if (responseText) {
    try {
      payload = JSON.parse(responseText)
    } catch {
      throw unexpectedResponse(response.status)
    }
  }

  const parsedError = apiErrorResponseSchema.safeParse(payload)

  if (parsedError.success) {
    throw new ApiClientError(
      parsedError.data.error.code,
      parsedError.data.error.message,
      response.status,
      parsedError.data.error.details,
    )
  }

  throw unexpectedResponse(response.status)
}

export function getApiErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.message
  }

  return 'Something went wrong. Please try again.'
}

export function fetchVenue(signal?: AbortSignal): Promise<VenueSettings> {
  return request('/venue', venueSettingsSchema, { signal })
}

export function fetchAvailability(
  date: string,
  signal?: AbortSignal,
): Promise<AvailabilityResponse> {
  return request(
    `/availability?date=${encodeURIComponent(date)}`,
    availabilityResponseSchema,
    { signal },
  )
}

export function createBookingHold(
  booking: BookingHoldRequest,
): Promise<BookingHoldResponse> {
  return request('/bookings/holds', bookingHoldResponseSchema, {
    method: 'POST',
    body: bookingHoldRequestSchema.parse(booking),
  })
}

export function fetchBooking(bookingId: string): Promise<BookingDetails> {
  return request(`/bookings/${encodeURIComponent(bookingId)}`, bookingDetailsSchema)
}

export function initiateCheckout(bookingId: string): Promise<CheckoutResponse> {
  return request(`/bookings/${encodeURIComponent(bookingId)}/checkout`, checkoutResponseSchema, {
    method: 'POST',
  })
}

export function completeSimulatedPayment(
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
): Promise<PaymentCompletionResponse> {
  return request(
    `/payments/${encodeURIComponent(paymentId)}/simulate`,
    paymentCompletionResponseSchema,
    {
      method: 'POST',
      body: simulatePaymentRequestSchema.parse({ outcome }),
    },
  )
}

export function loginStaff(
  credentials: StaffLoginRequest,
): Promise<StaffSessionResponse> {
  return request('/staff/auth/login', staffSessionResponseSchema, {
    method: 'POST',
    body: staffLoginRequestSchema.parse(credentials),
  })
}

export function fetchStaffSession(
  signal?: AbortSignal,
): Promise<StaffSessionResponse> {
  return request('/staff/auth/me', staffSessionResponseSchema, { signal })
}

export function logoutStaff(): Promise<void> {
  return requestVoid('/staff/auth/logout', {
    method: 'POST',
  })
}

export function fetchStaffUsers(
  signal?: AbortSignal,
): Promise<StaffUserListResponse> {
  return request('/staff/users', staffUserListResponseSchema, { signal })
}

export function createStaffUser(
  requestBody: CreateStaffUserRequest,
): Promise<StaffUser> {
  return request('/staff/users', staffUserSchema, {
    method: 'POST',
    body: createStaffUserRequestSchema.parse(requestBody),
  })
}

export function updateStaffUser(
  staffUserId: string,
  requestBody: UpdateStaffUserRequest,
): Promise<StaffUser> {
  return request(
    `/staff/users/${encodeURIComponent(staffUserId)}`,
    staffUserSchema,
    {
      method: 'PATCH',
      body: updateStaffUserRequestSchema.parse(requestBody),
    },
  )
}

export function fetchStaffLanes(
  signal?: AbortSignal,
): Promise<StaffLaneListResponse> {
  return request('/staff/lanes', staffLaneListResponseSchema, { signal })
}

export function createLaneBlock(
  laneId: string,
  requestBody: CreateLaneBlockRequest,
): Promise<StaffLaneBlock> {
  return request(
    `/staff/lanes/${encodeURIComponent(laneId)}/blocks`,
    staffLaneBlockSchema,
    {
      method: 'POST',
      body: createLaneBlockRequestSchema.parse(requestBody),
    },
  )
}

export function endLaneBlock(
  laneId: string,
  blockId: string,
): Promise<StaffLaneBlock> {
  return request(
    `/staff/lanes/${encodeURIComponent(laneId)}/blocks/${encodeURIComponent(blockId)}/end`,
    staffLaneBlockSchema,
    {
      method: 'POST',
    },
  )
}

export function updateLaneStatus(
  laneId: string,
  status: LaneStatus,
): Promise<StaffLane> {
  return request(
    `/staff/lanes/${encodeURIComponent(laneId)}/status`,
    staffLaneSchema,
    {
      method: 'PATCH',
      body: updateLaneStatusRequestSchema.parse({ status }),
    },
  )
}

export function createWalkInBooking(
  requestBody: CreateWalkInBookingRequest,
): Promise<StaffWalkInBooking> {
  return request(
    '/staff/bookings/walk-ins',
    staffWalkInBookingSchema,
    {
      method: 'POST',
      body: createWalkInBookingRequestSchema.parse(requestBody),
    },
  )
}

export function fetchStaffWalkInBookings(
  signal?: AbortSignal,
): Promise<StaffWalkInBookingListResponse> {
  return request(
    '/staff/bookings/walk-ins',
    staffWalkInBookingListResponseSchema,
    { signal },
  )
}

export function cancelPendingWalkInPayment(
  bookingId: string,
): Promise<CancelPendingPaymentResponse> {
  return request(
    `/staff/bookings/walk-ins/${encodeURIComponent(bookingId)}/cancel-pending-payment`,
    cancelPendingPaymentResponseSchema,
    {
      method: 'POST',
    },
  )
}

export function collectCashPayment(
  bookingId: string,
): Promise<CashPaymentResponse> {
  return request(
    `/staff/bookings/walk-ins/${encodeURIComponent(bookingId)}/cash-payments`,
    cashPaymentResponseSchema,
    {
      method: 'POST',
    },
  )
}

export function fetchWalkInPayment(
  token: string,
  signal?: AbortSignal,
): Promise<WalkInOnlinePayment> {
  return request(
    `/walk-in-payments/${encodeURIComponent(token)}`,
    walkInOnlinePaymentSchema,
    { signal },
  )
}

export function initiateWalkInCheckout(
  token: string,
): Promise<CheckoutResponse> {
  return request(
    `/walk-in-payments/${encodeURIComponent(token)}/checkout`,
    checkoutResponseSchema,
    {
      method: 'POST',
    },
  )
}

export function completeWalkInSimulatedPayment(
  token: string,
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
): Promise<PaymentCompletionResponse> {
  return request(
    `/walk-in-payments/${encodeURIComponent(token)}/payments/${encodeURIComponent(paymentId)}/simulate`,
    paymentCompletionResponseSchema,
    {
      method: 'POST',
      body: simulatePaymentRequestSchema.parse({ outcome }),
    },
  )
}

export function fetchStaffBookings(
  filter?: { date?: string; status?: string },
  signal?: AbortSignal,
): Promise<StaffBookingListResponse> {
  const params = new URLSearchParams()
  if (filter?.date) {
    params.set('date', filter.date)
  }
  if (filter?.status) {
    params.set('status', filter.status)
  }
  const query = params.toString() ? `?${params.toString()}` : ''

  return request(
    `/staff/bookings${query}`,
    staffBookingListResponseSchema,
    { signal },
  )
}

export function checkInStaffBooking(bookingId: string): Promise<StaffBooking> {
  return request(
    `/staff/bookings/${encodeURIComponent(bookingId)}/check-in`,
    staffBookingSchema,
    { method: 'POST' },
  )
}

export function startStaffBookingSession(
  bookingId: string,
): Promise<StaffBooking> {
  return request(
    `/staff/bookings/${encodeURIComponent(bookingId)}/start`,
    staffBookingSchema,
    { method: 'POST' },
  )
}

export function completeStaffBookingSession(
  bookingId: string,
): Promise<StaffBooking> {
  return request(
    `/staff/bookings/${encodeURIComponent(bookingId)}/complete`,
    staffBookingSchema,
    { method: 'POST' },
  )
}

export function cancelStaffBooking(
  bookingId: string,
  reason?: string,
): Promise<StaffBooking> {
  return request(
    `/staff/bookings/${encodeURIComponent(bookingId)}/cancel`,
    staffBookingSchema,
    {
      method: 'POST',
      body: reason ? { reason } : undefined,
    },
  )
}

export function markStaffBookingNoShow(
  bookingId: string,
): Promise<StaffBooking> {
  return request(
    `/staff/bookings/${encodeURIComponent(bookingId)}/no-show`,
    staffBookingSchema,
    { method: 'POST' },
  )
}

export function issueStaffBookingShoes(
  bookingId: string,
): Promise<StaffBooking> {
  return request(
    `/staff/bookings/${encodeURIComponent(bookingId)}/shoes/issue`,
    staffBookingSchema,
    { method: 'POST' },
  )
}

export function returnStaffBookingShoes(
  bookingId: string,
): Promise<StaffBooking> {
  return request(
    `/staff/bookings/${encodeURIComponent(bookingId)}/shoes/return`,
    staffBookingSchema,
    { method: 'POST' },
  )
}

export function fetchStaffDashboardOverview(
  signal?: AbortSignal,
): Promise<StaffDashboardOverview> {
  return request('/staff/dashboard', staffDashboardOverviewSchema, { signal })
}

export function fetchStaffReports(
  query: ReportsQuery,
  signal?: AbortSignal,
): Promise<StaffReportsResponse> {
  const params = new URLSearchParams({
    startDate: query.startDate,
    endDate: query.endDate,
  })
  return request(
    `/staff/reports?${params.toString()}`,
    staffReportsResponseSchema,
    { signal },
  )
}

export function fetchStaffAuditEvents(
  query?: Partial<AuditEventQuery>,
  signal?: AbortSignal,
): Promise<AuditEventListResponse> {
  const params = new URLSearchParams()
  if (query?.page) {
    params.set('page', String(query.page))
  }
  if (query?.limit) {
    params.set('limit', String(query.limit))
  }
  if (query?.startDate) {
    params.set('startDate', query.startDate)
  }
  if (query?.endDate) {
    params.set('endDate', query.endDate)
  }
  if (query?.action) {
    params.set('action', query.action)
  }
  if (query?.entityType) {
    params.set('entityType', query.entityType)
  }
  if (query?.actorStaffId) {
    params.set('actorStaffId', query.actorStaffId)
  }
  const queryString = params.toString() ? `?${params.toString()}` : ''
  return request(
    `/staff/audit${queryString}`,
    auditEventListResponseSchema,
    { signal },
  )
}
