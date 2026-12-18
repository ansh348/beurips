import { Link, useSearchParams } from 'react-router-dom'
import { api, qs, type Row } from '../api'
import { Loaded, cap, fmtRange, forumLink, groupLink, profileLink, useLoad, useTitle, venueName } from '../ui'

/** /search?term=... over venues, accepted papers (and your own) and people. */
export default function Search() {
  const [params, setParams] = useSearchParams()
  const term = params.get('term') ?? ''
  const tab = params.get('tab') ?? 'all'
  useTitle(`Search results for "${term}"`)
  const state = useLoad(() => (term.trim() ? api.get(`/search${qs({ term })}`) : Promise.resolve({ venues: [], papers: [], people: [] })), [term])
  return (
    <div>
      <header className="or-header">
        <h1>{term ? <>Search Results for &ldquo;{term}&rdquo;</> : 'Search'}</h1>
      </header>
      <Loaded state={state}>
        {d => {
          const total = d.venues.length + d.papers.length + d.people.length
          const tabs: [string, string, number][] = [['all', 'All', total], ['papers', 'Papers', d.papers.length], ['venues', 'Venues', d.venues.length], ['people', 'People', d.people.length]]
          return (
            <>
              <div className="nav-tabs">
                {tabs.map(([k, l, n]) => (
                  <a key={k} className={tab === k ? 'active' : ''} onClick={() => setParams({ term, tab: k })}>{l}<span className="badge">{n}</span></a>
                ))}
              </div>
              {total === 0 && <p className="empty">{term ? 'No results found for your search query.' : 'Type a search term in the bar above.'}</p>}
              <ul className="submissions-list">
                {(tab === 'all' || tab === 'venues') && (d.venues as Row[]).map(v => (
                  <li key={`v${v.conf_id}`} className="note">
                    <h4><Link to={groupLink(v.conf_id)}>{venueName(v)}</Link></h4>
                    <div className="note-meta-info"><span>{v.name}</span><span>{v.location}</span><span>{fmtRange(v.start_date, v.end_date)}</span><span>{cap(v.phase)}</span></div>
                  </li>
                ))}
                {(tab === 'all' || tab === 'papers') && (d.papers as Row[]).map(p => (
                  <li key={`p${p.paper_id}`} className="note">
                    <h4><Link to={forumLink(p.paper_id)}>{p.title}</Link></h4>
                    {p.authors && <div className="note-authors">{p.authors}</div>}
                    <div className="note-meta-info"><span>{p.acronym} {p.year}{p.presentation_type ? ` ${cap(p.presentation_type)}` : ''}</span>{p.keywords && <span>{p.keywords}</span>}</div>
                  </li>
                ))}
                {(tab === 'all' || tab === 'people') && (d.people as Row[]).map(u => (
                  <li key={`u${u.user_id}`} className="note">
                    <h4><Link to={profileLink(u.user_id)}>{u.first_name} {u.last_name}</Link></h4>
                    <div className="note-meta-info"><span>{u.affiliation}</span></div>
                  </li>
                ))}
              </ul>
            </>
          )
        }}
      </Loaded>
    </div>
  )
}
