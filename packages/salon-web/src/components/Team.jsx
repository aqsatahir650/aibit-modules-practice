import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { optimizeProfessionalImage } from '../utils/imageUtils'

const TEAM_PAGE_SIZE = 6

function buildPageItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1)
  }
  const pages = new Set([1, totalPages, currentPage, currentPage - 1, currentPage + 1])
  if (currentPage <= 3) {
    pages.add(2)
    pages.add(3)
    pages.add(4)
  }
  if (currentPage >= totalPages - 2) {
    pages.add(totalPages - 1)
    pages.add(totalPages - 2)
    pages.add(totalPages - 3)
  }
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b)
  const items = []
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) items.push('…')
    items.push(sorted[i])
  }
  return items
}

function reviewCountOf(specialist) {
  const n = Number(
    specialist.reviewCount ?? specialist.review_count ?? specialist.totalReviews ?? 0,
  )
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

const Team = ({
  specialists,
  favorites = [],
  onFavoriteClick,
  onSpecialistClick,
  onBookClick,
  /** 'section' on the homepage, 'page' on the dedicated /professionals route */
  variant = 'section',
  /** When true, skip outer max-width/padding so a parent layout can host the sticky cart */
  embedded = false,
  /** Denser 2-col cards when the sticky booking cart is open beside the grid */
  compact = false,
  /** From home search: jump to this pro's pagination page, scroll section, open modal */
  focusProfessionalId = null,
  focusNonce = null,
  onFocusProfessionalHandled,
}) => {
  const isPage = variant === 'page'
  const [currentPage, setCurrentPage] = useState(1)

  const totalPages = Math.max(1, Math.ceil((specialists?.length || 0) / TEAM_PAGE_SIZE))

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages)
  }, [currentPage, totalPages])

  useEffect(() => {
    if (focusProfessionalId == null || focusProfessionalId === '') return undefined

    const list = Array.isArray(specialists) ? specialists : []
    const index = list.findIndex((s) => String(s.id) === String(focusProfessionalId))
    if (index < 0) {
      onFocusProfessionalHandled?.()
      return undefined
    }

    const page = Math.floor(index / TEAM_PAGE_SIZE) + 1
    setCurrentPage(page)

    const member = list[index]
    let cancelled = false
    let openTimer = 0

    const scrollToTeam = () => {
      const el = document.getElementById('team')
      if (!el) return false
      const navOffset = 80
      const top = el.getBoundingClientRect().top + window.scrollY - navOffset
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
      return true
    }

    // Wait a frame so the correct page cards are painted, then scroll + open modal.
    const frame = window.requestAnimationFrame(() => {
      if (cancelled) return
      scrollToTeam()
      openTimer = window.setTimeout(() => {
        if (cancelled) return
        onSpecialistClick?.(member)
        onFocusProfessionalHandled?.()
      }, 280)
    })

    return () => {
      cancelled = true
      window.cancelAnimationFrame(frame)
      clearTimeout(openTimer)
    }
  }, [focusProfessionalId, focusNonce, specialists, onSpecialistClick, onFocusProfessionalHandled])

  const pageSpecialists = useMemo(() => {
    const start = (currentPage - 1) * TEAM_PAGE_SIZE
    return (specialists || []).slice(start, start + TEAM_PAGE_SIZE)
  }, [specialists, currentPage])

  const goToPage = (page) => {
    const next = Math.min(Math.max(1, page), totalPages)
    setCurrentPage(next)
    document.getElementById('team')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const sectionClass = embedded
    ? 'w-full max-w-full overflow-x-hidden'
    : `${isPage ? 'py-2 sm:py-4' : 'py-12 sm:py-16 lg:py-20'} bg-[var(--page-bg,#F5F8FF)] px-4 sm:px-6 lg:px-8 w-full max-w-full overflow-x-hidden`

  return (
    <section id="team" className={sectionClass}>
      <div className={embedded ? 'w-full' : 'max-w-7xl mx-auto w-full'}>
        {!isPage ? (
          <div className="text-center mb-8 sm:mb-10 lg:mb-12 px-1">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-gray-900 mb-3 sm:mb-4">
              Our Expert Team
            </h2>
            <p className="text-base sm:text-lg text-gray-600 max-w-2xl mx-auto">
              Meet our talented professionals dedicated to making you look and feel amazing
            </p>
            {specialists.length > 0 ? (
              <div className="mt-4 flex justify-center">
                <Link
                  to="/professionals"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:opacity-80 transition"
                >
                  See all professionals
                  <i className="fas fa-arrow-right text-xs" />
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        {specialists.length === 0 ? (
          <div className="text-center py-16">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-purple-100 mb-4">
              <i className="fas fa-users text-3xl text-purple-600"></i>
            </div>
            <h3 className="text-xl font-semibold text-gray-900 mb-2">No Team Members Yet</h3>
            <p className="text-gray-600 max-w-md mx-auto">
              Our team profiles will appear here once they are added through the admin panel.
            </p>
          </div>
        ) : (
          <>
            <div
              className={
                compact
                  ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4'
                  : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5 lg:gap-6'
              }
            >
              {pageSpecialists.map((specialist) => {
                const rating = Number(specialist.rating || 0)
                const reviews = reviewCountOf(specialist)
                const isFav = favorites.includes(specialist.id)
                const imageSrc = optimizeProfessionalImage(
                  specialist.image_url || specialist.image,
                  'large',
                )
                const specs = Array.isArray(specialist.specializations)
                  ? specialist.specializations.filter(Boolean).slice(0, compact ? 2 : 3)
                  : []

                return (
                  <div
                    key={specialist.id}
                    className={`group bg-white rounded-2xl border border-slate-100/90 shadow-[0_8px_24px_rgba(15,23,42,0.05)] hover:shadow-[0_12px_28px_rgba(15,23,42,0.09)] hover:border-slate-200 transition-all duration-200 flex flex-col h-full min-w-0 ${
                      compact ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5'
                    }`}
                  >
                    <div className={`flex items-start ${compact ? 'gap-3' : 'gap-3.5'}`}>
                      <button
                        type="button"
                        onClick={() => onSpecialistClick(specialist)}
                        className={`shrink-0 rounded-xl overflow-hidden bg-slate-100 ring-1 ring-slate-100 focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                          compact
                            ? 'w-14 h-14 sm:w-16 sm:h-16'
                            : 'w-16 h-16 sm:w-[72px] sm:h-[72px]'
                        }`}
                        aria-label={`View ${specialist.name}`}
                      >
                        <img
                          src={imageSrc}
                          alt={specialist.name}
                          className="w-full h-full object-cover"
                          loading="lazy"
                          width="80"
                          height="80"
                        />
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => onSpecialistClick(specialist)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <h3
                              className={`font-bold text-gray-900 leading-snug truncate ${
                                compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
                              }`}
                              title={specialist.name}
                            >
                              {specialist.name}
                            </h3>
                            <p
                              className={`text-primary mt-0.5 leading-snug line-clamp-2 ${
                                compact ? 'text-xs sm:text-sm' : 'text-sm'
                              }`}
                              title={specialist.role || ''}
                            >
                              {specialist.role}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onFavoriteClick(specialist.id)
                            }}
                            className="shrink-0 w-8 h-8 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center hover:bg-white hover:scale-105 transition"
                            aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
                          >
                            <i
                              className={
                                isFav
                                  ? 'fas fa-heart text-red-500 text-sm'
                                  : 'far fa-heart text-gray-500 text-sm'
                              }
                            />
                          </button>
                        </div>

                        <div className="mt-2 flex items-center gap-1.5 min-w-0">
                          <div className="flex text-yellow-400 text-[11px] sm:text-xs gap-0.5 shrink-0">
                            {[...Array(5)].map((_, i) => {
                              const starIndex = i + 1
                              const isFilled = rating >= starIndex
                              const isHalfFilled = rating >= starIndex - 0.5 && rating < starIndex
                              return (
                                <i
                                  key={i}
                                  className={
                                    isFilled
                                      ? 'fas fa-star'
                                      : isHalfFilled
                                        ? 'fas fa-star-half-alt'
                                        : 'far fa-star'
                                  }
                                />
                              )
                            })}
                          </div>
                          <span className="text-[11px] sm:text-xs text-gray-500 truncate">
                            {rating.toFixed(1)}
                            {reviews > 0 ? ` (${reviews})` : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    {specs.length > 0 && (
                      <div className={compact ? 'mt-3' : 'mt-3.5'}>
                        <p className="text-[11px] text-gray-400 mb-1.5">Specializes in</p>
                        <div className="flex flex-wrap gap-1.5">
                          {specs.map((spec, idx) => (
                            <span
                              key={idx}
                              title={spec}
                              className="inline-block max-w-full truncate text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 leading-relaxed"
                            >
                              {spec}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className={`mt-auto ${compact ? 'pt-3.5' : 'pt-4'}`}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onBookClick(specialist)
                        }}
                        className={`brand-btn w-full bg-primary text-white rounded-xl hover:opacity-90 transition font-semibold ${
                          compact ? 'py-2.5 text-sm' : 'py-3 text-sm sm:text-base'
                        }`}
                      >
                        Book Appointment
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>

            {specialists.length > TEAM_PAGE_SIZE && (
              <div className="mt-10 sm:mt-12 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <p className="text-xs sm:text-sm text-gray-500 text-center sm:text-left">
                  Showing{' '}
                  <span className="font-medium text-gray-700">
                    {(currentPage - 1) * TEAM_PAGE_SIZE + 1}
                    –
                    {Math.min(currentPage * TEAM_PAGE_SIZE, specialists.length)}
                  </span>{' '}
                  of{' '}
                  <span className="font-medium text-gray-700">{specialists.length}</span>
                </p>
                <nav
                  className="flex items-center justify-center gap-1.5"
                  aria-label="Professionals pagination"
                >
                  <button
                    type="button"
                    onClick={() => goToPage(currentPage - 1)}
                    disabled={currentPage <= 1}
                    className="px-3 py-2 rounded-lg text-xs sm:text-sm font-medium border border-gray-200 bg-white text-gray-700 hover:border-primary hover:text-primary disabled:opacity-40 disabled:pointer-events-none transition"
                    aria-label="Previous page"
                  >
                    <i className="fas fa-chevron-left text-[10px] mr-1" />
                    Prev
                  </button>
                  {buildPageItems(currentPage, totalPages).map((item, idx) =>
                    item === '…' ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="px-1.5 text-gray-400 text-sm select-none"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => goToPage(item)}
                        aria-current={item === currentPage ? 'page' : undefined}
                        className={`min-w-[2.25rem] h-9 px-2 rounded-lg text-xs sm:text-sm font-semibold border transition ${
                          item === currentPage
                            ? 'bg-secondary text-white border-secondary shadow-sm'
                            : 'bg-white text-gray-700 border-gray-200 hover:border-primary hover:text-primary'
                        }`}
                      >
                        {item}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    onClick={() => goToPage(currentPage + 1)}
                    disabled={currentPage >= totalPages}
                    className="px-3 py-2 rounded-lg text-xs sm:text-sm font-medium border border-gray-200 bg-white text-gray-700 hover:border-primary hover:text-primary disabled:opacity-40 disabled:pointer-events-none transition"
                    aria-label="Next page"
                  >
                    Next
                    <i className="fas fa-chevron-right text-[10px] ml-1" />
                  </button>
                </nav>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}

export default Team
