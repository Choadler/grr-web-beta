import { useState } from 'react'

export function DriverAvatar({ name, avatar }: { name: string; avatar?: string | null }) {
  const [failed, setFailed] = useState<string>()
  if (avatar && failed !== avatar) return <img
    src={avatar} alt="" width="80" height="80" referrerPolicy="no-referrer" onError={() => setFailed(avatar)}
  />
  if (!name) return null
  return <span className="public-driver-initials" aria-hidden="true">
    {name.trim().split(/\s+/).slice(0, 2).map((part) => [...part][0]).join('')}
  </span>
}
