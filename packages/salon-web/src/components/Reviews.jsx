import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { getReviews } from '../services/reviewService'
import { transformReviews, getProfileAvatarUrl } from '../services/dataTransformer'
import { useAuth } from '../hooks/useAuth'
import { resolveMediaUrl } from '../utils/mediaUrl'
import { apiUrl } from '../services/apiClient'

const PAGE_SIZE = 12
const SPEED_PX_PER_SEC = 42
const CARD_GAP = 24
/** Half of the up/down wave amplitude (even = up, odd = down) */
const STAGGER_Y = 40
/** Prefetch when fewer than this many card-widths remain ahead of the viewport */
const PREFETCH_CARDS = 4
/** Keep at most this many cards in the DOM (trim from the left) */
const MAX_BUFFER_CARDS = 40
/** Auto-scroll marquee only when there are this many unique reviews or more */
const MARQUEE_MIN_REVIEWS = 5

const getCardWidth = () => {
  if (typeof window === 'undefined') return 300
  const w = window.innerWidth
  if (w < 480) return Math.min(260, Math.max(220, w - 48))
  if (w < 768) return 280
  return 300
}

function withInstanceKey(review, instanceId) {
  return {
    ...review,
    _instanceKey: `${review.id}-${instanceId}`,
    // Stable wave index even after left-trim of the marquee buffer
    _staggerDown: instanceId % 2 === 1,
  }
}

const ReviewCard = ({ review, staggerDown = null, cardWidth }) => {
  const imageSrc = resolveMediaUrl(review.image, apiUrl()) || review.image
  const staggerOffset =
    staggerDown == null ? 0 : staggerDown ? STAGGER_Y : -STAGGER_Y
  return (
  <article
    className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-7 shrink-0"
    style={{
      width: cardWidth,
      transform: staggerOffset ? `translateY(${staggerOffset}px)` : undefined,
      boxShadow: '0 12px 40px rgba(15, 23, 42, 0.08), 0 2px 8px rgba(15, 23, 42, 0.04)',
    }}
  >
    <div className="flex items-center mb-4">
      <img
        src={imageSrc}
        alt={review.name}
        className="w-12 h-12 sm:w-16 sm:h-16 rounded-full object-cover mr-4 shrink-0"
        loading="lazy"
        draggable={false}
      />
      <div className="flex-1 min-w-0">
        <h3 className="font-bold text-gray-900 text-base sm:text-lg truncate">
          {review.name}
        </h3>
        <p className="text-sm text-gray-600 truncate">
          {review.professionalName
            ? `Review for ${review.professionalName}`
            : review.service}
        </p>
      </div>
    </div>

    <div className="flex items-center mb-3 flex-wrap gap-y-1">
      <div className="flex text-yellow-400 text-sm sm:text-base">
        {[...Array(5)].map((_, i) => (
          <i
            key={i}
            className={i < review.rating ? 'fas fa-star' : 'far fa-star'}
          />
        ))}
      </div>
      <span className="ml-2 text-xs sm:text-sm text-gray-500">{review.date}</span>
    </div>

    {review.comment && (
      <p className="text-sm sm:text-base text-gray-600 leading-relaxed line-clamp-4">
        &ldquo;{review.comment}&rdquo;
      </p>
    )}
  </article>
  )
}

