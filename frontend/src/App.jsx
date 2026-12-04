import React, { useState } from 'react'
import Header from './components/Header'
import QuoteBuilder from './components/QuoteBuilder'
import QuoteList from './components/QuoteList'
import LoginPage from './components/LoginPage'
import ResetPasswordPage from './components/ResetPasswordPage'
import AcceptQuotePage from './components/AcceptQuotePage'
import AdminPage from './components/AdminPage'
import ReportsPage from './components/ReportsPage'
import CustomerList from './components/CustomerList'
import ChangePasswordModal from './components/ChangePasswordModal'
import { useAuth } from './context/AuthContext'
import './App.css'

function App() {
  const { user, loading, setUser } = useAuth()
  const [currentPage, setCurrentPage] = useState('builder') // 'builder' | 'quotes' | 'customers' | 'reports' | 'admin'
  const [quotesRefreshKey, setQuotesRefreshKey] = useState(0)
  // Bumped to force a fresh QuoteBuilder (back to step 1, nothing selected) — used by the
  // "click the logo to start over" action in the header.
  const [builderResetKey, setBuilderResetKey] = useState(0)
  // A client from the klantenlijst the next fresh QuoteBuilder starts with ("Nieuwe offerte
  // voor deze klant").
  const [builderCustomer, setBuilderCustomer] = useState(null)

  const resetToken = new URLSearchParams(window.location.search).get('resetToken')
  if (resetToken) {
    return <ResetPasswordPage token={resetToken} />
  }

  const acceptQuoteToken = new URLSearchParams(window.location.search).get('acceptQuote')
  if (acceptQuoteToken) {
    return <AcceptQuotePage token={acceptQuoteToken} />
  }

  if (loading) {
    return (
      <div className="loading">
        <div className="spinner" />
      </div>
    )
  }

  if (!user) {
    return <LoginPage />
  }

  if (user.mustChangePassword) {
    return <ChangePasswordModal forced onSuccess={(updatedUser) => setUser(updatedUser)} />
  }

  const handleQuoteCreated = () => {
    // The offer for that client is made; the next one starts blank again.
    setBuilderCustomer(null)
    setQuotesRefreshKey((key) => key + 1)
    setCurrentPage('quotes')
  }

  // Clicking the Geely logo returns to a clean configurator (the app's starting screen).
  const handleHome = () => {
    setBuilderCustomer(null)
    setBuilderResetKey((key) => key + 1)
    setCurrentPage('builder')
  }

  const handleNewQuoteForCustomer = (customer) => {
    setBuilderCustomer(customer)
    setBuilderResetKey((key) => key + 1)
    setCurrentPage('builder')
  }

  const canSeeReports = user.role === 'admin' || user.role === 'sales_manager'
  const canSeeAdmin = user.role === 'admin' || user.role === 'sales_manager'
  let page = currentPage
  if (page === 'admin' && !canSeeAdmin) page = 'builder'
  // The Voorraad page was removed; a page remembered from before falls back to the builder.
  if (page === 'inventory') page = 'builder'
  if (page === 'reports' && !canSeeReports) page = 'builder'

  return (
    <div className="app">
      <Header currentPage={page} onPageChange={setCurrentPage} onHome={handleHome} />
      <main className="container">
        {page === 'builder' && (
          <QuoteBuilder key={builderResetKey} onQuoteCreated={handleQuoteCreated} initialCustomer={builderCustomer} />
        )}
        {page === 'quotes' && (
          <QuoteList key={quotesRefreshKey} />
        )}
        {page === 'customers' && (
          <CustomerList onNewQuote={handleNewQuoteForCustomer} />
        )}
        {page === 'reports' && canSeeReports && (
          <ReportsPage />
        )}
        {page === 'admin' && canSeeAdmin && (
          <AdminPage />
        )}
      </main>
    </div>
  )
}

export default App
