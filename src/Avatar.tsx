import type { User } from './types'

export function Avatar({ user, small = false }: { user: User; small?: boolean }) {
  return (
    <span
      className={
        'user-avatar avatar-' +
        (user === 'RD A' ? 'a' : user === 'RD B' ? 'b' : 'p') +
        (small ? ' small' : '')
      }
      aria-hidden="true"
    >
      {user === 'RD A' ? 'A' : user === 'RD B' ? 'B' : 'P'}
    </span>
  )
}

export function Creator({ user }: { user?: User }) {
  if (!user) return <>—</>
  return <span className="creator-name"><Avatar small user={user} />{user}</span>
}
