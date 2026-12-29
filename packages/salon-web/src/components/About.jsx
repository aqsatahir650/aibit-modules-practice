import React, { useMemo } from 'react'
import * as LucideIcons from 'lucide-react'
// Import commonly used icons directly to ensure they're available
import {
  Accessibility,
  Wifi,
  ParkingCircle,
  Coffee,
  Wind,
  Calendar,
  Bike,
  CheckCircle2
} from 'lucide-react'

const About = ({ salon }) => {
  // Admin/DB only — never invent marketing copy or hours
  const salonName = salon?.name || ''
  const salonDescription = (typeof salon?.description === 'string' ? salon.description.trim().slice(0, 1000) : '') || ''
  // Helper to parse JSON string if businessHours or additionalInfo is passed as raw string
  const parseJsonObject = (val) => {
    if (!val) return {}
    if (typeof val === 'object' && !Array.isArray(val)) return val
    if (typeof val === 'string') {
      try {
        let parsed = JSON.parse(val)
        if (typeof parsed === 'string') parsed = JSON.parse(parsed)
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      } catch {
        return {}
      }
    }
    return {}
  }

  const rawBusinessHours = parseJsonObject(salon?.businessHours || salon?.business_hours)
  const additionalInfo = parseJsonObject(salon?.additionalInfo || salon?.additional_info)
  
  // Only show hours from admin/DB
  const displayHours = Object.keys(rawBusinessHours).length > 0 ? rawBusinessHours : {}
  
  // Function to get the priority of a day string for sorting
  const getDayPriority = (dayString) => {
    const dayOrder = {
      'mon': 1, 'monday': 1,
      'tue': 2, 'tuesday': 2,
      'wed': 3, 'wednesday': 3,
      'thu': 4, 'thursday': 4,
      'fri': 5, 'friday': 5,
      'sat': 6, 'saturday': 6,
      'sun': 7, 'sunday': 7
    }
    
    // Convert to lowercase and get first word (handles "Monday - Friday" or "Monday")
    const firstDay = String(dayString || '').toLowerCase().split(/[\s-]+/)[0]
    return dayOrder[firstDay] || 999 // Put unknown entries at the end
  }
  
  // Sort business hours by day order
  const sortedHours = Object.entries(displayHours).sort((a, b) => {
    return getDayPriority(a[0]) - getDayPriority(b[0])
  })

  // Format day labels so short keys or lowercase labels look great (e.g. "fri" → "Friday", "monday - friday" → "Monday - Friday")
  const formatDayLabel = (dayString) => {
    if (dayString == null || dayString === '') return ''
    const shortToFull = {
      mon: 'Monday',
      tue: 'Tuesday',
      wed: 'Wednesday',
      thu: 'Thursday',
      fri: 'Friday',
      sat: 'Saturday',
      sun: 'Sunday',
      0: 'Sunday',
      1: 'Monday',
      2: 'Tuesday',
      3: 'Wednesday',
      4: 'Thursday',
      5: 'Friday',
      6: 'Saturday',
    }
    const raw = String(dayString).trim()
    const lower = raw.toLowerCase()
    if (shortToFull[lower]) return shortToFull[lower]
    if (shortToFull[raw]) return shortToFull[raw]

    return raw
      .split('-')
      .map(part => part.trim())
      .map(part => {
        if (!part) return ''
        const pLower = part.toLowerCase()
        if (shortToFull[pLower]) return shortToFull[pLower]
        return part.charAt(0).toUpperCase() + part.slice(1)
      })
      .join(' - ')
  }

  // Format hours values (handles string "9:00 AM - 8:00 PM" or object { open: "09:00", close: "19:00" })
  const formatTimeSlot = (timeStr) => {
    if (!timeStr) return ''
    if (timeStr.includes('AM') || timeStr.includes('PM')) return timeStr
    const parts = timeStr.split(':')
    const h = parseInt(parts[0], 10)
    if (isNaN(h)) return timeStr
    const m = parts[1] || '00'
    const period = h >= 12 ? 'PM' : 'AM'
    const h12 = h % 12 === 0 ? 12 : h % 12
    return `${h12}:${m} ${period}`
  }

  const formatHoursValue = (hours) => {
    if (!hours) return 'Closed'
    if (typeof hours === 'string') return hours
    if (typeof hours === 'object') {
      const open = hours.open || hours.start || hours.start_time || hours.from
      const close = hours.close || hours.end || hours.end_time || hours.to
      if (!open || !close) return 'Closed'
      return `${formatTimeSlot(open)} - ${formatTimeSlot(close)}`
    }
    return String(hours)
  }
  
  // Direct icon map for common icons (faster lookup)
  const directIconMap = {
    Accessibility,
    Wifi,
    ParkingCircle,
    Coffee,
    Wind,
    Calendar,
    Bike,
    CheckCircle2
  }

  // Dynamic icon resolver - gets any icon from lucide-react by name
  const getIconComponent = useMemo(() => {
    const iconLookupMap = {}
    Object.keys(LucideIcons).forEach(key => {
      if (typeof LucideIcons[key] === 'function') {
        const lowerKey = key.toLowerCase()
        if (!iconLookupMap[lowerKey]) {
          iconLookupMap[lowerKey] = key
        }
      }
    })
    
    return (iconName) => {
      if (!iconName || typeof iconName !== 'string') {
        return CheckCircle2
      }
      
      const cleanIconName = iconName.trim()
      const cleanLower = cleanIconName.toLowerCase()
      
      if (directIconMap[cleanIconName]) {
        return directIconMap[cleanIconName]
      }
      
      const directMapKey = Object.keys(directIconMap).find(k => k.toLowerCase() === cleanLower)
      if (directMapKey) {
        return directIconMap[directMapKey]
      }
      
      let IconComponent = LucideIcons[cleanIconName]
      if (IconComponent && typeof IconComponent === 'function') {
        return IconComponent
      }
      
      const namespaceKey = iconLookupMap[cleanLower]
      if (namespaceKey) {
        IconComponent = LucideIcons[namespaceKey]
        if (IconComponent && typeof IconComponent === 'function') {
          return IconComponent
        }
      }
      
      return CheckCircle2
    }
  }, [])

  // Function to map text to Lucide icon key
  const getIconForText = (text) => {
    const textLower = String(text || '').toLowerCase()
    if (textLower.includes('wifi')) return 'Wifi'
    if (textLower.includes('parking')) return 'ParkingCircle'
    if (textLower.includes('wheelchair') || textLower.includes('accessible')) return 'Accessibility'
    if (textLower.includes('coffee') || textLower.includes('refreshment')) return 'Coffee'
    if (textLower.includes('wind') || textLower.includes('air') || textLower.includes('breeze')) return 'Wind'
    if (textLower.includes('calendar') || textLower.includes('appointment') || textLower.includes('booking')) return 'Calendar'
    return 'Default'
  }

  // Default amenities if not in database
  const defaultAmenities = []
  
  // Helper to format amenity labels from keys (e.g. "free_parking" → "Free parking")
  const formatAmenityLabel = (key) => {
    if (!key || typeof key !== 'string') return ''
    // Replace underscores with spaces, split camelCase, then capitalize first letter
    const withSpaces = key
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
    return withSpaces
      .split(' ')
      .filter(Boolean)
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  }
  
  // Parse and normalize amenities from various formats
  const parseAmenities = () => {
    // Format 1: { amenities: [{icon, title}, ...] } or { amenities: ["Free WiFi", "Parking"] }
    if (additionalInfo.amenities) {
      // 1a) amenities is already an array
      if (Array.isArray(additionalInfo.amenities)) {
        // If it's an array of strings: ["Free WiFi", "Parking"]
        if (additionalInfo.amenities.length > 0 && typeof additionalInfo.amenities[0] === 'string') {
        return additionalInfo.amenities.map(text => ({
          icon: getIconForText(text),
          label: text
        }))
        }

        // If it's an array of objects from admin: [{ id, icon, order, title }, ...]
        if (additionalInfo.amenities.length > 0 && typeof additionalInfo.amenities[0] === 'object') {
          return additionalInfo.amenities
            // Preserve admin-defined order if present
            .slice()
            .sort((a, b) => (a.order || 0) - (b.order || 0))
            .map((item, idx) => {
              const rawIcon = item.icon || ''
              const hasTitle = typeof item.title === 'string' && item.title.trim().length > 0
              const hasLabel = typeof item.label === 'string' && item.label.trim().length > 0
              const label = hasTitle
                ? item.title.trim()
                : hasLabel
                  ? item.label.trim()
                  : formatAmenityLabel(rawIcon)

              // Use dynamic icon resolver to get any Lucide icon by name
              // This allows admin to use any icon from lucide-react
              const iconKey = rawIcon || 'Default'

              return {
                id: item.id || `amenity-${idx}`, // Preserve ID for React key
                icon: iconKey,
                label
              }
            })
        }
      }

      // 1b) amenities is an object of flags/strings: { free_parking: true, wifi: true }
      if (!Array.isArray(additionalInfo.amenities) && typeof additionalInfo.amenities === 'object') {
        const entries = Object.entries(additionalInfo.amenities)
          .filter(([key, value]) => {
            if (typeof value === 'boolean') return value === true
            if (typeof value === 'string') return value.trim().length > 0
            return false
          })
          .map(([key, value]) => {
            const label = typeof value === 'string' && value.trim().length > 0
              ? value.trim()
              : formatAmenityLabel(key)
            return {
              icon: getIconForText(label),
              label
            }
          })

        if (entries.length > 0) {
          return entries
        }
      }
    }
    
    // Format 2: Direct array of strings in additional_info
    if (Array.isArray(additionalInfo) && additionalInfo.length > 0) {
      return additionalInfo.map(text => ({
        icon: getIconForText(text),
        label: text
      }))
    }
    
    // Format 3: Check if additional_info itself is an array of strings at root level
    if (Object.keys(additionalInfo).length > 0 && !additionalInfo.amenities) {
      // Check if additionalInfo has numeric keys (it's actually an array)
      const keys = Object.keys(additionalInfo)
      if (keys.every(key => !isNaN(key))) {
        return Object.values(additionalInfo).map(text => ({
          icon: getIconForText(text),
          label: text
        }))
      }
    }

    // Format 4: additional_info as an object of boolean flags or descriptive strings, e.g.
    // { free_parking: true, wifi: true, private_rooms: \"Private rooms available\" }
    if (additionalInfo && typeof additionalInfo === 'object' && Object.keys(additionalInfo).length > 0) {
      const entries = Object.entries(additionalInfo)
        .filter(([key, value]) => {
          if (typeof value === 'boolean') return value === true
          if (typeof value === 'string') return value.trim().length > 0
          return false
        })
        .map(([key, value]) => {
          const label = typeof value === 'string' && value.trim().length > 0
            ? value.trim()
            : formatAmenityLabel(key)
          return {
            icon: getIconForText(label),
            label
          }
        })

      if (entries.length > 0) {
        return entries
      }
    }
    
    // Default fallback
    return defaultAmenities
  }
  
  const displayAmenities = parseAmenities()
  
  return (
    <section id="about" className="py-12 sm:py-16 lg:py-20 bg-white px-3 sm:px-4 md:px-6 lg:px-8 w-full max-w-full overflow-x-hidden">
      <div className="max-w-6xl xl:max-w-7xl mx-auto w-full">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center">
          <div className="min-w-0">
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-gray-900 mb-4 sm:mb-6">
              About {salonName}
            </h2>
            <div className="text-base sm:text-lg text-gray-600 mb-6 sm:mb-8 text-justify whitespace-pre-line">
              {salonDescription}
            </div>
            
            {/* Business Hours — only when admin configured hours in DB */}
            {sortedHours.length > 0 && (
            <div className="bg-white rounded-xl p-4 sm:p-6 shadow-lg mb-6 sm:mb-8">
              <h3 className="text-xl sm:text-2xl font-bold text-gray-900 mb-4">
                Business Hours
              </h3>
              <div className="space-y-2 sm:space-y-3">
                {sortedHours.map(([day, hours]) => (
                  <div key={day} className="flex justify-between gap-3 text-sm sm:text-base">
                    <span className="text-gray-600 shrink-0">{formatDayLabel(day)}</span>
                    <span className="font-semibold text-right min-w-0">{formatHoursValue(hours)}</span>
                </div>
                ))}
              </div>
            </div>
            )}
            
            {/* Amenities / Additional Info */}
            {displayAmenities && displayAmenities.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                {displayAmenities.map((amenity, index) => {
                  // Use dynamic icon resolver to get the icon component
                  // This supports any Lucide icon name from the database
                  const IconComponent = getIconComponent(amenity.icon)
                  // Use amenity ID if available, otherwise fallback to index
                  const amenityKey = amenity.id || `amenity-${index}`
                  return (
                  <div key={amenityKey} className="flex items-center bg-white p-3 sm:p-4 rounded-lg shadow min-w-0">
                      <IconComponent className="text-primary w-5 h-5 sm:w-6 sm:h-6 mr-2 sm:mr-3 shrink-0" />
                    <span className="text-sm sm:text-base font-medium min-w-0 leading-snug">{amenity.label}</span>
              </div>
                  )
                })}
              </div>
            )}
          </div>
          
          <div className="grid grid-cols-2 gap-2 sm:gap-4 min-w-0">
            <img 
              src="https://images.unsplash.com/photo-1562322140-8baeececf3df?w=600&h=800&fit=crop" 
              alt="Salon" 
              className="rounded-xl shadow-lg w-full h-40 sm:h-64 lg:h-80 object-cover"
              loading="lazy"
            />
            <img 
              src="https://images.unsplash.com/photo-1633681926022-84c23e8cb2d6?w=600&h=800&fit=crop" 
              alt="Salon" 
              className="rounded-xl shadow-lg w-full h-40 sm:h-64 lg:h-80 object-cover mt-4 sm:mt-8"
              loading="lazy"
            />
            <img 
              src="https://images.unsplash.com/photo-1519415510236-718bdfcd89c8?w=600&h=800&fit=crop" 
              alt="Salon" 
              className="rounded-xl shadow-lg w-full h-40 sm:h-64 lg:h-80 object-cover -mt-4 sm:-mt-8"
              loading="lazy"
            />
            <img 
              src="https://images.unsplash.com/photo-1521590832167-7bcbfaa6381f?w=600&h=800&fit=crop" 
              alt="Salon" 
              className="rounded-xl shadow-lg w-full h-40 sm:h-64 lg:h-80 object-cover"
              loading="lazy"
            />
          </div>
        </div>
      </div>
    </section>
  )
}

export default About

