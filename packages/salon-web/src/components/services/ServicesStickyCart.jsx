import React, { useEffect } from 'react'

export function triggerStickyCartHighlight() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('highlight-sticky-cart'))
  }
}

function cartCategoryLabel(item) {
  return (
    item?.service?.categoryName ||
    item?.service?.category?.name ||
    item?.category?.name ||
    ''
  )
}

export default function ServicesStickyCart({
  bookingSummary,
  salon,
  specialists,
  stickyPanelRef,
  formatPrice,
  formatDuration,
  cartProfessionalName,
  handleRemoveFromBooking,
  handleClearCart,
  calculateTotal,
  handleProceedToBooking,
  isMobilePanelExpanded,
  setIsMobilePanelExpanded,
  /** Tighter cart cards (professionals page beside the team grid) */
  compact = false,
}) {
  useEffect(() => {
    const handleHighlight = () => {
      if (typeof setIsMobilePanelExpanded === 'function') {
        setIsMobilePanelExpanded(true)
      }
      setTimeout(() => {
        const panel =
          document.getElementById('services-sticky-cart-panel') ||
          document.getElementById('services-mobile-sticky-cart')
        if (panel) {
          panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
          panel.classList.add('ring-4', 'ring-primary', 'ring-offset-2', 'animate-pulse')
          setTimeout(() => {
            panel.classList.remove('ring-4', 'ring-primary', 'ring-offset-2', 'animate-pulse')
          }, 2200)
        }
      }, 50)
    }

    window.addEventListener('highlight-sticky-cart', handleHighlight)
    return () => window.removeEventListener('highlight-sticky-cart', handleHighlight)
  }, [setIsMobilePanelExpanded])

  if (!bookingSummary || bookingSummary.length === 0) return null

  const serviceCount = bookingSummary.length
  const serviceCountLabel = serviceCount === 1 ? '1 service' : `${serviceCount} services`
  const salonImage =
    salon?.image_urls?.[0] || salon?.image_url || salon?.image || null
  const salonAddress = salon?.location || salon?.address || salon?.city || ''

  const renderClearCartButton = () =>
    typeof handleClearCart === 'function' ? (
      <button
        type="button"
        onClick={handleClearCart}
        className="text-xs font-semibold text-red-500 hover:text-red-600 transition inline-flex items-center gap-1"
        aria-label="Clear cart"
      >
        <i className="fas fa-trash-alt text-[10px]" />
        Clear cart
      </button>
    ) : null

  return (
    <>
      {/*
        Column stretches to match the services list height.
        Inner panel uses position:sticky so it stays on screen while you scroll
        the page, then naturally leaves with the section at the end.
      */}
      <aside className="hidden lg:block lg:pt-1 min-w-0">
        <div
          id="services-sticky-cart-panel"
          ref={stickyPanelRef}
          className="sticky top-24 bg-white rounded-2xl shadow-lg border border-slate-100 z-40 flex flex-col max-h-[calc(100vh-7rem)] overflow-hidden"
        >
          <div className="flex flex-col flex-1 min-h-0">
            {salon && (
              <div className={`px-4 pt-4 flex-shrink-0 ${compact ? 'px-3.5 pt-3.5' : ''}`}>
                <div className="flex items-start gap-3 pb-3.5 border-b border-slate-100">
                  {salonImage ? (
                    <img
                      src={salonImage}
                      alt={salon.name || 'Salon'}
                      className={`${compact ? 'w-12 h-12' : 'w-14 h-14'} rounded-xl object-cover flex-shrink-0`}
                      loading="lazy"
                    />
                  ) : (
                    <div
                      className={`${compact ? 'w-12 h-12' : 'w-14 h-14'} rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0`}
                    >
                      <i className={`fas fa-spa ${compact ? 'text-lg' : 'text-xl'} text-primary`}></i>
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-sm text-slate-900 mb-0.5 truncate uppercase tracking-wide">
                      {salon.name || 'Salon'}
                    </h4>
                    {salon.rating > 0 && (
                      <div className="flex items-center gap-1 mb-1">
                        <div className="flex text-yellow-400">
                          {[...Array(5)].map((_, i) => (
                            <i
                              key={i}
                              className={`text-[10px] ${
                                i < Math.floor(salon.rating) ? 'fas fa-star' : 'far fa-star'
                              }`}
                            ></i>
                          ))}
                        </div>
                        <span className="text-[11px] text-slate-500">{salon.rating.toFixed(1)}</span>
                      </div>
                    )}
                    {salonAddress ? (
                      <p className="text-xs text-slate-500 flex items-start gap-1">
                        <i className="fas fa-map-marker-alt text-primary/70 mt-0.5 text-[10px]" />
                        <span className="line-clamp-2">{salonAddress}</span>
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            )}

            <div
              className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${
                compact ? 'px-3.5 py-3 space-y-2.5' : 'px-4 py-4 space-y-3'
              } [scrollbar-width:thin] [scrollbar-color:var(--brand-primary)_#e2e8f0] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar-thumb]:bg-primary [&::-webkit-scrollbar-thumb]:rounded-full`}
              aria-label="Selected services"
            >
              {bookingSummary.map((item) => {
                const categoryLabel = cartCategoryLabel(item)
                const description = item.service?.description || ''
                const proName = item.professional
                  ? cartProfessionalName(item.professional, specialists)
                  : ''
                return (
                  <div
                    key={item.service.id}
                    className={`relative bg-slate-50/80 border border-slate-100 rounded-xl hover:border-slate-200 transition ${
                      compact ? 'p-2.5' : 'p-3'
                    }`}
                  >
                    <button
                      onClick={() => handleRemoveFromBooking(item.service.id)}
                      className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white border border-red-100 text-red-500 hover:bg-red-50 hover:text-red-600 transition flex items-center justify-center z-10 shadow-sm"
                      aria-label="Remove service"
                      title="Remove service"
                    >
                      <i className="fas fa-times text-[10px]"></i>
                    </button>

                    <div className="pr-7 min-w-0">
                      <h5
                        className="text-sm font-bold text-gray-900 leading-snug line-clamp-2"
                        title={item.service.name}
                      >
                        {item.service.name}
                      </h5>
                      <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-slate-500">
                        {categoryLabel ? (
                          <span className="inline-flex max-w-full truncate rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                            {categoryLabel}
                          </span>
                        ) : null}
                        <span className="truncate">
                          {formatDuration(item.service.duration)}
                          {proName ? ` · ${proName}` : ''}
                        </span>
                      </div>
                      {!compact && description ? (
                        <p className="text-xs text-gray-600 mt-1.5 line-clamp-2">{description}</p>
                      ) : null}
                      <p className="text-sm font-bold text-primary mt-1.5">
                        {formatPrice(item.service.price)}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="px-4 pb-4 pt-3 border-t border-slate-100 flex-shrink-0 bg-white">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">{serviceCountLabel}</span>
                {renderClearCartButton()}
              </div>
              <div className="mb-4 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-600">Total</span>
                <span className="text-xl font-bold text-primary">
                  {formatPrice(calculateTotal())}
                </span>
              </div>

              <button
                onClick={handleProceedToBooking}
                className="brand-btn w-full py-3.5 rounded-xl transition text-sm font-semibold shadow-md hover:shadow-lg inline-flex items-center justify-center gap-2"
              >
                Continue
                <i className="fas fa-arrow-right text-xs" />
              </button>

              <p className="mt-3 text-[11px] text-slate-400 text-center flex items-center justify-center gap-1.5">
                <i className="fas fa-lock text-[10px]" />
                Secure & Encrypted Booking
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Sticky Bottom Panel - Booking Summary */}
      <div
        id="services-mobile-sticky-cart"
        className="lg:hidden fixed bottom-0 left-0 right-0 border-t shadow-2xl z-50 animate-gentleBounce transition-all duration-300"
        style={{
          backgroundColor: 'var(--brand-cart-bg, #ffffff)',
          borderColor: 'var(--brand-cart-border, #e5e7eb)',
        }}
      >
        <div className="max-w-full mx-auto">
          <div
            className="px-4 py-3 border-b border-gray-200 cursor-pointer transition-all duration-200 hover:bg-white/50"
            onClick={() => setIsMobilePanelExpanded(!isMobilePanelExpanded)}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 flex-1">
                <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center flex-shrink-0 transition-transform duration-200 hover:scale-110">
                  <span className="text-white text-sm font-bold">{bookingSummary.length}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900">Booking Summary</p>
                  <p className="text-xs text-gray-600">{formatPrice(calculateTotal())}</p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    setIsMobilePanelExpanded(!isMobilePanelExpanded)
                  }}
                  className="text-gray-500 hover:text-gray-700 transition-all duration-300 flex-shrink-0 transform"
                  aria-label={isMobilePanelExpanded ? 'Collapse' : 'Expand'}
                >
                  <i
                    className={`fas fa-chevron-${
                      isMobilePanelExpanded ? 'down' : 'up'
                    } text-sm transition-transform duration-300 ${
                      isMobilePanelExpanded ? 'rotate-180' : ''
                    }`}
                  ></i>
                </button>
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  handleProceedToBooking()
                }}
                className="brand-btn px-4 py-2 rounded-xl text-sm font-semibold ml-2 flex-shrink-0 transform hover:scale-105 active:scale-95 shadow-md transition-all duration-200 inline-flex items-center gap-1.5"
              >
                Continue
                <i className="fas fa-arrow-right text-[10px]" />
              </button>
            </div>
          </div>

          <div
            className={`overflow-hidden transition-all duration-300 ease-in-out ${
              isMobilePanelExpanded ? 'max-h-[60vh] opacity-100' : 'max-h-0 opacity-0'
            }`}
          >
            <div className="px-4 py-3 overflow-y-auto max-h-[50vh]">
              <div className="space-y-3 mb-3">
                {bookingSummary.map((item, index) => {
                  const categoryLabel = cartCategoryLabel(item)
                  return (
                    <div
                      key={item.service.id}
                      className={`bg-white rounded-xl border border-gray-200 p-2.5 transition-all duration-300 ${
                        isMobilePanelExpanded
                          ? 'opacity-100 transform translate-y-0'
                          : 'opacity-0 transform -translate-y-2'
                      }`}
                      style={{ transitionDelay: `${index * 50}ms` }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-gray-900 mb-0.5">
                            {item.service.name}
                          </p>
                          {categoryLabel ? (
                            <p className="text-[10px] font-semibold text-primary/80">{categoryLabel}</p>
                          ) : null}
                          <p className="text-[11px] text-gray-600">
                            {formatDuration(item.service.duration)} •{' '}
                            {cartProfessionalName(item.professional, specialists)}
                          </p>
                          <p className="text-xs font-bold text-primary mt-1">
                            {formatPrice(item.service.price)}
                          </p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            handleRemoveFromBooking(item.service.id)
                          }}
                          className="text-red-500 hover:text-red-700 transition-all duration-200 p-0.5 flex-shrink-0"
                          aria-label="Remove service"
                        >
                          <i className="fas fa-times text-xs"></i>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              <div
                className={`pt-2 border-t border-gray-200 transition-all duration-300 ${
                  isMobilePanelExpanded
                    ? 'opacity-100 transform translate-y-0'
                    : 'opacity-0 transform translate-y-2'
                }`}
                style={{ transitionDelay: `${bookingSummary.length * 50}ms` }}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">{serviceCountLabel}</span>
                  {renderClearCartButton()}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-gray-900">Total</span>
                  <span className="text-base font-bold text-primary">
                    {formatPrice(calculateTotal())}
                  </span>
                </div>
              </div>

              <p className="mt-2 text-[10px] text-slate-400 text-center flex items-center justify-center gap-1">
                <i className="fas fa-lock text-[9px]" />
                Secure & Encrypted Booking
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
