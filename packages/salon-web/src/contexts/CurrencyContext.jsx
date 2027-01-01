/**
 * Currency Context
 * Global currency state management using React Context
 * Similar to FreshaApp implementation
 */

import React, { createContext, useContext, useState, useEffect } from 'react'
import { useSalon } from './SalonContext'
import { useSolutionConfig } from './SolutionConfigContext'

const CurrencyContext = createContext()

export const CurrencyProvider = ({ children }) => {
  const [currency, setCurrencyState] = useState('USD') // Default dollar when salon currency missing
  const [loading, setLoading] = useState(true)
  const { selectedSalon, salonReady } = useSalon()
  const { business } = useSolutionConfig()

  useEffect(() => {
    const loadCurrency = async () => {
      try {
        setLoading(true)
        if (business?.currency) {
          setCurrencyState(business.currency)
        } else if (selectedSalon?.currency) {
          setCurrencyState(selectedSalon.currency)
        } else {
          setCurrencyState('USD')
        }
      } catch (error) {
        console.error('Error loading currency:', error)
        setCurrencyState('USD')
      } finally {
        setLoading(false)
      }
    }

    if (salonReady) loadCurrency()
  }, [salonReady, selectedSalon?.currency, business?.currency])

  return (
    <CurrencyContext.Provider value={{ currency, loading }}>
      {children}
    </CurrencyContext.Provider>
  )
}

export const useCurrency = () => {
  const context = useContext(CurrencyContext)
  if (!context) {
    throw new Error('useCurrency must be used within a CurrencyProvider')
  }
  return context
}

export default CurrencyContext

