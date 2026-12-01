import { accountRequest, adminPanel, driverHistory } from '../services/memberAccount'
import type { MemberProfile } from '../services/memberAccount'

export function MemberNavigation({ member, placement }: { member: MemberProfile | null | undefined; placement: 'mobile' | 'desktop' }) {
  const className = 'member-nav member-nav--' + placement
  if (member === undefined) return <span className={className} aria-hidden="true" />
  if (!member) return <a className={className + ' member-nav-signin'} href="/api/account/auth/start">Sign In</a>
  return <details className={className}>
    <summary aria-label="GRR account menu">{member.avatar && <img src={member.avatar} width="26" height="26" alt="" referrerPolicy="no-referrer" />}<span>My GRR</span></summary>
    <div className="member-nav-menu">
      <a href="/my-grr">My GRR</a>
      {member.driver && <a href={driverHistory(member.driver)}>My Driver Profile</a>}
      <a href="/my-grr#account-settings">Account Settings</a>
      {member.admin && <a href={adminPanel}>Admin Panel</a>}
      <button type="button" onClick={() => {
        void accountRequest('/api/account/sign-out', {}).then(() => window.location.assign('/')).catch(() => window.location.assign('/my-grr#account-settings'))
      }}>Sign Out</button>
    </div>
  </details>
}
