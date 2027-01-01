import React, { useState, useEffect } from 'react'
import { resolveMediaUrl } from '../../utils/mediaUrl'
import { apiUrl } from '../../services/apiClient'

const DashboardHeader = ({
  profileData,
  imagePreview,
  uploadingImage,
  activeTab,
  handleImageUpload,
  getInitials,
  profile,
  user,
}) => {
  const rawImageUrl =
    imagePreview ||
    profileData?.profileImageUrl ||
    profile?.profile_image_url ||
    user?.user_metadata?.avatar_url ||
    user?.user_metadata?.picture ||
    null

  const resolvedImageUrl = imagePreview ? imagePreview : resolveMediaUrl(rawImageUrl, apiUrl())
  const [avatarFailed, setAvatarFailed] = useState(false)

  useEffect(() => {
    setAvatarFailed(false)
  }, [resolvedImageUrl])

  return (
    <div className="bg-white rounded-xl shadow-lg p-6 sm:p-8 mb-6">
      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
        <div className="relative group">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden bg-secondary flex items-center justify-center text-white text-2xl sm:text-3xl font-bold border-4 border-white shadow-lg">
            {resolvedImageUrl && !avatarFailed ? (
              <img 
                src={resolvedImageUrl} 
                alt="Profile" 
                className="w-full h-full object-cover"
                onError={() => {
                  setAvatarFailed(true)
                }}
              />
            ) : (
              <span>{getInitials()}</span>
            )}
          </div>
          {activeTab === 'profile' && (
            <label className="absolute inset-0 w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-black bg-opacity-0 group-hover:bg-opacity-50 flex items-center justify-center cursor-pointer transition-all duration-200">
              <div className="opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                <i className="fas fa-camera text-white text-xl sm:text-2xl"></i>
              </div>
              <input
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                disabled={uploadingImage}
                className="hidden"
              />
            </label>
          )}
        </div>
        <div className="flex-1 min-w-0 text-center sm:text-left">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-1 break-words">
            {profileData.firstName} {profileData.lastName}
          </h1>
          <p className="text-gray-600 break-all">{profileData.email}</p>
        </div>
      </div>
    </div>
  )
}

export default DashboardHeader
