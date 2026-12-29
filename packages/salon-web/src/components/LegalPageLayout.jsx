import React from 'react'
import { Link, useLocation } from 'react-router-dom'

const SETTINGS_PATH = '/dashboard?tab=settings'

/** Readable body styles for HTML legal content on a light background.
 *  ! overrides inline light colors often stored in salon HTML (dark-theme copy).
 *  Links stay blue + underlined so they read as clickable. */
export const LEGAL_HTML_PROSE_CLASS = [
  'prose max-w-none text-gray-800',
  'prose-headings:text-gray-900 prose-p:text-gray-800 prose-li:text-gray-800',
  'prose-strong:text-gray-900',
  '[&_p]:!text-gray-800 [&_li]:!text-gray-800 [&_span]:!text-gray-800',
  '[&_div]:!text-gray-800 [&_td]:!text-gray-800 [&_th]:!text-gray-900',
  '[&_h1]:!text-gray-900 [&_h2]:!text-gray-900 [&_h3]:!text-gray-900 [&_h4]:!text-gray-900',
  // Explicit blue links (beat gray overrides + inline salon styles)
  '[&_a]:!text-blue-600 [&_a]:underline [&_a]:underline-offset-2',
  'hover:[&_a]:!text-blue-800',
  '[&_a_*]:!text-blue-600',
].join(' ')

const LegalPageLayout = ({ title, lastUpdated, children }) => {
  const location = useLocation()
  const from =
    location.state?.from ||
    new URLSearchParams(location.search).get('from') ||
    ''
  const fromSettings =
    from === 'settings' ||
    String(from).includes('settings') ||
    String(from).includes('dashboard')

  const backTo = fromSettings ? SETTINGS_PATH : '/'
  const backLabel = fromSettings ? 'Back to Settings' : 'Back to Home'

  return (
    <div className="min-h-screen bg-gray-50 pt-20 pb-12">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-lg shadow-md p-6 sm:p-8 md:p-10">
          <div className="mb-6">
            <Link
              to={backTo}
              className="inline-flex items-center brand-link text-primary hover:text-purple-700 transition mb-4"
            >
              <i className="fas fa-arrow-left mr-2"></i>
              {backLabel}
            </Link>
            <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-2">{title}</h1>
            {lastUpdated && <p className="text-gray-600">Last updated: {lastUpdated}</p>}
          </div>
          <div className="space-y-6 text-gray-800">{children}</div>
        </div>
      </div>
    </div>
  )
}

export const LegalSection = ({ title, children }) => (
  <div>
    <h2 className="text-xl font-bold text-gray-900 mb-3">{title}</h2>
    <div className="leading-relaxed space-y-3 text-gray-800">{children}</div>
  </div>
)

export default LegalPageLayout
