import React from 'react'
import { Link } from 'react-router-dom'
import { LEGAL_ROUTES } from '../constants/legal'

const SOCIAL_ICONS = {
  facebook: 'fab fa-facebook',
  instagram: 'fab fa-instagram',
  twitter: 'fab fa-twitter',
  x: 'fab fa-twitter',
  youtube: 'fab fa-youtube',
  tiktok: 'fab fa-tiktok',
  linkedin: 'fab fa-linkedin',
  whatsapp: 'fab fa-whatsapp',
  pinterest: 'fab fa-pinterest',
}

function readSocialLinks(salon) {
  const raw = salon?.social_links || salon?.socialLinks || []
  let list = raw
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw)
    } catch {
      list = []
    }
  }
  if (!Array.isArray(list)) return []
  return list
    .map((item) => {
      const label = String(item?.label || item?.platform || '').trim()
      const platform = String(item?.platform || label).trim().toLowerCase()
      const url = String(item?.url || '').trim()
      if (!label || !url) return null
      try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
      } catch {
        return null
      }
      return { label, platform, url }
    })
    .filter(Boolean)
}

const Footer = ({ salon }) => {
  // Contact / brand copy from salon (admin DB) only — no invented marketing defaults
  const salonName = salon?.name || ''
  const rawFooter = salon?.footer_description || salon?.footerDescription || ''
  const trimmedFooter = typeof rawFooter === 'string' ? rawFooter.trim() : ''
  const rawDesc = typeof salon?.description === 'string' ? salon.description.trim() : ''
  const salonDescription = (trimmedFooter ? trimmedFooter.slice(0, 200) : rawDesc.slice(0, 200)) || ''
  const location = salon?.location || ''
  const email = salon?.email || ''
  const phone = salon?.phone || ''
  const countryCode = salon?.countryCode || ''
  
  // Format phone number for display
  // Phone from database should already include country code (e.g., +923410178965)
  const formatPhone = () => {
    if (!phone) return ''
    
    // If phone already starts with +, format it nicely for display
    if (phone.startsWith('+')) {
      const cleaned = phone.replace(/\s/g, '')
      // Format: +92 341 0178965 (add spaces for readability)
      if (cleaned.length >= 10) {
        // For Pakistan: +92 XXX XXXXXXX
        if (cleaned.startsWith('+92') && cleaned.length === 13) {
          return `${cleaned.substring(0, 3)} ${cleaned.substring(3, 6)} ${cleaned.substring(6)}`
        }
        // For other countries, add space after country code (first 3-4 digits)
        const match = cleaned.match(/^(\+\d{1,3})(\d+)$/)
        if (match) {
          return `${match[1]} ${match[2]}`
        }
      }
      return cleaned
    }
    
    // If phone doesn't start with +, return as is
    return phone
  }
  
  const formattedPhone = formatPhone()
  const socialLinks = readSocialLinks(salon)
  
  return (
    <footer className="bg-gray-900 text-white py-8 sm:py-12 px-3 sm:px-4 md:px-6 lg:px-8 w-full max-w-full overflow-x-hidden">
      <div className="max-w-7xl mx-auto w-full">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 sm:gap-10 lg:gap-12 mb-6 sm:mb-8">
          <div className="min-w-0">
            <h3 className="text-lg sm:text-xl font-bold mb-3 sm:mb-4">{salonName}</h3>
            <p className="text-sm sm:text-base text-gray-400 text-justify mb-3">
              {salonDescription}
            </p>
          </div>
          <div>
            <h4 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Quick Links</h4>
            <ul className="space-y-2 text-sm sm:text-base">
              <li><Link to="/" className="footer-link">Home</Link></li>
              <li><Link to="/services" className="footer-link">Services</Link></li>
              <li><Link to="/professionals" className="footer-link">Professionals</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Contact</h4>
            <ul className="space-y-2 text-sm sm:text-base text-gray-400 break-words">
              {formattedPhone && (
                <li className="flex items-start gap-2 min-w-0">
                  <i className="fas fa-phone mt-0.5 shrink-0"></i>
                  <a href={`tel:${formattedPhone.replace(/\s/g, '')}`} className="footer-link min-w-0">
                    {formattedPhone}
                  </a>
                </li>
              )}
              {email && (
                <li className="flex items-start gap-2 min-w-0">
                  <i className="fas fa-envelope mt-0.5 shrink-0"></i>
                  <a href={`mailto:${email}`} className="footer-link min-w-0 break-all">
                    {email}
                  </a>
                </li>
              )}
              {location && (
                <li className="flex items-start gap-2 min-w-0">
                  <i className="fas fa-map-marker-alt mt-0.5 shrink-0"></i>
                  <span className="min-w-0">{location}</span>
                </li>
              )}
              {!formattedPhone && !email && !location && (
                <li className="text-gray-500">Contact information not available</li>
              )}
            </ul>
          </div>
          {socialLinks.length > 0 && (
            <div>
              <h4 className="text-base sm:text-lg font-semibold mb-3 sm:mb-4">Follow Us</h4>
              <div className="flex flex-wrap gap-4">
                {socialLinks.map((link) => (
                  <a
                    key={`${link.platform}-${link.url}`}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="footer-social text-gray-400 transition text-xl sm:text-2xl"
                    aria-label={`Follow us on ${link.label}`}
                  >
                    <i className={SOCIAL_ICONS[link.platform] || 'fas fa-link'}></i>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="border-t border-gray-800 pt-6 sm:pt-8">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4 text-sm sm:text-base text-gray-400">
          <p>&copy; {new Date().getFullYear()} {salonName}. All rights reserved.</p>
            <div className="flex flex-wrap justify-center gap-4 sm:gap-6">
              <Link to={LEGAL_ROUTES.contact} className="footer-link">
                Contact
              </Link>
              <Link to={LEGAL_ROUTES.privacy} className="footer-link">
                Privacy Policy
              </Link>
              <Link to={LEGAL_ROUTES.termsOfService} className="footer-link">
                Terms of Service
              </Link>
              <Link to={LEGAL_ROUTES.termsOfUse} className="footer-link">
                Terms of Use
              </Link>
            </div>
          </div>
        </div>
      </div>
    </footer>
  )
}

export default Footer

