import React, { useEffect, useState } from 'react'

const toDateKey = (date) => {
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return null
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const Calendar = ({ selectedDate, onDateSelect, minDate, maxDate, disabledDates = [] }) => {
  const today = new Date()
  const [currentMonth, setCurrentMonth] = useState(() => {
    if (selectedDate) {
      const date = new Date(selectedDate)
      return new Date(date.getFullYear(), date.getMonth(), 1)
    }
    if (minDate) {
      const date = new Date(minDate)
      return new Date(date.getFullYear(), date.getMonth(), 1)
    }
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })

  // Keep the visible month aligned when minDate jumps (e.g. Day 2 after Day 1 is set)
  useEffect(() => {
    if (!minDate) return
    const min = new Date(minDate)
    if (Number.isNaN(min.getTime())) return
    const monthStart = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1)
    const minMonth = new Date(min.getFullYear(), min.getMonth(), 1)
    if (monthStart < minMonth) {
      setCurrentMonth(minMonth)
    }
  }, [minDate]) // eslint-disable-line react-hooks/exhaustive-deps

  const minDateObj = minDate ? new Date(minDate) : today
  const maxDateObj = maxDate ? new Date(maxDate) : null
  const selectedDateObj = selectedDate ? new Date(selectedDate) : null
  const disabledSet = new Set(
    (disabledDates || [])
      .map((d) => toDateKey(d))
      .filter(Boolean)
  )

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

  const getDaysInMonth = (date) => {
    return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  }

  const getFirstDayOfMonth = (date) => {
    return new Date(date.getFullYear(), date.getMonth(), 1).getDay()
  }

  const isDateDisabled = (date) => {
    const dateObj = new Date(date)
    dateObj.setHours(0, 0, 0, 0)
    const min = new Date(minDateObj)
    min.setHours(0, 0, 0, 0)
    if (dateObj < min) return true
    if (maxDateObj) {
      const max = new Date(maxDateObj)
      max.setHours(0, 0, 0, 0)
      if (dateObj > max) return true
    }
    const key = toDateKey(dateObj)
    return !!(key && disabledSet.has(key))
  }

  const isDateTakenByOtherDay = (date) => {
    const key = toDateKey(date)
    return !!(key && disabledSet.has(key))
  }

  const isDateSelected = (date) => {
    if (!selectedDateObj) return false
    const dateObj = new Date(date)
    dateObj.setHours(0, 0, 0, 0)
    const selected = new Date(selectedDateObj)
    selected.setHours(0, 0, 0, 0)
    return dateObj.getTime() === selected.getTime()
  }

  const isToday = (date) => {
    const dateObj = new Date(date)
    dateObj.setHours(0, 0, 0, 0)
    const todayObj = new Date(today)
    todayObj.setHours(0, 0, 0, 0)
    return dateObj.getTime() === todayObj.getTime()
  }

  const handleDateClick = (day) => {
    const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day)
    if (!isDateDisabled(date)) {
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const dayStr = String(day).padStart(2, '0')
      onDateSelect(`${year}-${month}-${dayStr}`)
    }
  }

  const goToPreviousMonth = () => {
    const prev = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1)
    const minMonth = new Date(minDateObj.getFullYear(), minDateObj.getMonth(), 1)
    if (prev < minMonth) return
    setCurrentMonth(prev)
  }

  const goToNextMonth = () => {
    const next = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1)
    if (maxDateObj) {
      const maxMonth = new Date(maxDateObj.getFullYear(), maxDateObj.getMonth(), 1)
      if (next > maxMonth) return
    }
    setCurrentMonth(next)
  }

  const daysInMonth = getDaysInMonth(currentMonth)
  const firstDay = getFirstDayOfMonth(currentMonth)
  const days = []

  for (let i = 0; i < firstDay; i++) {
    days.push(null)
  }

  for (let day = 1; day <= daysInMonth; day++) {
    days.push(day)
  }

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-2">
      <div className="flex items-center justify-between mb-2">
        <button
          onClick={goToPreviousMonth}
          className="p-1.5 hover:bg-gray-100 rounded-lg transition"
          type="button"
        >
          <i className="fas fa-chevron-left text-gray-600 text-sm"></i>
        </button>
        <h3 className="text-base font-bold text-gray-900">
          {monthNames[currentMonth.getMonth()]} {currentMonth.getFullYear()}
        </h3>
        <button
          onClick={goToNextMonth}
          className="p-1.5 hover:bg-gray-100 rounded-lg transition"
          type="button"
        >
          <i className="fas fa-chevron-right text-gray-600 text-sm"></i>
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 mb-1">
        {dayNames.map((day) => (
          <div
            key={day}
            className="text-center text-[10px] font-semibold text-gray-500 py-1"
          >
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {days.map((day, index) => {
          if (day === null) {
            return <div key={`empty-${index}`} className="h-8"></div>
          }

          const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day)
          const disabled = isDateDisabled(date)
          const taken = isDateTakenByOtherDay(date)
          const selected = isDateSelected(date)
          const isTodayDate = isToday(date)

          return (
            <button
              key={day}
              onClick={() => handleDateClick(day)}
              disabled={disabled}
              title={
                taken
                  ? 'This date is already used for another day of the deal'
                  : disabled
                    ? 'Dates must stay in order across deal days'
                    : undefined
              }
              className={`
                h-8 w-full rounded-lg text-xs font-medium transition
                ${disabled
                  ? taken
                    ? 'text-red-300 bg-red-50 cursor-not-allowed'
                    : 'text-gray-300 cursor-not-allowed'
                  : selected
                    ? 'bg-primary text-white shadow-sm font-bold'
                    : isTodayDate
                      ? 'bg-primary/10 text-primary border border-primary/40 font-semibold'
                      : 'text-gray-700 hover:bg-gray-100'
                }
              `}
              type="button"
            >
              {day}
            </button>
          )
        })}
      </div>

      {/* Always reserve footer height so selecting a date doesn't resize the modal */}
      <div className="mt-2 pt-2 border-t border-gray-200 min-h-[2.25rem]">
        {selectedDate ? (
          <p className="text-xs text-gray-600">
            Selected: <span className="font-semibold text-gray-900">
              {selectedDateObj.toLocaleDateString('en-US', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </span>
          </p>
        ) : (
          <p className="text-xs text-gray-400">Select a date</p>
        )}
      </div>
    </div>
  )
}

export default Calendar
