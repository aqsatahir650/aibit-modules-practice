import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'

import { API_URL } from '../config/apiUrl'
const SolutionConfigContext = createContext(null)

const REQUIRED_FEATURES = new Set([
  'salon.runtime',
  'salon.auth.customer',
  'salon.auth.admin',
  'salon.branch.core',
  'salon.catalog',
  'salon.professionals',
  'salon.booking',
  'salon.payments.cash',
  'salon.policies',
])

const FALLBACK = {
  business: {
    businessName: 'Salon',
    websiteTitle: 'Salon - Book Your Perfect Experience',
    branchMode: 'multi',
    currency: 'USD',
    timezone: 'UTC',
  },
  features: {},
  providers: {},
}

function featureEnabled(config, ready, featureId) {
  const state = config.features?.[featureId]
  if (!state) {
    if (!ready) return true
    return REQUIRED_FEATURES.has(featureId)
  }
  return state.enabled !== false
}

function featureAvailable(config, ready, featureId) {
  const state = config.features?.[featureId]
  if (!state) {
    if (!ready) return false
    return REQUIRED_FEATURES.has(featureId)
  }
  return state.available !== false
}

export function SolutionConfigProvider({ children }) {
  const [config, setConfig] = useState(FALLBACK)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let mounted = true
    fetch(`${API_URL}/api/v1/solution/config`)
      .then((res) => res.json())
      .then((payload) => {
        if (!mounted) return
        if (payload?.data) setConfig(payload.data)
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setReady(true)
      })
    return () => {
      mounted = false
    }
  }, [])

  const value = useMemo(() => {
    const isEnabled = (featureId) => featureEnabled(config, ready, featureId)
    const isAvailable = (featureId) => featureAvailable(config, ready, featureId)
    return { config, ready, isEnabled, isAvailable, business: config.business || FALLBACK.business }
  }, [config, ready])

  return <SolutionConfigContext.Provider value={value}>{children}</SolutionConfigContext.Provider>
}

export function useSolutionConfig() {
  return useContext(SolutionConfigContext) || {
    config: FALLBACK,
    ready: true,
    isEnabled: (featureId) => REQUIRED_FEATURES.has(featureId),
    isAvailable: (featureId) => REQUIRED_FEATURES.has(featureId),
    business: FALLBACK.business,
  }
}
