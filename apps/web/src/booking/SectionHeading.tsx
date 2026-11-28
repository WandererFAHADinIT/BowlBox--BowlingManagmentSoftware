interface SectionHeadingProps {
  step: string
  id: string
  title: string
  description?: string
}

export function SectionHeading({
  step,
  id,
  title,
  description,
}: SectionHeadingProps) {
  return (
    <div className="section-heading">
      <span className="step-number" aria-hidden="true">
        {step.padStart(2, '0')}
      </span>
      <div className="section-heading__content">
        <h2 id={id} className="section-heading__title">
          {title}
        </h2>
        {description ? (
          <p className="section-heading__description">{description}</p>
        ) : null}
      </div>
    </div>
  )
}
