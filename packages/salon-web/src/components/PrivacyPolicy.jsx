import React from 'react'
import LegalPageLayout, { LegalSection, LEGAL_HTML_PROSE_CLASS } from './LegalPageLayout'
import { useSalon } from '../contexts/SalonContext'

const PrivacyPolicy = () => {
  const { selectedSalon: salon } = useSalon()

  if (salon?.privacy_policy) {
    return (
      <LegalPageLayout title="Privacy Policy" lastUpdated="Updated Recently">
        <div
          className={LEGAL_HTML_PROSE_CLASS}
          dangerouslySetInnerHTML={{ __html: salon.privacy_policy }}
        />
      </LegalPageLayout>
    )
  }

  return (
    <LegalPageLayout title="Privacy Policy" lastUpdated="Updated Recently">
      <LegalSection title="Privacy Policy Not Available">
        <p>This branch has not provided a custom Privacy Policy yet. Please check back later.</p>
      </LegalSection>
    </LegalPageLayout>
  )
}

export default PrivacyPolicy
