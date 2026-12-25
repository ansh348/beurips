import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from './api'
import { useAuth } from './auth'
import { Toasts, toggleQueryLabels, useBannerLink, useQueryLabels } from './ui'
import Login from './pages/Login'
import Register from './pages/Register'
import Home from './pages/Home'
import Venues from './pages/Conferences'
import Group from './pages/Group'
import Forum from './pages/Forum'
import Invitation from './pages/Invitation'
import Tasks from './pages/Tasks'
import Profile from './pages/Profile'
import EditProfile from './pages/EditProfile'
import Search from './pages/Search'
import NewConference from './pages/NewConference'
import People from './pages/People'
import Proceedings from './pages/Proceedings'
import Admin from './pages/Admin'

export default function App() {
  const { user } = useAuth()
  const location = useLocation()

  return (
    <>
      <NavBar />
      <Banner />
      <main className="container" key={location.pathname + location.search}>
        {!user ? (
          <Routes>
            <Route path="/signup" element={<Register />} />
            <Route path="/proceedings" element={<Proceedings />} />
            <Route path="*" element={<Login />} />
          </Routes>
        ) : (
          <Routes>
            <Route path="/" element={user.user_type === 'admin' ? <Navigate to="/admin" replace /> : <Home />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
            <Route path="/signup" element={<Navigate to="/" replace />} />
            <Route path="/venues" element={<Venues />} />
            <Route path="/venue-request" element={<NewConference />} />
            <Route path="/group" element={<Group />} />
            <Route path="/forum" element={<Forum />} />
            <Route path="/invitation" element={<Invitation />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/profile/edit" element={<EditProfile />} />
            <Route path="/search" element={<Search />} />
            <Route path="/proceedings" element={<Proceedings />} />
            <Route path="/top-reviewers" element={<People />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        )}
      </main>
      <Footer />
      <Toasts />
    </>
  )
}

function NotFound() {
  return (
    <div className="row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
      <h1>Error 404</h1>
      <p>The page could not be found.</p>
      <Link to="/">Go to the homepage</Link>
    </div>
  )
}

function NavBar() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [term, setTerm] = useState(location.pathname === '/search' ? params.get('term') ?? '' : '')
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const menu = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!user || user.user_type === 'admin') return
    api.get('/dashboard').then(d => setPending((d.counts?.reviews_to_do ?? 0) + (d.counts?.pending_invitations ?? 0) > 0)).catch(() => {})
  }, [user, location.pathname, location.search])
  useEffect(() => setOpen(false), [location.pathname, location.search])
  useEffect(() => {
    const close = (e: MouseEvent) => { if (menu.current && !menu.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  function search(e: FormEvent) {
    e.preventDefault()
    if (term.trim()) navigate(`/search?term=${encodeURIComponent(term.trim())}`)
  }

  return (
    <nav className="or-nav">
      <div className="container">
        <div className="left">
          <Link to="/" className="or-brand"><strong>BeurIPS</strong></Link>
          {user && (
            <form role="search" className="or-search" onSubmit={search}>
              <input aria-label="term" placeholder="Search venues, papers and people..." value={term} onChange={e => setTerm(e.target.value)} />
              <span className="icon">&#128269;</span>
            </form>
          )}
        </div>
        <div className="right">
          {!user ? (
            <><NavLink to="/proceedings" className="or-navlink">Proceedings</NavLink><NavLink to="/login" className="or-navlink">Login</NavLink></>
          ) : (
            <>
              {user.user_type === 'admin'
                ? <NavLink to="/admin" className="or-navlink">Administrator Panel</NavLink>
                : <NavLink to="/tasks" className="or-navlink">Tasks{pending && <span className="or-navbadge" title="Tasks are waiting for you" />}</NavLink>}
              <div className="or-dropdown" ref={menu}>
                <button className={`or-usertrigger ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
                  {user.first_name} {user.last_name} &#9662;
                </button>
                {open && (
                  <div className="or-menu" role="menu">
                    {user.user_type !== 'admin' && <Link to={`/profile?id=${user.user_id}`}>Profile</Link>}
                    {user.user_type !== 'admin' && <Link to="/profile/edit">Edit Profile</Link>}
                    {user.user_type !== 'admin' && <Link to="/tasks">Tasks</Link>}
                    <Link to="/venues">All Venues</Link>
                    {user.user_type !== 'admin' && <Link to="/venue-request">Host a Venue</Link>}
                    {user.user_type === 'admin' && <Link to="/admin">Administrator Panel</Link>}
                    <div className="divider" />
                    <button onClick={() => { logout(); navigate('/login') }}>Logout</button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </nav>
  )
}

function Banner() {
  const back = useBannerLink()
  const location = useLocation()
  if (back)
    return (
      <div className="or-banner has-back">
        <div className="container"><span><Link to={back.to}>&#8592; {back.label}</Link></span></div>
      </div>
    )
  if (location.pathname !== '/' && location.pathname !== '/login') return null
  return (
    <div className="or-banner">
      <div className="container">
        <span>Peer review for Bilkent conferences. Open calls for papers. Anonymous reviewing. Open discussion. <Link to="/venues">All Venues</Link></span>
      </div>
    </div>
  )
}

function Footer() {
  const on = useQueryLabels()
  const { user } = useAuth()
  return (
    <footer className="or-footer">
      <div className="sitemap">
        <div className="sitemap-row">
          <Link to="/">Home</Link>
          <Link to="/venues">All Venues</Link>
          {user?.user_type !== 'admin' ? <Link to="/venue-request">Host a Venue</Link> : <Link to="/admin">Administrator Panel</Link>}
          <Link to="/top-reviewers">Top Reviewers</Link>
          <Link to="/proceedings">Proceedings</Link>
          <Link to="/tasks">Tasks</Link>
          <Link to="/profile/edit">Edit Profile</Link>
          <button onClick={toggleQueryLabels}>{on ? 'Hide' : 'Show'} the Design Report's query labels</button>
          <span />
        </div>
      </div>
      <div className="sponsor">
        <p>
          BeurIPS is the conference management system of the CS 353 Group 15 Design Report (Bilkent University, Fall 2026).
          Its pages follow the layout of OpenReview so that they feel familiar; it is not affiliated with OpenReview.
        </p>
      </div>
    </footer>
  )
}
