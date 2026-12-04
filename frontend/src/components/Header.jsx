import React, { useState } from 'react'
import geelyLogo from '../assets/geely-logo.png'
import { useAuth } from '../context/AuthContext'
import ChangePasswordModal from './ChangePasswordModal'

function Header({ currentPage, onPageChange, onHome }) {
  const { user, logout } = useAuth()
  const [showPasswordModal, setShowPasswordModal] = useState(false)

  return (
    <header className="page-header">
      <div className="container header-inner">
        <div className="brand-wrap">
          <button
            type="button"
            className="brand-logo-btn"
            onClick={onHome}
            title="Terug naar start"
            aria-label="Terug naar start"
          >
            <img src={geelyLogo} alt="Geely" className="brand-logo" />
          </button>
          <span className="brand-divider" />
          <span className="brand-subtitle">Sales &amp; Quote Hub</span>
        </div>

        <nav className="top-nav" aria-label="Main navigation">
          <button
            className={`nav-pill ${currentPage === 'builder' ? 'active' : ''}`}
            onClick={() => onPageChange('builder')}
          >
            Nieuwe offerte
          </button>
          <button
            className={`nav-pill ${currentPage === 'quotes' ? 'active' : ''}`}
            onClick={() => onPageChange('quotes')}
          >
            Offertes overzicht
          </button>
          <button
            className={`nav-pill ${currentPage === 'customers' ? 'active' : ''}`}
            onClick={() => onPageChange('customers')}
          >
            Klantenlijst
          </button>
          {(user?.role === 'admin' || user?.role === 'sales_manager') && (
            <button
              className={`nav-pill ${currentPage === 'reports' ? 'active' : ''}`}
              onClick={() => onPageChange('reports')}
            >
              Rapporten
            </button>
          )}
          {(user?.role === 'admin' || user?.role === 'sales_manager') && (
            <button
              className={`nav-pill ${currentPage === 'admin' ? 'active' : ''}`}
              onClick={() => onPageChange('admin')}
            >
              Beheer
            </button>
          )}

          <span className="user-menu">
            <button className="user-name user-name-btn" onClick={() => setShowPasswordModal(true)} title="Wachtwoord wijzigen">
              {user?.name}
            </button>
            <button className="btn btn-outline user-logout" onClick={logout}>
              Uitloggen
            </button>
          </span>
        </nav>
      </div>

      {showPasswordModal && <ChangePasswordModal onClose={() => setShowPasswordModal(false)} />}
    </header>
  )
}

export default Header
