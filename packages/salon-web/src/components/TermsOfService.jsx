import React from 'react'
import LegalPageLayout, { LegalSection, LEGAL_HTML_PROSE_CLASS } from './LegalPageLayout'
import { useSalon } from '../contexts/SalonContext'

const TermsOfService = () => {
  const { selectedSalon: salon } = useSalon()

  if (salon?.terms_of_service) {
    return (
      <LegalPageLayout title="Terms of Service" lastUpdated="Updated Recently">
        <div
          className={LEGAL_HTML_PROSE_CLASS}
          dangerouslySetInnerHTML={{ __html: salon.terms_of_service }}
        />
      </LegalPageLayout>
    )
  }

  return (
    <LegalPageLayout title="Terms of Service" lastUpdated="Updated Recently">
      <LegalSection title="Terms of Service Not Available">
        <p>This branch has not provided custom Terms of Service yet. Please check back later.</p>
      </LegalSection>
    </LegalPageLayout>
  )
}

export default TermsOfService
