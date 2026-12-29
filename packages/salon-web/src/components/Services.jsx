import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatPrice as formatPriceUtil } from '../utils/currencyUtils'
import { useCurrency } from '../contexts/CurrencyContext'
import { optimizeProfessionalImage } from '../utils/imageUtils'
import { isServiceExcludedForProfessional, filterProfessionalsForService, withAnyProfessionalOption } from '../services/professionalService'
import {
  mergeCartItems,
  removeCartService,
  hydrateBookingCart,
  liveProfessionalForCart,
  cartProfessionalName,
  clearStickyBookingCart,
} from '../utils/bookingCartUtils'
import defaultPfp from '../assets/default_pfp.png'
import ServicesStickyCart from './services/ServicesStickyCart'

function descriptionLines(description) {
  if (!description || typeof description !== 'string') return []
  return description
    .split(/[\n•·|;]+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 3)
}

const ALL_CATEGORY = { id: '__all__', name: 'All', services: null }
const SERVICES_PAGE_SIZE = 10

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

function resolvePageCategory(categories, categoryId) {
  if (categoryId == null || categoryId === '' || String(categoryId) === String(ALL_CATEGORY.id)) {
    return ALL_CATEGORY
  }
  const match = (categories || []).find((c) => String(c.id) === String(categoryId))
  if (match) return match
  // Categories not loaded yet — placeholder so we never flash "All" then jump.
  if (!(categories || []).length) {
    return {
      id: String(categoryId),
      name: '',
      services: [],
      _pendingRestore: true,
    }
  }
  return ALL_CATEGORY
}

