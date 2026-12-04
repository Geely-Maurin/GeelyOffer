const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

// For the routes that answer with a PDF blob on success but still a JSON { error } on
// failure — the specific reason (e.g. "Quote not found") is worth surfacing instead of a
// one-size-fits-all message that gives the rep no clue what to fix.
async function requestPdf(path, fallbackMessage) {
  const response = await fetch(`${API_BASE_URL}${path}`, { credentials: 'include' })
  if (!response.ok) {
    let message = `${fallbackMessage} (${response.status})`
    try {
      const data = await response.json()
      if (data?.error) message = data.error
    } catch {
      // response had no JSON body — keep the generic message
    }
    throw new Error(message)
  }
  return response.blob()
}

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    ...options,
  })
  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try {
      const data = await response.json()
      if (data?.error) message = data.error
    } catch {
      // response had no JSON body — keep the generic message
    }
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  if (response.status === 204) return null
  return response.json()
}

export const api = {
  // Auth
  async login(email, password) {
    return request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
  },
  async logout() {
    return request('/auth/logout', { method: 'POST' })
  },
  async me() {
    return request('/auth/me')
  },
  async changePassword(currentPassword, newPassword) {
    return request('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) })
  },
  async forgotPassword(email) {
    return request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
  },
  async resetPassword(token, newPassword) {
    return request('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, newPassword }) })
  },

  // Users (admin)
  async getUsers() {
    return request('/users')
  },
  async createUser(userData) {
    return request('/users', { method: 'POST', body: JSON.stringify(userData) })
  },
  async updateUser(id, userData) {
    return request(`/users/${id}`, { method: 'PUT', body: JSON.stringify(userData) })
  },
  async deleteUser(id) {
    return request(`/users/${id}`, { method: 'DELETE' })
  },

  // Vehicles
  // Stock list link: is it set up, and the Geely cars whose chassis number ends in `suffix`
  async stockLinkStatus() {
    return request('/stock-lookup/status')
  },
  async lookupStockCar(suffix) {
    return request(`/stock-lookup/${encodeURIComponent(suffix)}`)
  },
  async getVehicles(includeInactive = false) {
    return request(`/vehicles${includeInactive ? '?all=true' : ''}`)
  },
  async getVehicle(id) {
    return request(`/vehicles/${id}`)
  },
  async createVehicle(vehicleData) {
    return request('/vehicles', { method: 'POST', body: JSON.stringify(vehicleData) })
  },
  async updateVehicle(id, vehicleData) {
    return request(`/vehicles/${id}`, { method: 'PUT', body: JSON.stringify(vehicleData) })
  },

  // Accessories
  async getAccessories(includeInactive = false) {
    return request(`/accessories${includeInactive ? '?all=true' : ''}`)
  },
  async createAccessory(accessoryData) {
    return request('/accessories', { method: 'POST', body: JSON.stringify(accessoryData) })
  },
  async updateAccessory(id, accessoryData) {
    return request(`/accessories/${id}`, { method: 'PUT', body: JSON.stringify(accessoryData) })
  },
  async deleteAccessory(id) {
    return request(`/accessories/${id}`, { method: 'DELETE' })
  },

  // Quotes
  async createQuote(quoteData) {
    return request('/quotes', { method: 'POST', body: JSON.stringify(quoteData) })
  },
  async getQuotes({ search = '', status = '', model = '', salesperson = '', expiringSoon = false, needsFollowup = false, page = 1, limit = 25 } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (search) params.set('search', search)
    if (status) params.set('status', status)
    if (model) params.set('model', model)
    if (salesperson) params.set('salesperson', salesperson)
    if (expiringSoon) params.set('expiringSoon', 'true')
    if (needsFollowup) params.set('needsFollowup', 'true')
    return request(`/quotes?${params.toString()}`)
  },
  // The models and salespeople that occur on quotes, for the list's filters
  async getQuoteFilters() {
    return request('/quotes/filters')
  },
  async getQuote(id) {
    return request(`/quotes/${id}`)
  },
  async updateQuote(id, quoteData) {
    return request(`/quotes/${id}`, { method: 'PUT', body: JSON.stringify(quoteData) })
  },
  async deleteQuote(id) {
    return request(`/quotes/${id}`, { method: 'DELETE' })
  },
  async duplicateQuote(id) {
    return request(`/quotes/${id}/duplicate`, { method: 'POST' })
  },
  async getCustomerHistory({ email = '', phone = '', vatNumber = '', excludeId = '' } = {}) {
    const params = new URLSearchParams()
    if (email) params.set('email', email)
    if (phone) params.set('phone', phone)
    if (vatNumber) params.set('vatNumber', vatNumber)
    if (excludeId) params.set('excludeId', excludeId)
    return request(`/quotes/customer-history?${params.toString()}`)
  },
  // Klantenlijst
  async getCustomers({ search = '', page = 1, limit = 25 } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (search) params.set('search', search)
    return request(`/customers?${params.toString()}`)
  },
  async getCustomer(id) {
    return request(`/customers/${id}`)
  },
  // Clients that already have this e-mail, phone or VAT number
  async matchCustomers({ email = '', phone = '', vatNumber = '', excludeId = '' } = {}) {
    const params = new URLSearchParams()
    if (email) params.set('email', email)
    if (phone) params.set('phone', phone)
    if (vatNumber) params.set('vatNumber', vatNumber)
    if (excludeId) params.set('excludeId', excludeId)
    return request(`/customers/match?${params.toString()}`)
  },
  async createCustomer(customerData) {
    return request('/customers', { method: 'POST', body: JSON.stringify(customerData) })
  },
  async updateCustomer(id, customerData) {
    return request(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(customerData) })
  },
  async deleteCustomer(id) {
    return request(`/customers/${id}`, { method: 'DELETE' })
  },
  // Beheerders only: the whole klantenlijst as an Excel table
  customersExcelUrl() {
    return `${API_BASE_URL}/customers/export.xlsx`
  },
  // Managers only: all offers as a filterable Excel table, plus a tab with the totals
  quotesExcelUrl() {
    return `${API_BASE_URL}/quotes/export.xlsx`
  },

  // Pricing
  async calculatePricing(basePrice, accessoriesPrice, discountType, discountValue, nonDiscountableAccessoriesPrice = 0, exceptionList = false) {
    return request('/pricing/calculate', {
      method: 'POST',
      body: JSON.stringify({ basePrice, accessoriesPrice, discountType, discountValue, nonDiscountableAccessoriesPrice, exceptionList }),
    })
  },

  // PDF
  async generatePDF(quoteId) {
    return requestPdf(`/pdf/${quoteId}`, 'Failed to generate PDF')
  },
  // Bestelbon (order form) for a quote the customer has said yes to
  async generateOrderForm(quoteId) {
    return requestPdf(`/order-form/${quoteId}`, 'Bestelbon aanmaken mislukt')
  },
  // Berekeningsblad (Excel): what the sale earns and what can be claimed from Geely
  async generateCalculationSheet(quoteId) {
    return requestPdf(`/calculation-sheet/${quoteId}`, 'Berekeningsblad aanmaken mislukt')
  },

  // Admin
  backupUrl() {
    return `${API_BASE_URL}/admin/backup`
  },

  // Reports
  async getReportsSummary({ from = '', to = '', branchId = '' } = {}) {
    const params = new URLSearchParams()
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    if (branchId) params.set('branchId', branchId)
    const qs = params.toString()
    return request(`/reports/summary${qs ? `?${qs}` : ''}`)
  },

  // Branches
  async getBranches(includeInactive = false) {
    return request(`/branches${includeInactive ? '?all=true' : ''}`)
  },
  async createBranch(branchData) {
    return request('/branches', { method: 'POST', body: JSON.stringify(branchData) })
  },
  async updateBranch(id, branchData) {
    return request(`/branches/${id}`, { method: 'PUT', body: JSON.stringify(branchData) })
  },

  // VAT number lookup (VIES, sourced from the KBO for Belgian numbers) — used to
  // auto-fill a company's name and address on the customer form
  async lookupVat(vatNumber) {
    return request(`/vat-lookup/${encodeURIComponent(vatNumber)}`)
  },

  // Public quote acceptance (no login — reached via the link in the offer e-mail)
  async getQuoteAcceptance(token) {
    return request(`/quote-acceptance/${encodeURIComponent(token)}`)
  },
  async acceptQuote(token, acceptedByName) {
    return request(`/quote-acceptance/${encodeURIComponent(token)}`, { method: 'POST', body: JSON.stringify({ acceptedByName }) })
  },

  // GDPR customer data tooling (admin only)
  async gdprSearch(q) {
    return request(`/gdpr/search?q=${encodeURIComponent(q)}`)
  },
  gdprExportUrl(ids, customerIds = []) {
    const params = [`ids=${ids.map(encodeURIComponent).join(',')}`]
    if (customerIds.length) params.push(`customerIds=${customerIds.map(encodeURIComponent).join(',')}`)
    return `${API_BASE_URL}/gdpr/export?${params.join('&')}`
  },
  async gdprRemoveCustomers(customerIds) {
    return request('/gdpr/anonymize-customers', { method: 'POST', body: JSON.stringify({ customerIds }) })
  },
  async gdprAnonymize(quoteIds) {
    return request('/gdpr/anonymize', { method: 'POST', body: JSON.stringify({ quoteIds }) })
  },
  async gdprAnonymizeInventory(inventoryIds) {
    return request('/gdpr/anonymize-inventory', { method: 'POST', body: JSON.stringify({ inventoryIds }) })
  },

  // Audit log
  async getAuditLog({ entityType = '', entityId = '', page = 1, limit = 50 } = {}) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (entityType) params.set('entityType', entityType)
    if (entityId) params.set('entityId', entityId)
    return request(`/audit-log?${params.toString()}`)
  },


  // Imports (price lists / documents)
  async uploadImport(file) {
    const formData = new FormData()
    formData.append('file', file)
    // No Content-Type header here on purpose — the browser sets the multipart
    // boundary itself, which request()'s default JSON header would break.
    const response = await fetch(`${API_BASE_URL}/imports`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    })
    if (!response.ok) {
      let message = `Request failed (${response.status})`
      try {
        const data = await response.json()
        if (data?.error) message = data.error
      } catch {
        // no JSON body — keep the generic message
      }
      throw new Error(message)
    }
    return response.json()
  },
  async getImports({ page = 1, limit = 20 } = {}) {
    return request(`/imports?page=${page}&limit=${limit}`)
  },
  async applyImport(id, selectedIndexes) {
    return request(`/imports/${id}/apply`, { method: 'POST', body: JSON.stringify({ selectedIndexes }) })
  },
  async deleteImport(id) {
    return request(`/imports/${id}`, { method: 'DELETE' })
  },
  importDownloadUrl(id) {
    return `${API_BASE_URL}/imports/${id}/download`
  },
}

