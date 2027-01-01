import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, apiUrl } from '../services/apiClient'
import {
  DEFAULT_BRAND_COLORS,
  applyBrandCssVars,
  resolveBrandColors,
} from '../lib/brandTheme'

const BrandThemeContext = createContext({
  mode: 'default',
  colors: DEFAULT_BRAND_COLORS,
  loading: true,
  refresh: async () => {},
  apiBase: '',
})

export function BrandThemeProvider({ children }) {
  const [mode, setMode] = useState('default')
  const [colors, setColors] = useState(DEFAULT_BRAND_COLORS)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      // Bust browser/proxy cache — theme must stay live after admin Save
      const data = await api.getTheme()
      const next = resolveBrandColors(data)
      const nextMode = data?.mode === 'custom' ? 'custom' : 'default'
      setMode(nextMode)
      setColors(next)
      applyBrandCssVars(next)
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.brandMode = nextMode
        document.documentElement.dataset.brandPrimary = next.primary
      }
    } catch (err) {
      console.warn('[BrandTheme] Failed to load /api/v1/theme from', apiUrl(), err)
      setMode('default')
      setColors(DEFAULT_BRAND_COLORS)
      applyBrandCssVars(DEFAULT_BRAND_COLORS)
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.brandMode = 'default'
        document.documentElement.dataset.brandPrimary = DEFAULT_BRAND_COLORS.primary
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    applyBrandCssVars(DEFAULT_BRAND_COLORS)
    void refresh()

    const onFocus = () => void refresh()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const onThemeChanged = () => void refresh()

    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('brand_theme_changed', onThemeChanged)
    // Poll lightly so LAN admin → web updates without full reload
    const timer = window.setInterval(() => void refresh(), 20000)

    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('brand_theme_changed', onThemeChanged)
      window.clearInterval(timer)
    }
  }, [refresh])

  const value = useMemo(
    () => ({ mode, colors, loading, refresh, apiBase: apiUrl() }),
    [mode, colors, loading, refresh],
  )

  return (
    <BrandThemeContext.Provider value={value}>
      {children}
    </BrandThemeContext.Provider>
  )
}

export function useBrandTheme() {
  return useContext(BrandThemeContext)
}
