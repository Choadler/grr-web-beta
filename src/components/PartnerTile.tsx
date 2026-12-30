import { useState } from 'react'
import { safePartnerWebsite, type Partner } from '../services/partners'

export function PartnerTile({ partner }: { partner: Partner }) {
  const [copyState, setCopyState] = useState('')
  const [failedLogo, setFailedLogo] = useState('')
  const website = safePartnerWebsite(partner.website)
  async function copy() {
    try {
      await navigator.clipboard.writeText(partner.code)
      setCopyState('Code copied.')
    } catch { setCopyState('Select the code to copy it manually.') }
  }
  return (
    <article className="partner-tile">
      <div className="partner-logo">
        {partner.logo && partner.logo !== failedLogo ? <img src={partner.logo} onError={() => setFailedLogo(partner.logo)} alt={partner.name + ' logo'} /> : <span>{partner.name || 'Logo preview'}</span>}
      </div>
      <div className="partner-details">
        <h2>{partner.name || 'Partner name'}</h2>
        <p>{partner.description || 'Partner description'}</p>
        {(partner.offer || partner.code) && <div className="partner-offer">
          {partner.offer && <strong>{partner.offer}</strong>}
          {partner.code && <>
            <div className="partner-code"><code>{partner.code}</code>
              <button type="button" aria-label={'Copy discount code ' + partner.code} onClick={copy}>Copy code</button>
            </div>
            <span role="status">{copyState}</span>
          </>}
        </div>}
        {website ? <a className="button button--secondary partner-visit" href={website} target="_blank" rel="noopener noreferrer">
          Visit Website <span aria-hidden="true">↗</span><span className="sr-only"> for {partner.name} (opens in a new tab)</span>
        </a> : <span className="button button--secondary partner-visit" aria-disabled="true">Visit Website</span>}
      </div>
    </article>
  )
}
