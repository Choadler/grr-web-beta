import type { LeagueKey } from '../services/leagueStatus'

export const externalLinks = {
  discord: 'https://discord.gg/grassrootsracing',
  twitch: 'https://www.twitch.tv/grassrootsracing',
  youtube: 'https://www.youtube.com/@GrassRootsSimRacing',
  merchandise:
    import.meta.env.VITE_FOURTHWALL_STOREFRONT_URL ||
    'https://grassroots-racing-shop.fourthwall.com/collections/all',
} as const

// TODO(assets): Migrate these verified GRR homepage files locally when originals are supplied.
export const currentSiteAssets = {
  heroVideo:
    'https://cdn.fourthwall.com/sr-creators/resources/069dbe3f-9383-4cc0-9040-71b6ff026dcf/d8ef813d43a49faf2c88509a45df5ed3_e725f7c4c60d.mp4',
  cup: 'https://imgproxy.fourthwall.dev/oVRK3-pd2crP9k7A-QbjoFRurwDD3rWTY6w68O9H9Dw/w:1920/sm:1/enc/k7gKUgzttZREI45m/HhYmycY8TJvDoHF0/NYCKL5ZtWPCVASnk/rSPSTqFZQZ1XOtPS/YNrQqMPYpu25AcdZ/DzD1q0W2fPhqrVd7/mj_EP5-YziUe7eHY/Ra1eWXgBykQLdBf2/gCgaIpgr7WmX6AyV/6MhDDf0imFwGoxXe/Kd-aKJ3zGLEV8xx9/IRh9PyO6CI6gu2Q3/w5D8Dph4cz4ay8J4/D2qNhO2N40_7LJKm/u3PW3gyenDMKnzrw/FARlt1virm3TMkTb.webp',
  gt: 'https://imgproxy.fourthwall.dev/dVEwwOHQicZDT51tH2tFRArILH1NRl274lEpWe7NXc8/w:1920/sm:1/enc/QAwRJ5wA9uyozVzG/uO6yoyVF-i5kd-iM/msHTDo2l_oo0iiLL/VFEpLNQtn7KPUOrA/KcCRSNxD0WZHfCEc/vojn85w1Ues7kGi2/GJrIaSr5-a36bwPt/-FXte80J3a2qmpz0/9gLM_pHng0JscbOe/OA_uUbsFF8n2lP0U/Sq3yXKx837DUyE0X/FkdUug9QecE9Hzgm/NfWC82odP5BlH4vk/7YckH4u5tFthL01R/z7G3sJRuBmqlWbLl/t12yNS6ROqsQGwpn.webp',
} as const
export type NavGroup = { label: string; href: string; league?: LeagueKey; secondary?: boolean; items?: { label: string; href: string }[] }
export const leagueNavigation = {
  cup: [
    { label: 'Cup Rules', href: '/pages/cup-series-sporting-code' },
    { label: 'Cup Schedule', href: '/pages/cup-series-schedule' },
    { label: 'Cup Standings', href: '/pages/cupstandings' },
    { label: 'Cup Race Results', href: '/pages/cup-latest-race-results' },
    { label: 'Cup Stats', href: '/pages/cup-stats' },
    { label: 'Cup Archive', href: '/pages/cup-archive' },
    { label: 'Cup Broadcast', href: '/pages/broadcast' },
  ],
  gt: [
    { label: 'GT Home', href: '/pages/gt-league' },
    { label: 'GT Rules', href: '/pages/gt-rules' },
    { label: 'GT Schedule', href: '/pages/gt-schedule' },
    { label: 'GT Standings', href: '/pages/gt-standings' },
    { label: 'GT Stewarding', href: '/pages/gt-stewarding' },
    { label: 'GT Race Results', href: '/pages/gt-race-results' },
    { label: 'GT Stats', href: '/pages/gt-stats' },
    { label: 'GT Archive', href: '/pages/gt-archive' },
    { label: 'GT Broadcast', href: '/pages/gt-broadcast' },
  ],
  indycar: [
    { label: 'IndyCar Home', href: '/pages/indycar' },
    { label: 'IndyCar Rules', href: '/pages/indycar-sporting-code' },
    { label: 'IndyCar Schedule', href: '/pages/indycar-schedule' },
    { label: 'IndyCar Standings', href: '/pages/indycar-standings' },
    { label: 'IndyCar Race Results', href: '/pages/indycar-results' },
  ],
  'grrx-rally': [
    { label: 'GRRx Rally Home', href: '/grrx-rally' },
    { label: 'GRRx Rally Sporting Code', href: '/grrx-rally/rules' },
    { label: 'GRRx Rally Schedule', href: '/grrx-rally/schedule' },
    { label: 'GRRx Rally Standings', href: '/grrx-rally/standings' },
    { label: 'GRRx Rally Race Results', href: '/grrx-rally/results' },
  ],
}
export const navigation: NavGroup[] = [
  { label: 'Home', href: '/' },
  { label: 'Schedule', href: '/schedule' },
  {
    label: 'GT League',
    href: '/pages/gt-league',
    league: 'gt',
    items: leagueNavigation.gt,
  },
  {
    label: 'Cup Series',
    href: '/pages/grr-cup-series',
    league: 'cup',
    items: leagueNavigation.cup,
  },
  {
    label: 'IndyCar',
    href: '/pages/indycar',
    league: 'indycar',
    items: leagueNavigation.indycar,
  },
  {
    label: 'GRRx Rally',
    href: '/grrx-rally',
    league: 'grrx-rally',
    items: leagueNavigation['grrx-rally'],
  },
  { label: 'Gallery', href: '/gallery', secondary: true },
  { label: 'Driver Search', href: '/driver-history', secondary: true },
  { label: 'Partners', href: '/partners', secondary: true },
  { label: 'Discord', href: externalLinks.discord },
]
