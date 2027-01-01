import React from 'react'
import LegalPageLayout, { LegalSection, LEGAL_HTML_PROSE_CLASS } from './LegalPageLayout'
import { useSalon } from '../contexts/SalonContext'

const TermsOfUse = () => {
  const { selectedSalon: salon } = useSalon()

  if (salon?.terms_of_use) {
    return (
      <LegalPageLayout title="Terms of Use" lastUpdated="Updated Recently">
        <div
          className={LEGAL_HTML_PROSE_CLASS}
          dangerouslySetInnerHTML={{ __html: salon.terms_of_use }}
        />
      </LegalPageLayout>
    )
  }

  return (
    <LegalPageLayout title="Terms of Use" lastUpdated="Updated Recently">
      <LegalSection title="Terms of Use Not Available">
        <p>This branch has not provided custom Terms of Use yet. Please check back later.</p>
      </LegalSection>
    </LegalPageLayout>
  )
}

export default TermsOfUse
