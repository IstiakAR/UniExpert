// Runs synchronously in <head> before first paint so the saved theme applies
// without a flash. Kept as a separate file so the console can use a strict
// Content-Security-Policy with no inline scripts.
try {
  const saved = localStorage.getItem('uniexpert-admin-theme')
  if (saved === 'light' || saved === 'dark' || saved === 'system') {
    document.documentElement.dataset.theme = saved
  }
} catch {
  // Storage unavailable (private mode, disabled cookies): keep the default.
}
