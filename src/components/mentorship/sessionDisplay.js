import { useEffect, useState } from 'react'

export const modeLabels = { video: 'Video call', audio: 'Audio call', text: 'Text chat' }

const campusCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
})
const dateFormat = new Intl.DateTimeFormat(undefined, {
  timeZone: 'Asia/Dhaka', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
})
const calendarDateFormat = new Intl.DateTimeFormat(undefined, {
  timeZone: 'Asia/Dhaka', month: 'short', day: 'numeric', year: 'numeric',
})
const weekdayFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Dhaka', weekday: 'long',
})
const timeFormat = new Intl.DateTimeFormat(undefined, {
  timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit',
})

export const campusDate = (time = Date.now()) => campusCalendar.format(time)

export function sessionDate(date) {
  return dateFormat.format(new Date(`${date}T12:00:00+06:00`))
}

export function fixedDateLabel(date, weeklyDays = []) {
  const day = new Date(`${date}T12:00:00+06:00`)
  return weeklyDays.includes(weekdayFormat.format(day)) ? calendarDateFormat.format(day) : dateFormat.format(day)
}

export function sessionTime(start, end) {
  return timeFormat.formatRange(new Date(start), new Date(end))
}

export function useMentorshipPolling(load, refresh, interval = 4000) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let timer
    async function fetchLatest() {
      try {
        const result = await load()
        if (!active) return
        setData(result)
        setError('')
      } catch (err) {
        if (active) setError(err.message)
      } finally {
        if (active) timer = window.setTimeout(fetchLatest, interval)
      }
    }
    fetchLatest()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [load, refresh, interval])

  return { data, error }
}
