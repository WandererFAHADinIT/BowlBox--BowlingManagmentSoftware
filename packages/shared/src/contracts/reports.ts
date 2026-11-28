import { z } from 'zod'

import { calendarDateSchema } from './common.ts'

export const reportsQuerySchema = z.object({
  startDate: calendarDateSchema,
  endDate: calendarDateSchema,
})

export type ReportsQuery = z.infer<typeof reportsQuerySchema>

export const dailyBookingMetricSchema = z.object({
  date: calendarDateSchema,
  total: z.number().int().nonnegative(),
  online: z.number().int().nonnegative(),
  walkIn: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  cancelled: z.number().int().nonnegative(),
  noShow: z.number().int().nonnegative(),
})

export type DailyBookingMetric = z.infer<typeof dailyBookingMetricSchema>

export const dailyRevenueMetricSchema = z.object({
  date: calendarDateSchema,
  cashMinor: z.number().int().nonnegative(),
  onlineMinor: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
  paymentCount: z.number().int().nonnegative(),
})

export type DailyRevenueMetric = z.infer<typeof dailyRevenueMetricSchema>

export const bookingReportSchema = z.object({
  totalBookings: z.number().int().nonnegative(),
  onlineBookings: z.number().int().nonnegative(),
  walkInBookings: z.number().int().nonnegative(),
  byStatus: z.object({
    confirmed: z.number().int().nonnegative(),
    checkedIn: z.number().int().nonnegative(),
    inProgress: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    noShow: z.number().int().nonnegative(),
  }),
  cancellationCount: z.number().int().nonnegative(),
  noShowCount: z.number().int().nonnegative(),
  dailyBreakdown: z.array(dailyBookingMetricSchema),
})

export type BookingReport = z.infer<typeof bookingReportSchema>

export const revenueReportSchema = z.object({
  currency: z.string().min(1),
  cashMinor: z.number().int().nonnegative(),
  cashCount: z.number().int().nonnegative(),
  onlineMinor: z.number().int().nonnegative(),
  onlineCount: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  dailyBreakdown: z.array(dailyRevenueMetricSchema),
})

export type RevenueReport = z.infer<typeof revenueReportSchema>

export const laneUtilizationSchema = z.object({
  totalOperatingHours: z.number().nonnegative(),
  totalLaneCapacityMinutes: z.number().int().nonnegative(),
  utilizedMinutes: z.number().int().nonnegative(),
  utilizationRatePercent: z.number().nonnegative(),
  formulaDescription: z.string().min(1),
})

export type LaneUtilization = z.infer<typeof laneUtilizationSchema>

export const operationalReportSchema = z.object({
  completedSessions: z.number().int().nonnegative(),
  cancelledSessions: z.number().int().nonnegative(),
  noShowSessions: z.number().int().nonnegative(),
  walkInVsScheduled: z.object({
    scheduledOnline: z.number().int().nonnegative(),
    scheduledWalkIn: z.number().int().nonnegative(),
    immediateWalkIn: z.number().int().nonnegative(),
  }),
  laneUtilization: laneUtilizationSchema,
  bowlersServed: z.number().int().nonnegative(),
  shoesRented: z.number().int().nonnegative(),
})

export type OperationalReport = z.infer<typeof operationalReportSchema>

export const staffReportsResponseSchema = z.object({
  venueId: z.string().min(1),
  venueName: z.string().min(1),
  currency: z.string().min(1),
  timezone: z.string().min(1),
  dateRange: z.object({
    startDate: calendarDateSchema,
    endDate: calendarDateSchema,
    daysCount: z.number().int().positive(),
  }),
  bookingReport: bookingReportSchema,
  revenueReport: revenueReportSchema,
  operationalReport: operationalReportSchema,
})

export type StaffReportsResponse = z.infer<typeof staffReportsResponseSchema>