const Services = ({
  categories,
  onCategoryClick,
  specialists = [],
  onConfirmBooking,
  salon,
  preSelectedService = null,
  favoriteServices = [],
  onFavoriteService = null,
  variant = 'section', // 'section' (homepage preview) | 'page' (full /services page)
  initialQuery = '',
  initialCategoryId = null,
}) => {
  const { currency } = useCurrency()
  const navigate = useNavigate()
  const isPage = variant === 'page'
  const [activeCategory, setActiveCategory] = useState(() =>
    isPage ? resolvePageCategory(categories, initialCategoryId) : null
  )
  const [searchQuery, setSearchQuery] = useState(initialQuery || '')
  const categoriesScrollRef = useRef(null)
  // Skip chip/list transitions on the first restore so refresh doesn't animate All → selected.
  const [categoryReady, setCategoryReady] = useState(
    () => !isPage || !initialCategoryId || String(initialCategoryId) === String(ALL_CATEGORY.id)
  )
  const [currentPage, setCurrentPage] = useState(1)
  const [expandedServiceId, setExpandedServiceId] = useState(null)
  const [selectedProfessionalsByService, setSelectedProfessionalsByService] = useState({})
  const [bookingSummary, setBookingSummary] = useState([])
  const [expandedCategories, setExpandedCategories] = useState({})
  const [isMobilePanelExpanded, setIsMobilePanelExpanded] = useState(false)
  const [replaceServicesHint, setReplaceServicesHint] = useState(null)
  const hasRestoredFromStorage = useRef(false)
  const servicesSectionRef = useRef(null)
  const servicesContainerRef = useRef(null)
  const stickyPanelRef = useRef(null)

  // Allow other parts of the app (booking modals, dashboard nav) to clear the sticky selection panel.
  const clearServicesSelection = () => {
    setBookingSummary([])
    setSelectedProfessionalsByService({})
    setExpandedServiceId(null)
    setExpandedCategories({})
    setIsMobilePanelExpanded(false)
    try {
      localStorage.removeItem('servicesBookingSummary')
    } catch (e) {
      // no-op
    }
  }

  const applyBookingSummary = (parsed) => {
    if (!Array.isArray(parsed) || parsed.length === 0) return false

    const validSummary = parsed.filter((item) => {
      if (!item?.service || !item?.professional) return false
      if (!categories.length || !specialists.length) return true

      const serviceExists = categories.some((cat) =>
        cat.services?.some((s) => String(s.id) === String(item.service.id))
      )
      const professionalExists =
        item.professional.id === 'any' ||
        specialists.some((s) => String(s.id) === String(item.professional.id))

      return serviceExists && professionalExists
    })

    if (validSummary.length === 0) return false

    const hydrated = hydrateBookingCart(validSummary, specialists, categories)
    setBookingSummary(hydrated)
    const professionalsMap = {}
    hydrated.forEach((item) => {
      if (item.service && item.professional) {
        professionalsMap[item.service.id] = item.professional
      }
    })
    setSelectedProfessionalsByService(professionalsMap)
    hasRestoredFromStorage.current = true
    return true
  }

  useEffect(() => {
    const clearHandler = () => clearServicesSelection()
    const restoreHandler = (event) => {
      const detail = event?.detail
      // Explicit empty array = clear (after booking / logout). Do not re-read storage.
      if (Array.isArray(detail) && detail.length === 0) {
        clearServicesSelection()
        return
      }
      if (Array.isArray(detail) && detail.length > 0) {
        applyBookingSummary(detail)
        return
      }
      try {
        const raw = localStorage.getItem('servicesBookingSummary')
        if (raw) applyBookingSummary(JSON.parse(raw))
      } catch (e) {
        // no-op
      }
    }
    const mergeHandler = (event) => {
      const incoming = event?.detail
      if (!Array.isArray(incoming) || incoming.length === 0) return
      setBookingSummary((prev) => {
        const updated = mergeCartItems(prev, incoming)
        if (prev.length === 0 && updated.length > 0) {
          setIsMobilePanelExpanded(true)
        }
        return hydrateBookingCart(updated, specialists, categories)
      })
      setSelectedProfessionalsByService((prev) => {
        const next = { ...prev }
        incoming.forEach((item) => {
          if (item?.service?.id && item?.professional) {
            next[item.service.id] = item.professional
          }
        })
        return next
      })
      hasRestoredFromStorage.current = true
    }
    const removeHandler = (event) => {
      const serviceId = event?.detail?.serviceId
      if (serviceId == null) return
      setBookingSummary((prev) => removeCartService(prev, serviceId))
      setSelectedProfessionalsByService((prev) => {
        const next = { ...prev }
        delete next[serviceId]
        return next
      })
    }
    window.addEventListener('clearServicesBookingSummary', clearHandler)
    window.addEventListener('restoreServicesBookingSummary', restoreHandler)
    window.addEventListener('mergeServicesBookingSummary', mergeHandler)
    window.addEventListener('removeFromServicesBookingSummary', removeHandler)
    const expandCartHandler = () => {
      setIsMobilePanelExpanded(true)
      // Ensure sticky sidebar is visible after professional-first picks
      requestAnimationFrame(() => {
        document.getElementById('services')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        })
      })
    }
    window.addEventListener('expandServicesBookingCart', expandCartHandler)
    const replaceHintHandler = (event) => {
      const message = event?.detail
      if (message) setReplaceServicesHint(String(message))
    }
    window.addEventListener('showReplaceServicesHint', replaceHintHandler)
    try {
      const storedHint = sessionStorage.getItem('replaceServicesHint')
      if (storedHint) {
        setReplaceServicesHint(storedHint)
        sessionStorage.removeItem('replaceServicesHint')
      }
    } catch (_) {
      /* ignore */
    }
    return () => {
      window.removeEventListener('clearServicesBookingSummary', clearHandler)
      window.removeEventListener('restoreServicesBookingSummary', restoreHandler)
      window.removeEventListener('mergeServicesBookingSummary', mergeHandler)
      window.removeEventListener('removeFromServicesBookingSummary', removeHandler)
      window.removeEventListener('expandServicesBookingCart', expandCartHandler)
      window.removeEventListener('showReplaceServicesHint', replaceHintHandler)
    }
  }, [categories, specialists])

  // Set first category as active by default (home preview only)
  useEffect(() => {
    if (categories.length > 0 && !activeCategory) {
      setActiveCategory(isPage ? ALL_CATEGORY : categories[0])
    }
  }, [categories, activeCategory, isPage])

  // /services page: resolve from URL before paint so refresh never shows All first
  useLayoutEffect(() => {
    if (!isPage) return

    const next = resolvePageCategory(categories, initialCategoryId)
    setActiveCategory((prev) =>
      String(prev?.id) === String(next.id) &&
      Boolean(prev?._pendingRestore) === Boolean(next._pendingRestore) &&
      prev?.services === next.services
        ? prev
        : next
    )

    if (!next._pendingRestore) {
      setCategoryReady(true)
      if (next.id !== ALL_CATEGORY.id && categories.length) {
        const el = categoriesScrollRef.current?.querySelector(
          `button[data-category-id="${next.id}"]`
        )
        el?.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'center' })
      }
    }
  }, [categories, initialCategoryId, isPage])

  // Prefer URL-resolved category once catalog is ready (avoids All → selected flash on refresh).
  // Still honor local activeCategory briefly when a click is ahead of the URL replace.
  const displayCategory = useMemo(() => {
    if (!isPage) return activeCategory
    if (!categories.length) return activeCategory

    const fromUrl = resolvePageCategory(categories, initialCategoryId)
    if (
      activeCategory &&
      !activeCategory._pendingRestore &&
      String(activeCategory.id) !== String(fromUrl.id)
    ) {
      if (String(activeCategory.id) === String(ALL_CATEGORY.id)) return ALL_CATEGORY
      const localMatch = categories.find((c) => String(c.id) === String(activeCategory.id))
      if (localMatch) return localMatch
    }
    return fromUrl
  }, [isPage, activeCategory, categories, initialCategoryId])

  useEffect(() => {
    if (typeof initialQuery === 'string' && initialQuery) {
      setSearchQuery(initialQuery)
    }
  }, [initialQuery])

  // Load booking summary from localStorage on mount and when data is ready
  useEffect(() => {
    // Only restore once and when we have categories and specialists loaded
    if (hasRestoredFromStorage.current || categories.length === 0 || specialists.length === 0) {
      return
    }

    try {
      const savedBookingSummary = localStorage.getItem('servicesBookingSummary')
      if (savedBookingSummary) {
        const parsed = JSON.parse(savedBookingSummary)
        if (Array.isArray(parsed) && parsed.length > 0) {
          if (applyBookingSummary(parsed)) {
            console.log('✅ Restored booking summary from localStorage:', parsed.length, 'services')
          } else {
            console.warn('⚠️ Saved booking summary contains invalid services/professionals, clearing...')
            localStorage.removeItem('servicesBookingSummary')
            hasRestoredFromStorage.current = true
          }
        } else {
          hasRestoredFromStorage.current = true
        }
      } else {
        hasRestoredFromStorage.current = true
      }
    } catch (error) {
      console.error('❌ Error loading booking summary from localStorage:', error)
      try {
        localStorage.removeItem('servicesBookingSummary')
      } catch (clearError) {
        console.error('Error clearing corrupted localStorage:', clearError)
      }
      hasRestoredFromStorage.current = true
    }
  }, [categories, specialists])

  // Save booking summary to localStorage whenever it changes
  useEffect(() => {
    // Don't save if we're still restoring from storage (to avoid overwriting with empty state)
    if (!hasRestoredFromStorage.current) return
    if (bookingSummary.length > 0) {
      try {
        // Save complete booking summary with all necessary data
        const dataToSave = bookingSummary.map((item) => ({
          service: {
            id: item.service.id,
            name: item.service.name,
            price: item.service.price,
            duration: item.service.duration,
            description: item.service.description,
            category_id: item.service.category_id,
            category: item.service.category,
          },
          professional: {
            id: item.professional.id,
            reference_id: item.professional.reference_id || null,
            name: item.professional.name,
            image: item.professional.image,
            image_url: item.professional.image_url,
            role: item.professional.role,
            specialty: item.professional.specialty,
            rating: item.professional.rating,
          },
          category: item.category
            ? {
                id: item.category.id,
                name: item.category.name,
                image: item.category.image || null,
              }
            : null,
        }))
        localStorage.setItem('servicesBookingSummary', JSON.stringify(dataToSave))
      } catch (error) {
        console.error('❌ Error saving booking summary to localStorage:', error)
      }
      return
    }
    // Empty cart after booking / clear — always wipe storage so Selected ✓ cannot resurrect.
    try {
      localStorage.removeItem('servicesBookingSummary')
    } catch (error) {
      console.error('❌ Error clearing booking summary from localStorage:', error)
    }
  }, [bookingSummary])

  // Get services for active category (or all categories on the full page)
  // Filter out services excluded by selected professionals
  const categoryServices =
    displayCategory?._pendingRestore
      ? []
      : displayCategory?.id === ALL_CATEGORY.id
      ? categories.flatMap((cat) =>
          (cat.services || []).map((service) => ({
            ...service,
            category_id: service.category_id || cat.id,
            _category: cat,
          })),
        )
      : (displayCategory?.services || []).map((service) => ({
          ...service,
          category_id: service.category_id || displayCategory?.id,
          _category: displayCategory,
        }))

  const query = searchQuery.trim().toLowerCase()
  const searchedServices = !query
    ? categoryServices
    : categoryServices.filter((service) => {
        const haystack = `${service.name || ''} ${service.description || ''} ${service._category?.name || ''}`.toLowerCase()
        return haystack.includes(query)
      })

  const allActiveServices = searchedServices.filter((service) => {
    // If no professional is selected for any service, show all services
    const selectedProfessionalIds = Object.values(selectedProfessionalsByService)
      .map(p => p?.id)
      .filter(id => id && id !== 'any')
    
    if (selectedProfessionalIds.length === 0) {
      return true
    }
    
    // Check if any selected professional has excluded this service
    const categoryId = service.category_id || service._category?.id || displayCategory?.id
    if (!categoryId || categoryId === ALL_CATEGORY.id) {
      return true
    }
    
    // Check each selected professional
    for (const professionalId of selectedProfessionalIds) {
      const professional = specialists.find(s => s.id === professionalId)
      if (professional && professional.professional_specializations) {
        const isExcluded = isServiceExcludedForProfessional(
          professional,
          categoryId,
          service.id
        )
        if (isExcluded) {
          console.log(`🚫 Service "${service.name}" (${service.id}) is excluded by professional "${professional.name}"`)
          return false
        }
      }
    }
    
    return true
  })
  
  // Homepage preview: first 3 until expanded. Full page: paginated list.
  const isCategoryExpanded =
    isPage || expandedCategories[displayCategory?.id] || false

  const totalServicePages = Math.max(
    1,
    Math.ceil((allActiveServices.length || 0) / SERVICES_PAGE_SIZE),
  )

  useEffect(() => {
    if (!isPage) return
    setCurrentPage(1)
  }, [isPage, displayCategory?.id, searchQuery])

  useEffect(() => {
    if (!isPage) return
    if (currentPage > totalServicePages) setCurrentPage(totalServicePages)
  }, [isPage, currentPage, totalServicePages])

  const HOME_PREVIEW_COUNT = 3

  const activeServices = useMemo(() => {
    if (!isPage) {
      // Always show at least 3 services on the homepage preview when available
      return isCategoryExpanded
        ? allActiveServices
        : allActiveServices.slice(0, Math.max(HOME_PREVIEW_COUNT, 3))
    }
    const start = (currentPage - 1) * SERVICES_PAGE_SIZE
    return allActiveServices.slice(start, start + SERVICES_PAGE_SIZE)
  }, [isPage, isCategoryExpanded, allActiveServices, currentPage])

  const goToServicesPage = (page) => {
    const next = Math.min(Math.max(1, page), totalServicePages)
    setCurrentPage(next)
    requestAnimationFrame(() => {
      const el =
        servicesContainerRef.current ||
        servicesSectionRef.current ||
        document.getElementById('services')
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  // Handle pre-selected service from favorites
  useEffect(() => {
    if (preSelectedService && categories.length > 0) {
      // Find the category that contains this service
      const serviceCategory = categories.find(cat => 
        cat.services?.some(s => s.id === preSelectedService.id)
      )
      
      if (serviceCategory) {
        // Set the category as active
        setActiveCategory(serviceCategory)
        // Expand the service
        setExpandedServiceId(preSelectedService.id)
        // Expand the category to show all services
        setExpandedCategories(prev => ({ ...prev, [serviceCategory.id]: true }))
        
        // Scroll to the service after a short delay to ensure DOM is ready
        setTimeout(() => {
          const serviceElement = document.getElementById(`service-${preSelectedService.id}`)
          if (serviceElement) {
            serviceElement.scrollIntoView({ behavior: 'smooth', block: 'center' })
            // Add a visual highlight effect
            serviceElement.classList.add('animate-pulse')
            setTimeout(() => {
              serviceElement.classList.remove('animate-pulse')
            }, 2000)
          }
        }, 500)
      }
    }
  }, [preSelectedService, categories])

  // Format price with user's selected currency
  const formatPrice = (price) => {
    return formatPriceUtil(price, currency)
  }

  // Format duration
  const formatDuration = (duration) => {
    if (!duration) return ''
    // If duration is already formatted (e.g., "15 mins"), return as is
    if (typeof duration === 'string' && duration.includes('min')) {
      return duration
    }
    // If it's a number, add "mins"
    if (typeof duration === 'number') {
      return `${duration} mins`
    }
    return duration
  }

  const handleCategoryClick = (category) => {
    setActiveCategory(category)
    if (typeof onCategoryClick === 'function') {
      onCategoryClick(category)
    }

    // Scroll the clicked category into view
    if (categoriesScrollRef.current) {
      const categoryButton = categoriesScrollRef.current.querySelector(`button[data-category-id="${category.id}"]`)
      if (categoryButton) {
        categoryButton.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
          inline: 'center'
        })
      }
    }
  }

  // Get professionals for a service based on category
  // Exclude professionals who have excluded this service
  const getProfessionalsForService = (service, category) => {
    const anyProfessional = { 
      id: 'any', 
      name: 'Any Professional', 
      role: 'Fastest match', 
      specialty: 'Fastest match',
      rating: null, 
      image: null, 
      image_url: null,
      specializations: [] 
    }

    if (!specialists || specialists.length === 0) return []

    const categoryName = category?.name || ''
    const categoryId = category?.id || service?.category_id
    const serviceId = service?.id
    const realSpecialists = specialists.filter((s) => s && s.id && s.id !== 'any')

    let eligible = []
    if (categoryId && serviceId) {
      eligible = filterProfessionalsForService(realSpecialists, categoryId, serviceId)
    }

    if (!eligible.length && categoryName) {
      eligible = realSpecialists.filter(specialist => {
        if (!specialist.specializations || !Array.isArray(specialist.specializations) || specialist.specializations.length === 0) {
          return false
        }

        const hasCategorySpecialization = specialist.specializations.some(spec => {
          if (typeof spec === 'string') {
            return spec.toLowerCase() === categoryName.toLowerCase()
          }
          if (typeof spec === 'object' && spec !== null) {
            const specName = spec.name || spec.category_name
            return specName && specName.toLowerCase() === categoryName.toLowerCase()
          }
          return false
        })

        if (!hasCategorySpecialization) return false

        if (categoryId && service?.id) {
          return !isServiceExcludedForProfessional(specialist, categoryId, service.id)
        }
        return true
      })
    }

    return withAnyProfessionalOption(eligible, anyProfessional)
  }

  useEffect(() => {
    if (!specialists?.length && !categories?.length) return
    setBookingSummary((prev) => {
      if (!prev.length) return prev
      const hydrated = hydrateBookingCart(prev, specialists, categories)
      const next = hydrated.filter((item) => {
        const cat =
          item.category ||
          categories.find((c) => c.services?.some((s) => s.id === item.service?.id))
        return getProfessionalsForService(item.service, cat).length > 0
      })
      if (next.length === prev.length) {
        const same = next.every((item, index) => item === prev[index])
        if (same) return prev
      }
      return next
    })
    setSelectedProfessionalsByService((prev) => {
      const next = { ...prev }
      let changed = false
      Object.keys(next).forEach((serviceId) => {
        const live = liveProfessionalForCart(next[serviceId], specialists)
        if (live !== next[serviceId]) {
          next[serviceId] = live
          changed = true
        }
      })
      return changed ? next : prev
    })
  }, [specialists, categories])

  const scrollServiceIntoView = (serviceId) => {
    setTimeout(() => {
      requestAnimationFrame(() => {
        const serviceElement = document.getElementById(`service-${serviceId}`)
        if (!serviceElement) return

        const serviceRect = serviceElement.getBoundingClientRect()
        const viewportHeight = window.innerHeight
        const currentScrollY = window.pageYOffset || document.documentElement.scrollTop
        const navBarHeight = 80
        const padding = 20
        const desiredTopPosition = navBarHeight + padding
        const serviceTop = serviceRect.top + currentScrollY
        const isServiceVisible =
          serviceRect.top >= desiredTopPosition && serviceRect.bottom <= viewportHeight

        if (!isServiceVisible) {
          window.scrollTo({
            top: Math.max(0, serviceTop - desiredTopPosition),
            behavior: 'smooth',
          })
        }
      })
    }, 200)
  }

  const handleServiceExpand = (service) => {
    if (expandedServiceId === service.id) {
      setExpandedServiceId(null)
      return
    }

    setExpandedServiceId(service.id)
    scrollServiceIntoView(service.id)
  }

  const applyProfessionalToBooking = (service, professional, category) => {
    if (!professional || getProfessionalsForService(service, category).length === 0) return false
    const professionalWithImage = {
      ...professional,
      image: professional.image || professional.image_url || null,
      image_url: professional.image_url || professional.image || null,
      role: professional.role || professional.specialty || null,
      specialty: professional.specialty || professional.role || null,
    }

    const bookingItem = {
      service: {
        ...service,
        category,
      },
      professional: professionalWithImage,
      category,
    }

    setBookingSummary((prev) => {
      const filtered = prev.filter((item) => item.service.id !== service.id)
      const updated = [...filtered, bookingItem]
      if (prev.length === 0 && updated.length === 1) {
        setIsMobilePanelExpanded(true)
      }
      return updated
    })

    setSelectedProfessionalsByService((prev) => ({
      ...prev,
      [service.id]: professional,
    }))
    return true
  }

  const handleBookClick = (service) => {
    const serviceCategory = service._category || displayCategory
    const professionals = getProfessionalsForService(service, serviceCategory)
    const alreadyBooked = bookingSummary.some((item) => item.service.id === service.id)

    if (professionals.length === 0) {
      handleServiceExpand(service)
      return
    }

    // Second tap on Selected → remove from cart and collapse
    if (alreadyBooked) {
      handleRemoveFromBooking(service.id)
      setExpandedServiceId(null)
      return
    }

    // Book → open Select Professional with Any Professional pre-selected
    const anyPro = professionals.find((pro) => pro?.id === 'any') || professionals[0]
    applyProfessionalToBooking(service, anyPro, serviceCategory)
    setExpandedServiceId(service.id)
    scrollServiceIntoView(service.id)
  }

  const handleProfessionalSelect = (service, professional, category) => {
    if (!applyProfessionalToBooking(service, professional, category)) return
    // Keep panel open so the selected pro (incl. Any) stays visible
    setExpandedServiceId(service.id)
  }

  const isProfessionalSelected = (serviceId, professionalId) => {
    return selectedProfessionalsByService[serviceId]?.id === professionalId
  }


  const handleRemoveFromBooking = (serviceId) => {
    setBookingSummary(prev => prev.filter(item => item.service.id !== serviceId))
    setSelectedProfessionalsByService(prev => {
      const updated = { ...prev }
      delete updated[serviceId]
      return updated
    })
  }

  const handleProceedToBooking = () => {
    if (bookingSummary.length === 0) {
      alert('Please add at least one service to booking')
      return
    }

    // Call parent callback with booking data
    if (onConfirmBooking) {
      onConfirmBooking(bookingSummary)
    }
  }

  const calculateTotal = () => {
    return bookingSummary.reduce((sum, item) => {
      const price = typeof item.service.price === 'string' ? parseFloat(item.service.price) : item.service.price || 0
      return sum + price
    }, 0)
  }

  const scrollCategories = (direction) => {
    if (categoriesScrollRef.current) {
      const scrollAmount = 200
      categoriesScrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      })
    }
  }

  return (
    <React.Fragment>
    <section
      id="services"
      className={`${isPage ? 'py-2 sm:py-4 bg-[var(--page-bg,#F5F8FF)]' : 'py-4 sm:py-6 lg:py-8 bg-white'} px-3 sm:px-4 md:px-6 lg:px-8 w-full max-w-full ${bookingSummary.length > 0 ? 'pb-32 lg:pb-20' : ''}`}
    >
      <div className={`max-w-7xl mx-auto w-full ${bookingSummary.length > 0 ? 'lg:grid lg:grid-cols-3 lg:gap-6' : ''}`}>
        {/* Services Heading */}
        <div ref={servicesSectionRef} className={`min-w-0 ${bookingSummary.length > 0 ? 'lg:col-span-2' : ''}`}>
          {!isPage ? (
            <div className="mb-3 sm:mb-4 text-center">
              <h2 className="font-bold text-gray-900 text-2xl sm:text-3xl lg:text-4xl">
                Our Services
              </h2>
              {categories.length > 0 ? (
                <div className="mt-3 flex justify-center">
                  <button
                    type="button"
                    onClick={() => navigate('/services')}
                    className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:opacity-80 transition"
                  >
                    See all services
                    <i className="fas fa-arrow-right text-xs" />
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {replaceServicesHint ? (
            <div className="mb-3 sm:mb-4 rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 sm:px-4 flex items-start gap-2">
              <i className="fas fa-info-circle text-gray-500 mt-0.5" aria-hidden="true" />
              <p className="text-sm text-gray-600 flex-1">{replaceServicesHint}</p>
              <button
                type="button"
                className="text-gray-400 hover:text-gray-600 text-sm"
                aria-label="Dismiss"
                onClick={() => setReplaceServicesHint(null)}
              >
                <i className="fas fa-times" />
              </button>
            </div>
          ) : null}
        
        {categories.length === 0 ? (
          <div className="text-center py-16">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 mb-4">
              <i className="fas fa-spa text-3xl text-primary"></i>
            </div>
            <h3 className="text-xl font-semibold text-gray-900 mb-2">No Services Available Yet</h3>
            <p className="text-gray-600 max-w-md mx-auto">
              Services will appear here once they are added through the admin panel.
            </p>
          </div>
        ) : (
          <>
            {isPage ? (
              <div className="relative mb-4 sm:mb-5">
                <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search services..."
                  className="w-full pl-11 pr-12 py-3.5 rounded-full border border-slate-200/80 bg-white text-sm text-slate-800 shadow-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary/40"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" aria-hidden="true">
                  <i className="fas fa-sliders-h text-sm" />
                </span>
              </div>
            ) : null}

            {/* Category Filters/Tabs.
                Wait for catalog when restoring from URL so "All" never paints first. */}
            {categories.length === 0 && displayCategory?._pendingRestore ? (
              <div className="mb-4 sm:mb-5 h-10" aria-hidden="true" />
            ) : (
            <div className="relative mb-4 sm:mb-5">
              {/* Left Navigation Arrow */}
              <div className={`absolute left-0 top-0 bottom-0 flex items-center pr-4 pointer-events-none z-10 ${isPage ? 'bg-gradient-to-r from-[var(--page-bg,#F5F8FF)] via-[var(--page-bg,#F5F8FF)] to-transparent' : 'bg-gradient-to-r from-white via-white to-transparent'}`}>
                <button
                  onClick={() => scrollCategories('left')}
                  className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-white shadow-md hover:bg-gray-50 hover:text-primary text-gray-700 transition-all pointer-events-auto"
                  aria-label="Scroll left"
                >
                  <i className="fas fa-angle-left text-lg"></i>
                </button>
              </div>

              {/* Category Buttons Container */}
              <div 
                className="flex items-center gap-2.5 sm:gap-3 overflow-x-auto overscroll-x-contain [&::-webkit-scrollbar]:hidden px-10 sm:px-12 touch-pan-x" 
                ref={categoriesScrollRef}
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
              >
                {(isPage ? [ALL_CATEGORY, ...categories] : categories).map((category) => {
                  const isActive =
                    String(displayCategory?.id) === String(category.id) &&
                    !displayCategory?._pendingRestore
                  return (
                    <button
                      key={category.id}
                      data-category-id={category.id}
                      onClick={() => handleCategoryClick(category)}
                      className={`inline-flex items-center px-4 py-2.5 rounded-full font-medium text-sm whitespace-nowrap border ${
                        categoryReady ? 'transition-all duration-200' : ''
                      } ${
                        isActive
                          ? 'bg-primary text-white border-primary shadow-md shadow-primary/25'
                          : isPage
                          ? 'bg-white text-slate-700 border-slate-200 hover:border-primary/40 hover:text-primary shadow-sm'
                          : 'text-gray-700 border-transparent hover:text-primary'
                      }`}
                    >
                      {category.name}
                    </button>
                  )
                })}
              </div>
              
              {/* Right Navigation Arrow */}
              <div className={`absolute right-0 top-0 bottom-0 flex items-center pl-4 pointer-events-none z-10 ${isPage ? 'bg-gradient-to-l from-[var(--page-bg,#F5F8FF)] via-[var(--page-bg,#F5F8FF)] to-transparent' : 'bg-gradient-to-l from-white via-white to-transparent'}`}>
                <button
                  onClick={() => scrollCategories('right')}
                  className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-white shadow-md hover:bg-gray-50 hover:text-primary text-gray-700 transition-all pointer-events-auto"
                  aria-label="Scroll right"
                >
                  <i className="fas fa-angle-right text-lg"></i>
                </button>
              </div>
            </div>
            )}

            {/* Services List - Vertical Cards */}
            {displayCategory?._pendingRestore ? (
              <div className="text-center py-12">
                <p className="text-gray-500 text-sm">Loading services…</p>
              </div>
            ) : allActiveServices.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-gray-600">No services available in this category.</p>
              </div>
            ) : (
              <>
                <div ref={servicesContainerRef} className={`space-y-3 ${isPage ? 'sm:space-y-4' : 'sm:space-y-3'}`}>
                  {activeServices.map((service) => {
                  const serviceCategory = service._category || displayCategory
                  const isExpanded = expandedServiceId === service.id
                  const isInBooking = bookingSummary.some(item => item.service.id === service.id)
                  const isPreSelected = preSelectedService && preSelectedService.id === service.id
                  const selectedProfessional = selectedProfessionalsByService[service.id]
                  const professionals = getProfessionalsForService(service, serviceCategory)
                  const isUnstaffed = professionals.length === 0
                  const salonName = salon?.name || 'this location'
                  const bullets = descriptionLines(service.description)
                  const categoryLabel = service.categoryName || serviceCategory?.name
                  
                  return (
                    <div 
                      key={service.id} 
                      id={`service-${service.id}`}
                      className={`bg-white overflow-hidden transition-all duration-200 rounded-2xl border shadow-sm hover:shadow-md ${
                        isInBooking || isPreSelected
                          ? 'border-primary border-2 shadow-md'
                          : 'border-slate-100'
                      }`}
                    >
                      {/* Service Card — same layout on homepage and /services */}
                      <div
                        className="flex cursor-pointer p-3 sm:p-4"
                        onClick={() => handleServiceExpand(service)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            handleServiceExpand(service)
                          }
                        }}
                        role="button"
                        tabIndex={0}
                        aria-expanded={isExpanded}
                      >
                        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                              {service.name}
                            </h3>
                            <p className="text-base sm:text-lg font-bold text-primary flex-shrink-0 whitespace-nowrap">
                              {formatPrice(service.price)}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                            {categoryLabel ? (
                              <span className="inline-flex items-center gap-1.5">
                                <i className="fas fa-tag text-[10px] text-primary/70" />
                                {categoryLabel}
                              </span>
                            ) : null}
                            <span className="inline-flex items-center gap-1.5">
                              <i className="far fa-clock text-[10px] text-primary/70" />
                              {formatDuration(service.duration)}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              {bullets.length > 0 ? (
                                <ul className="space-y-0.5">
                                  {bullets.map((line, idx) => (
                                    <li
                                      key={`${service.id}-card-${idx}`}
                                      className="text-xs text-slate-500 flex items-start gap-1.5"
                                    >
                                      <span className="mt-1.5 w-1 h-1 rounded-full bg-slate-400 flex-shrink-0" />
                                      <span className="line-clamp-1">{line}</span>
                                    </li>
                                  ))}
                                </ul>
                              ) : service.description ? (
                                <p className="text-xs text-slate-500 line-clamp-2">
                                  {service.description}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              {onFavoriteService && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    e.preventDefault()
                                    onFavoriteService(service.id)
                                  }}
                                  className="flex-shrink-0 w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-full border border-slate-200 bg-white hover:bg-slate-50 transition z-10"
                                  aria-label={favoriteServices.includes(service.id) ? 'Remove from favorites' : 'Add to favorites'}
                                  type="button"
                                >
                                  <i className={`${
                                    favoriteServices.includes(service.id)
                                      ? 'fas fa-heart text-red-500'
                                      : 'far fa-heart text-slate-400 hover:text-red-500'
                                  } text-sm transition`}></i>
                                </button>
                              )}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleBookClick(service)
                                }}
                                className={`inline-flex items-center gap-1.5 px-4 sm:px-5 py-1.5 sm:py-2 rounded-full transition text-xs sm:text-sm whitespace-nowrap font-semibold shadow-sm ${
                                  isUnstaffed
                                    ? 'bg-slate-100 text-slate-500 cursor-pointer'
                                    : isInBooking
                                    ? 'brand-btn bg-primary text-white'
                                    : 'brand-btn bg-primary text-white hover:opacity-90'
                                }`}
                              >
                                {isUnstaffed ? 'Unavailable' : isInBooking ? (
                                  <>
                                    Selected
                                    <i className="fas fa-check text-[10px]" />
                                  </>
                                ) : (
                                  'Book'
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Slide-down Professional Selection Panel */}
                      {isExpanded && (
                        <div 
                          id={`professional-panel-${service.id}`}
                          className="border-t border-gray-200 px-4 sm:px-6 py-4 sm:py-6 animate-slideDown overflow-hidden"
                        >
                          {isUnstaffed ? (
                            <div className="rounded-xl bg-gray-50 border border-gray-200 p-4 text-center">
                              <p className="text-sm font-semibold text-gray-900 mb-1">Not available to book</p>
                              <p className="text-sm text-gray-600">
                                No specialist is assigned to this service at {salonName} yet. Choose another service, or contact the salon.
                              </p>
                            </div>
                          ) : (
                            <>
                          <h4 className="text-base sm:text-lg font-semibold text-gray-900 mb-4">
                            Select Professional
                          </h4>
                              <div className="flex gap-4 overflow-x-auto pb-4 mb-4 [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
                                {professionals.map((professional) => {
                                  const isSelected = isProfessionalSelected(service.id, professional.id)
                                  const isAnyProfessional = professional.id === 'any'
                                  
            return (
            <div
                                      key={professional.id}
                                      onClick={() => handleProfessionalSelect(service, professional, serviceCategory)}
                                      className={`flex-shrink-0 w-32 sm:w-40 p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                        isSelected
                                          ? 'border-primary bg-gray-50 shadow-sm'
                                          : 'border-gray-200 hover:border-gray-300'
                                      }`}
                                      style={
                                        isSelected
                                          ? { borderColor: 'var(--brand-primary)' }
                                          : undefined
                                      }
                                    >
                                      {isAnyProfessional ? (
                                        <>
                                          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full mx-auto mb-2 bg-gray-200 flex items-center justify-center">
                                            <i className="fas fa-users text-2xl text-gray-600"></i>
                                          </div>
                                          <h5 className="text-sm font-semibold text-center text-gray-900 mb-1">
                                            {professional.name}
                                          </h5>
                                          <p className="text-xs text-center text-gray-500 mb-2">
                                            {professional.role}
                                          </p>
                                        </>
                                      ) : (
                                        <>
                                       <img 
                                            src={professional.image_url 
                                              ? optimizeProfessionalImage(professional.image_url, 'small')
                                              : (professional.image || defaultPfp)}
                                            alt={professional.name}
                                            className="w-16 h-16 sm:w-20 sm:h-20 rounded-full mx-auto mb-2 object-cover"
                                            loading="lazy"
                                            width="80"
                                            height="80"
                                            onError={(e) => {
                                              e.target.style.display = 'none'
                                              e.target.nextSibling.style.display = 'flex'
                                            }}
                                          />
                                          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full mx-auto mb-2 bg-gray-200 flex items-center justify-center hidden">
                                            <i className="fas fa-user text-2xl text-gray-600"></i>
                                          </div>
                                          <h5 className="text-sm font-semibold text-center text-gray-900 mb-1">
                                            {professional.name}
                                          </h5>
                                          <p className="text-xs text-center text-gray-600 mb-2">
                                            {professional.role || professional.specialty}
                                          </p>
                                          <div className="flex items-center justify-center gap-1">
                                            <i className="fas fa-star text-yellow-400 text-xs"></i>
                                            <span className="text-xs text-gray-600">
                                              {Number(professional.rating || 0).toFixed(1)}
                                            </span>
                                          </div>
                                        </>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
                </div>

                {/* See all category — homepage preview only (opens /services like mobile) */}
                {!isPage && allActiveServices.length > 3 && displayCategory && displayCategory.id !== ALL_CATEGORY.id && (
                  <div className="mt-3 sm:mt-4 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        navigate('/services', {
                          state: { categoryId: displayCategory.id, categoryName: displayCategory.name },
                        })
                      }}
                      className="flex items-center gap-2 text-gray-700 hover:text-primary transition font-medium text-xs sm:text-sm"
                    >
                      <span>See all {displayCategory.name}</span>
                      <i className="fas fa-chevron-right text-[10px]"></i>
                    </button>
                  </div>
                )}

                {/* Full /services page pagination */}
                {isPage && allActiveServices.length > SERVICES_PAGE_SIZE && (
                  <div className="mt-5 sm:mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <p className="text-xs sm:text-sm text-gray-500 text-center sm:text-left">
                      Showing{' '}
                      <span className="font-medium text-gray-700">
                        {(currentPage - 1) * SERVICES_PAGE_SIZE + 1}
                        –
                        {Math.min(currentPage * SERVICES_PAGE_SIZE, allActiveServices.length)}
                      </span>{' '}
                      of{' '}
                      <span className="font-medium text-gray-700">{allActiveServices.length}</span>
                    </p>
                    <nav
                      className="flex items-center justify-center gap-1.5"
                      aria-label="Services pagination"
                    >
                      <button
                        type="button"
                        onClick={() => goToServicesPage(currentPage - 1)}
                        disabled={currentPage <= 1}
                        className="px-3 py-2 rounded-lg text-xs sm:text-sm font-medium border border-gray-200 bg-white text-gray-700 hover:border-primary hover:text-primary disabled:opacity-40 disabled:pointer-events-none transition"
                        aria-label="Previous page"
                      >
                        <i className="fas fa-chevron-left text-[10px] mr-1" />
                        Prev
                      </button>
                      {buildPageItems(currentPage, totalServicePages).map((item, idx) =>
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
                            onClick={() => goToServicesPage(item)}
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
                        onClick={() => goToServicesPage(currentPage + 1)}
                        disabled={currentPage >= totalServicePages}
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

            {/* Booking Summary - Removed inline, now shown in floating widget */}
          </>
        )}
        </div>

        {/* Extracted Sticky Cart Summary (Desktop & Mobile) */}
        <ServicesStickyCart
          bookingSummary={bookingSummary}
          salon={salon}
          specialists={specialists}
          stickyPanelRef={stickyPanelRef}
          formatPrice={formatPrice}
          formatDuration={formatDuration}
          cartProfessionalName={cartProfessionalName}
          handleRemoveFromBooking={handleRemoveFromBooking}
          handleClearCart={() => {
            clearStickyBookingCart()
          }}
          calculateTotal={calculateTotal}
          handleProceedToBooking={handleProceedToBooking}
          isMobilePanelExpanded={isMobilePanelExpanded}
          setIsMobilePanelExpanded={setIsMobilePanelExpanded}
        />
      </div>
        </section>
    </React.Fragment>
  )
}

export default Services
