import { guestCustomerSchema } from '@bowlbox/shared'

import type {
  BookingDetailsValues,
  BookingFormErrors,
  CustomerField,
} from './types.ts'

const customerMessages: Record<CustomerField, string> = {
  firstName: 'Enter your first name.',
  lastName: 'Enter your last name.',
  email: 'Enter a valid email address.',
  phone: 'Enter a valid phone number.',
}

export function validateBookingDetails(
  values: BookingDetailsValues,
): BookingFormErrors {
  const errors: BookingFormErrors = { shoeSizes: {} }
  const customerResult = guestCustomerSchema.safeParse({
    firstName: values.customer.firstName.trim(),
    lastName: values.customer.lastName.trim(),
    email: values.customer.email.trim(),
    phone: values.customer.phone.trim(),
  })

  if (!customerResult.success) {
    for (const issue of customerResult.error.issues) {
      const field = issue.path[0]

      if (typeof field !== 'string' || !(field in customerMessages)) {
        continue
      }

      const customerField = field as CustomerField

      if (!errors[customerField]) {
        errors[customerField] = customerMessages[customerField]
      }
    }
  }

  if (values.shoeRental) {
    for (let index = 0; index < values.partySize; index += 1) {
      if (!values.shoeSizes[index]) {
        errors.shoeSizes[index] = 'Choose a shoe size.'
      }
    }
  }

  return errors
}

export function hasBookingFormErrors(errors: BookingFormErrors): boolean {
  return Boolean(
    errors.firstName ||
      errors.lastName ||
      errors.email ||
      errors.phone ||
      errors.time ||
      errors.lane ||
      errors.form ||
      Object.keys(errors.shoeSizes).length > 0,
  )
}
