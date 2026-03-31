import React, { useState } from 'react'
import { Routes, Route, NavLink, useLocation } from 'react-router-dom'
import { LayoutGrid, Table2, Download, Plus, Zap, Settings } from 'lucide-react'
import Dashboard from './pages/Dashboard.jsx'
import ImportPage from './pages/ImportPage.jsx'
import ManualAdd from './pages/ManualAdd.jsx'

const NAV = [
  { to: '/', icon: LayoutGrid, label: 'Vault' },
  { to: '/import', icon: Download, label: 'Import' },
  { to: '/add', icon: Plus, label: 'Add' },
]

export default function App() {
  const loc = useLocation()

  return (
    <div className="noise-bg min-h-screen flex">
      {/* Sidebar */}
      <aside className="w-[220px] shrink-0 border-r border-ink-600 flex flex-col py-8 px-5 sticky top-0 h-screen">
        {/* Logo */}
        <div className="mb-10">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-acid rounded-md flex items-center justify-center">
              <Zap size={14} className="text-ink-900" />
            </div>
            <span className="font-display font-bold text-lg text-white tracking-tight">
              PromptVault
            </span>
          </div>
          <p className="text-mist text-xs mt-1 ml-9">AI prompt library</p>
        </div>

        {/* Nav */}
        <nav className="flex flex-col gap-1 flex-1">
          {NAV.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-display font-medium transition-all duration-150 ${
                  isActive
                    ? 'bg-acid/10 text-acid border border-acid/20'
                    : 'text-mist hover:text-white hover:bg-ink-700'
                }`
              }
            >
              <Icon size={16} />
              {label}
            </NavLink>
          ))}
        </nav>

        {/* Bottom */}
        <div className="border-t border-ink-600 pt-4 mt-4">
          <p className="text-xs text-ink-500 font-mono">v1.0.0</p>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 overflow-auto">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/add" element={<ManualAdd />} />
        </Routes>
      </main>
    </div>
  )
}
