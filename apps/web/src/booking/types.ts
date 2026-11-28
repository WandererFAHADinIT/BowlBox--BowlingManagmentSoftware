export interface CustomerFormValues {
  firstName: string
  lastName: string
  email: string
  phone: string
}

export type CustomerField = keyof CustomerFormValues

export interface BookingDetailsValues {
  partySize: number
  customer: CustomerFormValues
  shoeRental: boolean
  shoeSizes: string[]
}

export interface BookingFormErrors {
  firstName?: string
  lastName?: string
  email?: string
  phone?: string
  time?: string
  lane?: string
  shoeSizes: Record<number, string>
  form?: string
}

export interface BookingPrice {
  laneMinor: number
  shoesMinor: number
  totalMinor: number
}
