import React from 'react'
import LegalPageLayout, { LegalSection } from './LegalPageLayout'
import { useSalon } from '../contexts/SalonContext'

const ContactPage = () => {
  const { selectedSalon: salon } = useSalon()

  if (salon?.contact_page) {
    return (
      <LegalPageLayout title="Contact Us" lastUpdated="Updated Recently">
        <div 
          className="prose prose-invert max-w-none prose-p:text-gray-300 prose-headings:text-white"
          dangerouslySetInnerHTML={{ __html: salon.contact_page }}
        />
      </LegalPageLayout>
    )
  }

  return (
    <LegalPageLayout title="Contact Us" lastUpdated="Updated Recently">
      <LegalSection title="Contact Page Not Available">
        <p>This branch has not provided custom Contact information yet. Please check back later.</p>
      </LegalSection>
    </LegalPageLayout>
  )
}

export default ContactPage
