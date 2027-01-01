import React, { useEffect, useRef, useState } from 'react'
import { Swiper, SwiperSlide } from 'swiper/react'
import { Autoplay, Pagination, Navigation } from 'swiper/modules'
import { useNavigate } from 'react-router-dom'
import { slugify } from './OffersPage'
import OptimizedImage from '../utils/OptimizedImage'
import { useSalon } from '../contexts/SalonContext'
import { useSolutionConfig } from '../contexts/SolutionConfigContext'
import { getActiveHeroOffers, clearHeroOfferCache } from '../services/heroOfferService'
import { apiUrl } from '../services/apiClient'
import { resolveMediaUrl } from '../utils/mediaUrl'
import 'swiper/css'
import 'swiper/css/pagination'
import 'swiper/css/navigation'

const WELCOME_IMAGE =
  'https://images.unsplash.com/photo-1560066984-138dadb4c035?w=1600&h=900&fit=crop'

const slideFrameClass =
  'relative h-[calc(100vh-4rem)] sm:h-[calc(100vh-5rem)] min-h-[400px] max-h-[700px]'

/** Static slate wash for every hero banner (welcome + admin offers) — not theme-linked */
const BANNER_WASH = {
  background: 'linear-gradient(to right, #1e293b, #3b475d)',
}
const BANNER_IMAGE_STYLE = { opacity: 0.4 }

const Hero = ({ onBookNow, skipNavOffset = false }) => {
  const navigate = useNavigate()
  const { selectedSalon, salonId, salonReady } = useSalon()
  const { isEnabled } = useSolutionConfig()
  const salonName = selectedSalon?.name || ''
  const [offers, setOffers] = useState([])
  const swiperRef = useRef(null)

  useEffect(() => {
    if (!salonReady || !salonId) return
    let cancelled = false
    if (!isEnabled('salon.packages')) {
      setOffers([])
      return
    }
    clearHeroOfferCache()
    getActiveHeroOffers(salonId).then((result) => {
      if (cancelled) return
      setOffers(result.data || [])
    })
    return () => {
      cancelled = true
    }
  }, [salonReady, salonId, isEnabled])

  useEffect(() => {
    const onVisibility = () => {
      const swiper = swiperRef.current
      if (!swiper?.autoplay) return
      if (document.visibilityState === 'hidden') swiper.autoplay.stop()
      else swiper.autoplay.start()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  const handleWelcomeClick = () => {
    navigate('/services')
  }

  const handleOfferClick = (offer) => {
    const slug = slugify(offer.title || 'offer')
    navigate(`/offers/${slug}`)
  }


  const slideCount = 1 + offers.length

  return (
    <section
      id="home"
      className={`${skipNavOffset ? 'pt-0' : 'pt-16 sm:pt-20'} w-full max-w-full overflow-hidden`}
    >
      <Swiper
        modules={[Autoplay, Pagination, Navigation]}
        loop={slideCount > 1}
        updateOnWindowResize={true}
        observer={true}
        observeParents={true}
        onSwiper={(swiper) => {
          swiperRef.current = swiper
        }}
        autoplay={{
          delay: 5000,
          disableOnInteraction: false,
          pauseOnMouseEnter: true,
        }}
        pagination={{ clickable: true }}
        navigation={true}
        className="heroSwiper"
      >
        {/* Salon offers first, then static welcome */}
        {offers.map((offer) => {
          const imageSrc = resolveMediaUrl(offer.image_url, apiUrl())
          return (
          <SwiperSlide key={offer.id}>
            {/* Same static wash as welcome — applies to every admin banner */}
            <div className={slideFrameClass} style={BANNER_WASH}>
              {imageSrc ? (
              <OptimizedImage
                src={imageSrc}
                alt={offer.title}
                className="w-full h-full object-cover"
                style={BANNER_IMAGE_STYLE}
                loading="eager"
                fetchPriority="high"
                sizes="100vw"
                width={1600}
                height={900}
              />
              ) : null}
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center text-white px-3 sm:px-4 md:px-6">
                  <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl xl:text-6xl font-bold mb-3 sm:mb-4 md:mb-6">
                    {offer.title}
                  </h1>
                  {offer.subtitle ? (
                    <p className="text-sm sm:text-base md:text-lg lg:text-xl mb-4 sm:mb-6 md:mb-8 max-w-2xl mx-auto px-2">
                      {offer.subtitle}
                    </p>
                  ) : null}
                  <button
                    onClick={() => handleOfferClick(offer)}
                    className="brand-btn bg-primary text-white px-5 sm:px-6 md:px-8 py-2.5 sm:py-3 md:py-4 rounded-lg text-sm sm:text-base md:text-lg hover:opacity-90 transition"
                  >
                    {offer.cta_label} <i className="fas fa-tag ml-2"></i>
                  </button>
                </div>
              </div>
            </div>
          </SwiperSlide>
          )
        })}

        <SwiperSlide>
          <div className={slideFrameClass} style={BANNER_WASH}>
            <OptimizedImage
              src={WELCOME_IMAGE}
              alt="Salon Interior"
              className="w-full h-full object-cover"
              style={BANNER_IMAGE_STYLE}
              loading={offers.length > 0 ? 'lazy' : 'eager'}
              fetchPriority={offers.length > 0 ? undefined : 'high'}
              sizes="100vw"
              width={1600}
              height={900}
              decoding={offers.length > 0 ? undefined : 'sync'}
            />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="text-center text-white px-3 sm:px-4 md:px-6">
                <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl xl:text-6xl font-bold mb-3 sm:mb-4 md:mb-6">
                  Welcome to {salonName}
                </h1>
                <p className="text-sm sm:text-base md:text-lg lg:text-xl mb-4 sm:mb-6 md:mb-8 max-w-2xl mx-auto px-2">
                  Experience luxury and relaxation with our premium salon services
                </p>
                <button
                  onClick={handleWelcomeClick}
                  className="brand-btn bg-primary text-white px-5 sm:px-6 md:px-8 py-2.5 sm:py-3 md:py-4 rounded-lg text-sm sm:text-base md:text-lg hover:opacity-90 transition"
                >
                  Book Now <i className="fas fa-arrow-right ml-2"></i>
                </button>
              </div>
            </div>
          </div>
        </SwiperSlide>
      </Swiper>
    </section>
  )
}

export default Hero
