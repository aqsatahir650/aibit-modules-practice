import React, { useState, useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getUserSupportRequests, formatSupportDate, getStatusColor } from '../../services/supportService'
import { useSalon } from '../../contexts/SalonContext'
import SupportModal from '../SupportModal'

/** Session cache so revisiting Support Log is instant */
let supportLogCache = {
  salonId: null,
  requests: null,
  fetchedAt: 0,
}

const CACHE_TTL_MS = 60_000

const SupportLog = ({ isActive = true }) => {
  const { salonId } = useSalon()
  const location = useLocation()
  const navigate = useNavigate()
  const hasCache =
    supportLogCache.requests &&
    supportLogCache.salonId === (salonId || null)

  const [supportRequests, setSupportRequests] = useState(
    () => (hasCache ? supportLogCache.requests : [])
  )
  const [loading, setLoading] = useState(() => !hasCache)
  const [refreshing, setRefreshing] = useState(false)
  const [showSupportModal, setShowSupportModal] = useState(false)
  const loadedOnceRef = useRef(!!hasCache)

  const loadSupportRequests = async ({ force = false, soft = false } = {}) => {
    const cacheKey = salonId || null
    const cacheFresh =
      supportLogCache.requests &&
      supportLogCache.salonId === cacheKey &&
      Date.now() - supportLogCache.fetchedAt < CACHE_TTL_MS

    if (!force && cacheFresh) {
      setSupportRequests(supportLogCache.requests)
      setLoading(false)
      return
    }

    try {
      if (soft || supportLogCache.requests) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }

      const requests = await getUserSupportRequests()
      supportLogCache = {
        salonId: cacheKey,
        requests,
        fetchedAt: Date.now(),
      }
      setSupportRequests(requests)
      loadedOnceRef.current = true
    } catch (error) {
      console.error('Error loading support requests:', error)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    // First mount / salon change: use cache if present, otherwise fetch
    void loadSupportRequests({ soft: loadedOnceRef.current })
  }, [salonId])

  // Open compose modal when arriving from dropdown/mobile Support link
  useEffect(() => {
    if (!isActive) return
    const params = new URLSearchParams(location.search)
    if (params.get('compose') === '1') {
      setShowSupportModal(true)
      params.delete('compose')
      const next = params.toString()
      navigate(`/dashboard${next ? `?${next}` : '?tab=support'}`, { replace: true })
    }
  }, [location.search, navigate, isActive])

  const handleRefresh = () => {
    void loadSupportRequests({ force: true })
  }

  const getStatusBadge = (status) => {
    const color = getStatusColor(status)
    const statusText = status?.replace('_', ' ') || 'Unknown'
    
    return (
      <span
        className="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold"
        style={{
          backgroundColor: `${color}20`,
          color: color,
          border: `1px solid ${color}`,
        }}
      >
        <span
          className="w-2 h-2 rounded-full mr-2"
          style={{ backgroundColor: color }}
        />
        {statusText.charAt(0).toUpperCase() + statusText.slice(1)}
      </span>
    )
  }

  if (loading) {
    return (
      <div className="p-6 sm:p-8">
        <div className="flex items-center justify-center py-12">
          <div className="text-center">
            <i className="fas fa-spinner fa-spin text-3xl text-primary mb-4"></i>
            <p className="text-gray-600">Loading support requests...</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Support Log</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="px-4 py-2 text-sm font-medium text-primary hover:text-primary-dark transition disabled:opacity-50"
          >
            <i className={`fas fa-sync-alt ${refreshing ? 'fa-spin' : ''} mr-2`}></i>
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowSupportModal(true)}
            className="inline-flex items-center gap-2 bg-secondary text-white px-4 py-2 rounded-lg hover:bg-gray-800 transition text-sm font-semibold"
          >
            <i className="fas fa-headset" />
            New Support Request
          </button>
        </div>
      </div>

      {supportRequests.length === 0 ? (
        <div className="text-center py-16">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-gray-100 mb-4">
            <i className="fas fa-file-alt text-3xl text-gray-400"></i>
          </div>
          <h3 className="text-xl font-semibold text-gray-900 mb-2">No Support Requests</h3>
          <p className="text-gray-600 max-w-md mx-auto mb-6">
            You haven&apos;t submitted any support requests yet.
          </p>
          <button
            type="button"
            onClick={() => setShowSupportModal(true)}
            className="bg-secondary text-white px-6 py-3 rounded-lg hover:bg-gray-800 transition font-semibold"
          >
            Submit a Request
          </button>
        </div>
      ) : (
        <>
          <div className="bg-gray-50 rounded-xl p-6 mb-6 text-center">
            <p className="text-sm text-gray-600 mb-2">Total Requests</p>
            <p className="text-4xl font-bold text-gray-900">{supportRequests.length}</p>
          </div>

          <div className="space-y-4">
            {supportRequests.map((request) => (
              <div
                key={request.id}
                className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm hover:shadow-md transition"
              >
                <div className="flex items-center justify-between mb-4">
                  <span className="text-sm text-gray-600">
                    {formatSupportDate(request.created_at)}
                  </span>
                  {getStatusBadge(request.status)}
                </div>

                <div className="mb-3">
                  {request.reference_id && (
                    <p className="text-xs font-mono text-gray-700 mb-1">
                      Support ID: <span className="font-semibold">{request.reference_id}</span>
                    </p>
                  )}
                  {request.note ? (
                    <p className="text-gray-900 leading-relaxed">
                      <span className="font-semibold">Note/Message: </span>
                      {request.note.replace(/^(message\/note|Message \/ Note|note\/message|Note\/Message|message|Message|note|Note):\s*/i, '').trim() || request.note}
                    </p>
                  ) : (
                    <p className="text-gray-500 italic leading-relaxed">No message provided</p>
                  )}
                  
                  {request.admin_comment && (
                    <div className="mt-4 p-4 bg-blue-50 rounded-lg border-l-4 border-blue-500">
                      <p className="text-sm font-semibold text-blue-600 mb-2">Reply by admin:</p>
                      <p className="text-gray-900 leading-relaxed">{request.admin_comment}</p>
                    </div>
                  )}
                </div>

                {request.updated_at && (() => {
                  const createdTime = new Date(request.created_at).getTime();
                  const updatedTime = new Date(request.updated_at).getTime();
                  const diffMinutes = (updatedTime - createdTime) / (1000 * 60);
                  if (diffMinutes >= 5) {
                    return (
                      <p className="text-xs text-gray-500 italic">
                        Updated {formatSupportDate(request.updated_at)}
                      </p>
                    );
                  }
                  return null;
                })()}
              </div>
            ))}
          </div>
        </>
      )}

      <SupportModal
        open={showSupportModal}
        onClose={() => setShowSupportModal(false)}
        onSubmitted={() => loadSupportRequests({ force: true })}
      />
    </div>
  )
}

export default SupportLog
