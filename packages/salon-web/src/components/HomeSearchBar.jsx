import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getAllServices } from './Dashboard/dashboardUtils'

const MAX_RESULTS = 6

/**
 * Home-level search (services + professionals) — mirrors mobile HomeSearchSection.
 * Sits under the fixed nav, above the hero.
 */
const HomeSearchBar = ({ categories = [], specialists = [] }) => {
  const navigate = useNavigate()
  const rootRef = useRef(null)
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)

  const services = useMemo(() => getAllServices(categories), [categories])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return { services: [], professionals: [] }

    const matchedServices = (services || [])
      .filter((s) => {
        const name = String(s.name || '').toLowerCase()
        const group = String(s.group || s.category_name || '').toLowerCase()
        return name.includes(q) || group.includes(q)
      })
      .slice(0, MAX_RESULTS)

    const matchedPros = (specialists || [])
      .filter((m) => {
        const name = String(m.name || '').toLowerCase()
        const role = String(m.role || m.specialty || m.title || '').toLowerCase()
        return name.includes(q) || role.includes(q)
      })
      .slice(0, MAX_RESULTS)

    return { services: matchedServices, professionals: matchedPros }
  }, [query, services, specialists])

  const showDropdown = focused && query.trim().length > 0
  const hasResults = results.services.length > 0 || results.professionals.length > 0

  useEffect(() => {
    if (!showDropdown) return undefined
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setFocused(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [showDropdown])

  const clearAndBlur = () => {
    setQuery('')
    setFocused(false)
  }

  const openServicesSearch = (q) => {
    const trimmed = String(q || '').trim()
    clearAndBlur()
    if (trimmed) {
      navigate(`/services?q=${encodeURIComponent(trimmed)}`)
    } else {
      navigate('/services')
    }
  }

  const openService = (service) => {
    clearAndBlur()
    const name = String(service?.name || '').trim()
    navigate(`/services?q=${encodeURIComponent(name)}`, {
      state: { bookService: service },
    })
  }

  const openProfessional = (member) => {
    clearAndBlur()
    const name = String(member?.name || '').trim()
    navigate(`/professionals${name ? `?q=${encodeURIComponent(name)}` : ''}`, {
      state: { focusProfessionalId: member?.id },
    })
  }

  return (
    <div
      ref={rootRef}
      className="pt-16 sm:pt-20 bg-white border-b border-slate-100/90 relative z-30"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-3.5">
        <div className="relative max-w-2xl mx-auto">
          <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                openServicesSearch(query)
              }
              if (e.key === 'Escape') {
                clearAndBlur()
                e.currentTarget.blur()
              }
            }}
            placeholder="Search services, professionals"
            className="w-full pl-11 pr-10 py-3 rounded-full border border-slate-200/80 bg-slate-50/80 text-sm text-slate-800 shadow-sm placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-primary/30 focus:border-primary/40"
            aria-label="Search services and professionals"
            autoComplete="off"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
              aria-label="Clear search"
            >
              <i className="fas fa-times-circle text-sm" />
            </button>
          ) : null}

          {showDropdown ? (
            <div className="absolute left-0 right-0 top-[calc(100%+0.5rem)] rounded-2xl border border-slate-100 bg-white shadow-xl overflow-hidden max-h-[min(24rem,70vh)] overflow-y-auto">
              {!hasResults ? (
                <p className="px-4 py-6 text-sm text-slate-500 text-center">No matches found</p>
              ) : (
                <>
                  {results.services.length > 0 ? (
                    <div className="py-2">
                      <p className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Services
                      </p>
                      {results.services.map((service) => (
                        <button
                          key={service.id}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => openService(service)}
                          className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-800 hover:bg-slate-50 transition"
                        >
                          <i className="fas fa-cut text-primary/80 w-4 text-center shrink-0" />
                          <span className="truncate min-w-0 flex-1">{service.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {results.professionals.length > 0 ? (
                    <div className="py-2 border-t border-slate-100">
                      <p className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        Professionals
                      </p>
                      {results.professionals.map((member) => (
                        <button
                          key={member.id}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => openProfessional(member)}
                          className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm text-slate-800 hover:bg-slate-50 transition"
                        >
                          <i className="fas fa-user text-primary/80 w-4 text-center shrink-0" />
                          <span className="truncate min-w-0 flex-1">{member.name}</span>
                          {member.role || member.specialty ? (
                            <span className="truncate text-xs text-slate-400 max-w-[40%]">
                              {member.role || member.specialty}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export default HomeSearchBar
