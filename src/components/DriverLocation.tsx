import { countryName, hometownLabel } from '../services/driverLocation'
import type { PublicRacingProfile } from '../services/memberAccount'

export function DriverLocation({ profile }: { profile?: PublicRacingProfile | null }) {
  if (!profile?.hometown && !profile?.countryCode) return null
  return <dl className="driver-location">
    {profile.hometown && <div>
      <dt>Hometown</dt><dd>{hometownLabel(profile.hometown)}</dd>
    </div>}
    {profile.countryCode && <div>
      <dt>Races under</dt><dd>
        <img src={`https://flagcdn.com/40x30/${profile.countryCode.toLowerCase()}.png`}
          width="24" height="18" alt="" referrerPolicy="no-referrer"
          onError={(event) => { event.currentTarget.hidden = true }} />
        {countryName(profile.countryCode)}
      </dd>
    </div>}
  </dl>
}