export function formatPrice(price) {
  return new Intl.NumberFormat('nl-BE', {
    style: 'currency',
    currency: 'EUR',
  }).format(price)
}

// Mirrors backend/src/utils/quoteNumber.js's formatQuoteNumber exactly, so the number
// shown in the quotes list is always the same one printed on that quote's PDF/filename.
export function formatQuoteNumber(quote) {
  // A showroomaanbieding deliberately has no offer number (see backend quoteNumber.js).
  if (quote.isShowroom) {
    return 'Showroom'
  }
  if (Number.isInteger(quote.sequenceNumber)) {
    return `OFF-${String(quote.sequenceNumber).padStart(4, '0')}`
  }
  return `OFF-${quote.id.slice(0, 8).toUpperCase()}`
}

// Geely's published prices are already VAT-inclusive (see backend calculatePricing) — the
// excl.-BTW amount is derived by dividing back out the 21% rate, never added on top. Kept
// here as the single source of truth so every place that shows an excl.-BTW price (variant
// cards, comparison card, pricing summary) computes it identically.
const VAT_RATE = 0.21
export function exclVat(inclVatPrice) {
  return inclVatPrice / (1 + VAT_RATE)
}
export function inclVat(exclVatPrice) {
  return exclVatPrice * (1 + VAT_RATE)
}

// Rounds a euro amount to whole cents, half away from zero — same rule as the backend's
// roundCents (backend/src/utils/pricing.js), so a figure shown here matches the offer.
export function roundCents(amount) {
  if (!Number.isFinite(amount)) return 0
  const sign = amount < 0 ? -1 : 1
  const abs = String(Math.abs(amount))
  if (abs.includes('e')) return sign * Math.round(Math.abs(amount) * 100) / 100 || 0
  return sign * Number(Math.round(Number(`${abs}e2`)) + 'e-2') || 0
}

export function formatDate(dateString) {
  return new Intl.DateTimeFormat('nl-BE', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(dateString))
}
