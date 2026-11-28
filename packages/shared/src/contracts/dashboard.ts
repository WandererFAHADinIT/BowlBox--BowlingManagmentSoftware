import { z } from 'zod'

import { calendarDateSchema } from './common.ts'
import { staffLaneSchema } from './lanes.ts'

export const staffDashboardBookingsSchema = z.object({
  total: z.number().int().nonnegative(),
  online: z.number().int().nonnegative(),
  walkIn: z.number().int().nonnegative(),
  confirmed: z.number().int().nonnegative(),
  checkedIn: z.number().int().nonnegative(),
  inProgress: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  cancelled: z.number().int().nonnegative(),
  noShow: z.number().int().nonnegative(),
})

export type StaffDashboardBookings = z.infer<
  typeof staffDashboardBookingsSchema
>

export const staffDashboardRevenueSchema = z.object({
  currency: z.string().min(1),
  cashMinor: z.number().int().nonnegative(),
  cashCount: z.number().int().nonnegative(),
  onlineMinor: z.number().int().nonnegative(),
  onlineCount: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
})

export type StaffDashboardRevenue = z.infer<
  typeof staffDashboardRevenueSchema
>

export const staffDashboardOverviewSchema = z.object({
  venueId: z.string().min(1),
  venueName: z.string().min(1),
  timezone: z.string().min(1),
  date: calendarDateSchema,
  bookings: staffDashboardBookingsSchema,
  revenue: staffDashboardRevenueSchema.nullable(),
  lanes: z.array(staffLaneSchema),
})

export type StaffDashboardOverview = z.infer<
  typeof staffDashboardOverviewSchema
>
