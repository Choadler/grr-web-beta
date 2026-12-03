import { useState } from 'react'

export function ScheduleDriverMark({ name, photo }: { name: string; photo?: string | null }) {
  const [failed, setFailed] = useState(false)
  if (photo && !failed) return <img className="cup-race__avatar" src={photo} alt="" width="22" height="22" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  return <span className="cup-race__avatar" aria-hidden="true">{name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('')}</span>
}