const Reviews = ({ reviews: initialReviews = [] }) => {
  const { user, profile } = useAuth()
  const viewerRef = useRef({ user, profile })
  viewerRef.current = { user, profile }

  const [items, setItems] = useState(() =>
    (initialReviews || []).map((r, i) => withInstanceKey(r, i))
  )
  const [bootstrapping, setBootstrapping] = useState(
    !(initialReviews && initialReviews.length)
  )
  const [empty, setEmpty] = useState(false)
  const [cardWidth, setCardWidth] = useState(getCardWidth)
  const [reviewTotal, setReviewTotal] = useState(() =>
    (initialReviews || []).length
  )

  const trackRef = useRef(null)
  const viewportRef = useRef(null)
  const offsetXRef = useRef(0)
  const apiOffsetRef = useRef(0)
  const totalCountRef = useRef(0)
  const fetchingRef = useRef(false)
  const instanceCounterRef = useRef((initialReviews || []).length)
  const itemsRef = useRef(items)
  const cardWidthRef = useRef(cardWidth)
  const rafRef = useRef(null)
  const lastTsRef = useRef(0)
  const draggingRef = useRef(false)
  const dragStartXRef = useRef(0)
  const dragOriginOffsetRef = useRef(0)
  const [isDragging, setIsDragging] = useState(false)

  itemsRef.current = items
  cardWidthRef.current = cardWidth

  const uniqueReviewCount = useMemo(() => {
    const ids = new Set((items || []).map((r) => String(r?.id ?? '')).filter(Boolean))
    return ids.size
  }, [items])

  // Prefer API total when known; fall back to unique cards currently loaded
  const marqueeEnabled =
    (reviewTotal > 0 ? reviewTotal : uniqueReviewCount) >= MARQUEE_MIN_REVIEWS

  const stride = () => cardWidthRef.current + CARD_GAP

  useEffect(() => {
    const onResize = () => {
      const next = getCardWidth()
      setCardWidth((prev) => (prev === next ? prev : next))
    }
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const applyOffset = useCallback((x) => {
    const list = itemsRef.current
    const contentWidth = list.length * stride()
    const viewportWidth = viewportRef.current?.clientWidth || 0
    const minX = Math.min(0, viewportWidth - contentWidth)
    const clamped = Math.max(minX, Math.min(0, x))
    offsetXRef.current = clamped
    if (trackRef.current) {
      trackRef.current.style.transform = `translate3d(${clamped}px,0,0)`
    }
  }, [])

  const appendPage = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true

    try {
      let nextOffset = apiOffsetRef.current
      let { data, error, count } = await getReviews(PAGE_SIZE, nextOffset)

      if (error) {
        console.error('Error loading reviews for marquee:', error)
        return
      }

      totalCountRef.current = count || 0
      setReviewTotal(count || 0)

      if (!count) {
        setEmpty(true)
        setItems([])
        return
      }

      // Fewer than 5 unique reviews: never wrap/duplicate into an infinite marquee
      if (!data?.length || nextOffset >= count) {
        if ((count || 0) < MARQUEE_MIN_REVIEWS) {
          return
        }
        nextOffset = 0
        ;({ data, error, count } = await getReviews(PAGE_SIZE, 0))
        if (error) {
          console.error('Error wrapping reviews marquee:', error)
          return
        }
        totalCountRef.current = count || 0
        setReviewTotal(count || 0)
      }

      const transformed = transformReviews(data || [], viewerRef.current)
      if (!transformed.length) return

      const stamped = transformed.map((r) =>
        withInstanceKey(r, instanceCounterRef.current++)
      )

      setItems((prev) => {
        const merged = [...prev, ...stamped]
        const trimCount = Math.max(0, merged.length - MAX_BUFFER_CARDS)
        if (trimCount === 0) return merged

        const removedWidth = trimCount * stride()
        offsetXRef.current += removedWidth
        dragOriginOffsetRef.current += removedWidth
        if (trackRef.current) {
          trackRef.current.style.transform = `translate3d(${offsetXRef.current}px,0,0)`
        }
        return merged.slice(trimCount)
      })

      apiOffsetRef.current = nextOffset + transformed.length
    } catch (err) {
      console.error('Error loading reviews for marquee:', err)
    } finally {
      fetchingRef.current = false
    }
  }, [])

  const initialIds = (initialReviews || []).map((r) => r.id).join(',')

  // When the user updates their profile photo, refresh their own review avatars
  useEffect(() => {
    if (!user?.id) return
    const avatar = resolveMediaUrl(getProfileAvatarUrl(profile, user), apiUrl())
    if (!avatar) return
    setItems((prev) => {
      if (!prev?.length) return prev
      let changed = false
      const next = prev.map((review) => {
        if (String(review.userId) !== String(user.id) || review.image === avatar) return review
        changed = true
        return { ...review, image: avatar }
      })
      return changed ? next : prev
    })
  }, [user?.id, profile?.profile_image_url])

  useEffect(() => {
    offsetXRef.current = 0
    if (trackRef.current) {
      trackRef.current.style.transform = 'translate3d(0,0,0)'
    }

    // Always re-seed when props change (including empty after a branch switch).
    if (initialReviews?.length) {
      const liveAvatar = resolveMediaUrl(getProfileAvatarUrl(profile, user), apiUrl())
      const seeded = initialReviews.map((r) =>
        user?.id && liveAvatar && String(r.userId) === String(user.id)
          ? { ...r, image: liveAvatar }
          : r
      )
      const stamped = seeded.map((r, i) => withInstanceKey(r, i))
      instanceCounterRef.current = stamped.length
      apiOffsetRef.current = stamped.length
      setItems(stamped)
      setBootstrapping(false)
      setEmpty(false)
      getReviews(1, 0).then((res) => {
        if (!res.error) {
          totalCountRef.current = res.count || 0
          setReviewTotal(res.count || stamped.length)
        }
      })
      return
    }

    setBootstrapping(true)
    setItems([])
    setEmpty(false)
    setReviewTotal(0)
    totalCountRef.current = 0
    apiOffsetRef.current = 0
    instanceCounterRef.current = 0
    appendPage().finally(() => setBootstrapping(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialIds, appendPage])

  const maybePrefetch = useCallback(() => {
    if (!marqueeEnabled) return
    const list = itemsRef.current
    if (!list.length || fetchingRef.current) return
    if ((totalCountRef.current || 0) < MARQUEE_MIN_REVIEWS) return

    const contentWidth = list.length * stride()
    const scrolled = -offsetXRef.current
    const viewportWidth = viewportRef.current?.clientWidth || 0
    const remainingAhead = contentWidth - (scrolled + viewportWidth)
    const threshold = PREFETCH_CARDS * stride()

    if (remainingAhead < threshold) {
      appendPage()
    }
  }, [appendPage, marqueeEnabled])

  useEffect(() => {
    if (!marqueeEnabled || items.length === 0) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      // Reset position for static 1–4 review layout
      offsetXRef.current = 0
      if (trackRef.current) {
        trackRef.current.style.transform = 'translate3d(0,0,0)'
      }
      return
    }

    lastTsRef.current = performance.now()

    const tick = (now) => {
      const dt = Math.min((now - lastTsRef.current) / 1000, 0.05)
      lastTsRef.current = now

      if (!draggingRef.current) {
        applyOffset(offsetXRef.current - SPEED_PX_PER_SEC * dt)
        maybePrefetch()
      }

      rafRef.current = requestAnimationFrame(tick)
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [marqueeEnabled, items.length > 0, maybePrefetch, applyOffset])

  // Re-clamp scroll position when card width changes (resize)
  useEffect(() => {
    applyOffset(offsetXRef.current)
  }, [cardWidth, applyOffset])

  const onPointerDown = (e) => {
    if (!marqueeEnabled) return
    if (e.button !== undefined && e.button !== 0) return
    draggingRef.current = true
    setIsDragging(true)
    dragStartXRef.current = e.clientX
    dragOriginOffsetRef.current = offsetXRef.current
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const onPointerMove = (e) => {
    if (!draggingRef.current) return
    const delta = e.clientX - dragStartXRef.current
    applyOffset(dragOriginOffsetRef.current + delta)
    maybePrefetch()
  }

  const endDrag = (e) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    setIsDragging(false)
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    } catch {
      /* already released */
    }
  }

  return (
    <section
      id="reviews"
      className="py-12 sm:py-16 lg:py-20 bg-[var(--page-bg,#F5F8FF)] overflow-hidden w-full"
    >
      {/* Title stays centered; marquee is full-bleed edge-to-edge */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center mb-8 sm:mb-12">
        <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-gray-900 mb-3 sm:mb-4">
          What Our Clients Say
        </h2>
        <p className="text-base sm:text-lg text-gray-600 max-w-2xl mx-auto">
          Read testimonials from our satisfied customers
        </p>
      </div>

      {bootstrapping ? (
        <div className="flex justify-center py-16 text-gray-500 gap-2 items-center px-4">
          <i className="fas fa-spinner fa-spin" />
          Loading reviews...
        </div>
      ) : empty || items.length === 0 ? (
        <div className="text-center py-16 px-4">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-yellow-100 mb-4">
            <i className="fas fa-star text-3xl text-yellow-600" />
          </div>
          <h3 className="text-xl font-semibold text-gray-900 mb-2">
            No Reviews Yet
          </h3>
          <p className="text-gray-600 max-w-md mx-auto">
            Be the first to share your experience! Reviews will appear here
            once customers start sharing their feedback.
          </p>
        </div>
      ) : (
        <div
          ref={viewportRef}
          className={`w-full select-none ${
            marqueeEnabled
              ? `overflow-hidden ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`
              : 'overflow-x-auto'
          }`}
          style={{
            touchAction: marqueeEnabled ? 'pan-y' : 'pan-x',
            // Room for up/down wave on both static (1–4) and marquee (5+)
            paddingTop: STAGGER_Y + 12,
            paddingBottom: STAGGER_Y + 20,
          }}
          aria-label={
            marqueeEnabled
              ? 'Customer reviews — drag left or right, or watch auto-scroll'
              : 'Customer reviews'
          }
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={(e) => {
            if (draggingRef.current) endDrag(e)
          }}
        >
          <div
            ref={trackRef}
            className={`flex flex-nowrap items-start ${
              marqueeEnabled
                ? 'will-change-transform pl-4 sm:pl-6 lg:pl-8'
                : 'justify-center w-max min-w-full px-4 sm:px-6 lg:px-8'
            }`}
            style={{
              transform: 'translate3d(0,0,0)',
              gap: CARD_GAP,
            }}
          >
            {(marqueeEnabled
              ? items
              : items.filter(
                  (r, i, arr) =>
                    arr.findIndex((x) => String(x.id) === String(r.id)) === i,
                )
            ).map((review, index) => (
              <ReviewCard
                key={review._instanceKey}
                review={review}
                staggerDown={
                  marqueeEnabled
                    ? !!review._staggerDown
                    : index % 2 === 1
                }
                cardWidth={cardWidth}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export default Reviews
