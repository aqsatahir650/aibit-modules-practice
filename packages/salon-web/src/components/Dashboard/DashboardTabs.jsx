import React from 'react'

const DashboardTabs = ({ activeTab, setActiveTab }) => {
  return (
    <div className="border-b overflow-hidden">
      <div className="flex overflow-x-auto [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
        <button
          onClick={() => setActiveTab('profile')}
          className={`flex-shrink-0 px-4 sm:px-6 py-4 font-semibold transition whitespace-nowrap ${
            activeTab === 'profile'
              ? 'brand-tab-active text-primary border-b-2 border-primary'
              : 'text-gray-600 hover:text-primary'
          }`}
        >
          <i className="fas fa-user mr-2"></i>Profile
        </button>
        <button
          onClick={() => setActiveTab('support')}
          className={`flex-shrink-0 px-4 sm:px-6 py-4 font-semibold transition whitespace-nowrap ${
            activeTab === 'support'
              ? 'brand-tab-active text-primary border-b-2 border-primary'
              : 'text-gray-600 hover:text-primary'
          }`}
        >
          <i className="fas fa-file-alt mr-2"></i>Support Log
        </button>
        <button
          onClick={() => setActiveTab('settings')}
          className={`flex-shrink-0 px-4 sm:px-6 py-4 font-semibold transition whitespace-nowrap ${
            activeTab === 'settings'
              ? 'brand-tab-active text-primary border-b-2 border-primary'
              : 'text-gray-600 hover:text-primary'
          }`}
        >
          <i className="fas fa-cog mr-2"></i>Settings
        </button>
      </div>
    </div>
  )
}

export default DashboardTabs
