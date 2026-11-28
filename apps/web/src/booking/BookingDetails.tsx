import { useId } from 'react'

import type { VenueSettings } from '@bowlbox/shared'

import { formatCurrency } from './format.ts'
import { SectionHeading } from './SectionHeading.tsx'
import type {
  BookingDetailsValues,
  BookingFormErrors,
  CustomerField,
} from './types.ts'

interface BookingDetailsProps {
  venue: VenueSettings
  values: BookingDetailsValues
  errors: BookingFormErrors
  onChange: (next: BookingDetailsValues) => void
}

export function BookingDetails({
  venue,
  values,
  errors,
  onChange,
}: BookingDetailsProps) {
  const formId = useId()
  const firstNameId = `${formId}-first-name`
  const lastNameId = `${formId}-last-name`
  const emailId = `${formId}-email`
  const phoneId = `${formId}-phone`
  const shoeToggleId = `${formId}-shoe-rental`
  const partySizeLabelId = `${formId}-party-size-label`
  const bowlerCounts = Array.from(
    { length: venue.maxBowlersPerLane },
    (_, index) => index + 1,
  )

  function updateCustomer(field: CustomerField, value: string) {
    onChange({
      ...values,
      customer: {
        ...values.customer,
        [field]: value,
      },
    })
  }

  function updatePartySize(partySize: number) {
    onChange({
      ...values,
      partySize,
      shoeSizes: Array.from(
        { length: partySize },
        (_, index) => values.shoeSizes[index] ?? '',
      ),
    })
  }

  function updateShoeSize(index: number, size: string) {
    const shoeSizes = [...values.shoeSizes]
    shoeSizes[index] = size

    onChange({ ...values, shoeSizes })
  }

  return (
    <section className="booking-card" aria-labelledby="details-heading">
      <SectionHeading
        step="4"
        id="details-heading"
        title="Booking details"
        description="Tell us who the session is for. All fields are required."
      />

      <div className="field bowler-field">
        <span className="field-label" id={partySizeLabelId}>
          Number of bowlers
        </span>
        <div className="bowler-options" role="group" aria-labelledby={partySizeLabelId}>
          {bowlerCounts.map((count) => (
            <button
              key={count}
              type="button"
              className={`bowler-option${values.partySize === count ? ' is-selected' : ''}`}
              aria-pressed={values.partySize === count}
              aria-label={`${count} bowler${count > 1 ? 's' : ''}`}
              onClick={() => updatePartySize(count)}
            >
              {count}
            </button>
          ))}
        </div>
        <p className="field-hint">
          Up to {venue.maxBowlersPerLane} bowlers per lane.
        </p>
      </div>

      <div className="field-grid">
        <div className="field">
          <label htmlFor={firstNameId}>First name</label>
          <input
            id={firstNameId}
            type="text"
            autoComplete="given-name"
            value={values.customer.firstName}
            aria-required="true"
            aria-invalid={Boolean(errors.firstName)}
            aria-describedby={errors.firstName ? `${firstNameId}-error` : undefined}
            onChange={(event) => updateCustomer('firstName', event.target.value)}
          />
          {errors.firstName ? (
            <p className="field-error" id={`${firstNameId}-error`} role="alert">
              {errors.firstName}
            </p>
          ) : null}
        </div>

        <div className="field">
          <label htmlFor={lastNameId}>Last name</label>
          <input
            id={lastNameId}
            type="text"
            autoComplete="family-name"
            value={values.customer.lastName}
            aria-required="true"
            aria-invalid={Boolean(errors.lastName)}
            aria-describedby={errors.lastName ? `${lastNameId}-error` : undefined}
            onChange={(event) => updateCustomer('lastName', event.target.value)}
          />
          {errors.lastName ? (
            <p className="field-error" id={`${lastNameId}-error`} role="alert">
              {errors.lastName}
            </p>
          ) : null}
        </div>

        <div className="field field--full">
          <label htmlFor={emailId}>Email address</label>
          <input
            id={emailId}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={values.customer.email}
            aria-required="true"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? `${emailId}-error` : undefined}
            onChange={(event) => updateCustomer('email', event.target.value)}
          />
          {errors.email ? (
            <p className="field-error" id={`${emailId}-error`} role="alert">
              {errors.email}
            </p>
          ) : null}
        </div>

        <div className="field field--full">
          <label htmlFor={phoneId}>Phone number</label>
          <input
            id={phoneId}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={values.customer.phone}
            aria-required="true"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? `${phoneId}-error` : undefined}
            onChange={(event) => updateCustomer('phone', event.target.value)}
          />
          {errors.phone ? (
            <p className="field-error" id={`${phoneId}-error`} role="alert">
              {errors.phone}
            </p>
          ) : null}
        </div>
      </div>

      <label className="shoe-toggle" htmlFor={shoeToggleId}>
        <input
          id={shoeToggleId}
          className="shoe-toggle__input"
          type="checkbox"
          checked={values.shoeRental}
          onChange={(event) =>
            onChange({ ...values, shoeRental: event.target.checked })
          }
        />
        <span className="shoe-toggle__copy">
          <strong>Rent bowling shoes</strong>
          <span>
            {formatCurrency(venue.pricing.shoeRentalPerPairMinor, venue.currency)} per
            pair · {values.partySize} pair{values.partySize > 1 ? 's' : ''} needed
          </span>
        </span>
        <span className="shoe-toggle__indicator" aria-hidden="true" />
      </label>

      {values.shoeRental ? (
        <fieldset className="shoe-sizes">
          <legend>Shoe sizes</legend>
          <div className="shoe-size-grid">
            {Array.from({ length: values.partySize }, (_, index) => {
              const selectId = `${formId}-shoe-${index}`
              const error = errors.shoeSizes[index]

              return (
                <div className="field" key={selectId}>
                  <label htmlFor={selectId}>Bowler {index + 1}</label>
                  <select
                    id={selectId}
                    value={values.shoeSizes[index] ?? ''}
                    aria-required="true"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${selectId}-error` : undefined}
                    onChange={(event) => updateShoeSize(index, event.target.value)}
                  >
                    <option value="">Select size</option>
                    {venue.shoeSizes.map((shoe) => (
                      <option
                        key={shoe.size}
                        value={shoe.size}
                        disabled={shoe.inStock === 0}
                      >
                        Size {shoe.size}
                      </option>
                    ))}
                  </select>
                  {error ? (
                    <p className="field-error" id={`${selectId}-error`} role="alert">
                      {error}
                    </p>
                  ) : null}
                </div>
              )
            })}
          </div>
        </fieldset>
      ) : null}
    </section>
  )
}
