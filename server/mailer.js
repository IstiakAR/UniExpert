import nodemailer from 'nodemailer'

let cachedTransporter = null

function getSmtpConfig() {
  const user = (process.env.SMTP_USER || '').trim()
  const pass = (process.env.SMTP_PASS || '').trim()
  const from = (process.env.SMTP_FROM || user || 'no-reply@uniexpert.local').trim()
  return { user, pass, from }
}

function getTransporter() {
  const { user, pass } = getSmtpConfig()
  if (!user || !pass) return null

  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass },
    })
  }
  return cachedTransporter
}

/**
 * Send a 6-digit OTP email via Gmail SMTP (Nodemailer).
 * Falls back to console logging when SMTP_USER/SMTP_PASS are not configured.
 */
export async function sendOtpEmail({ to, code, purpose }) {
  const { from } = getSmtpConfig()
  const transporter = getTransporter()

  const copy = {
    forgot_password: {
      subject: 'UniExpert — Password Reset Code',
      lead: 'Use the code below to reset your password:',
      tail: 'If you did not request this, please ignore this email.',
    },
    change_email: {
      subject: 'UniExpert — Confirm Your New Email',
      lead: 'Use the code below to make this your UniExpert sign-in email:',
      tail: 'If you did not request this, please ignore this email.',
    },
  }[purpose] || {
    subject: 'UniExpert — Email Verification Code',
    lead: 'Use the code below to verify your email address:',
    tail: '',
  }
  const { subject } = copy

  const text = `${copy.lead} ${code}\n\nThis code is valid for 10 minutes.${copy.tail ? ` ${copy.tail}` : ''}`

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
      <h2 style="margin-top: 0; color: #111827;">UniExpert</h2>
      <p style="color: #374151; font-size: 15px;">
        ${copy.lead}
      </p>
      <div style="margin: 20px 0; padding: 16px; background: #f3f4f6; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827;">
        ${code}
      </div>
      <p style="color: #6b7280; font-size: 13px;">This code expires in <strong>10 minutes</strong>.</p>
    </div>
  `

  if (!transporter) {
    console.log(`[OTP DEV FALLBACK] To: ${to} | Purpose: ${purpose} | Code: ${code}`)
    return { delivered: false, mode: 'console' }
  }

  await transporter.sendMail({ from, to, subject, text, html })
  return { delivered: true, mode: 'smtp' }
}

/**
 * Tell the old address that the account's email was changed, so an owner
 * whose account was taken over finds out. Never throws.
 */
export async function sendEmailChangedNotice({ to, newEmail }) {
  const { from } = getSmtpConfig()
  const transporter = getTransporter()
  const text =
    `The sign-in email for your UniExpert account was changed to ${newEmail}.\n\n` +
    'If you did not make this change, reply to this email or contact the UniExpert team right away.'
  if (!transporter) {
    console.log(`[EMAIL DEV FALLBACK] To: ${to} | ${text}`)
    return
  }
  try {
    await transporter.sendMail({ from, to, subject: 'UniExpert — Your email was changed', text })
  } catch (err) {
    console.error('[mailer] email-changed notice failed:', err.message)
  }
}
