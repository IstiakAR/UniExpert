import { api } from './api'

const LABELS = {
  post: 'this post',
  comment: 'this reply',
  user: 'this person',
  group: 'this group',
  question: 'this question',
}

// Ask for a reason and file the report. Resolves to a message to show the
// user, or null when they cancelled.
export async function promptReport(targetType, targetId) {
  const reason = window.prompt(
    `Why are you reporting ${LABELS[targetType] || 'this'}? (e.g. spam, harassment, off-topic)`,
  )
  if (reason === null) return null
  if (reason.trim().length < 4) return 'Please give a short reason (at least 4 characters).'
  try {
    await api.reportContent(targetType, targetId, reason.trim())
    return 'Report submitted to moderators.'
  } catch (err) {
    return err.message
  }
}
