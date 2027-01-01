import { useState } from 'react'
import { Ban, Check, Phone, Search, UserPlus, Users, X } from 'lucide-react'
import { Activity, hasActivity } from './activity'
import { Avatar, DisplayName } from './Avatar'
import { ProfileBanner } from './ProfileArt'
import type { State, User } from './model'
import './friends.css'

type Props = {
  state: State
  /** Unread messages by conversation. */
  counts: Record<number, number>
  /** The person whose conversation is open on the right. */
  current?: number
  isBlocked: (id: number) => boolean | undefined
  isSpeaking: (user: User) => boolean
  onMessage: (id: number) => void
  onCall: (id: number) => void
  onProfile: (id: number) => void
  onAdd: () => void
  onAccept: (user: User) => void
  onRemove: (id: number) => void
}

/** Everybody you can talk to on one page. A conversation opens on its right, and then the page is a list. */
export function Friends({
  state,
  counts,
  current,
  isBlocked,
  isSpeaking,
  onMessage,
  onCall,
  onProfile,
  onAdd,
  onAccept,
  onRemove,
}: Props) {
  const [query, search] = useState('')
  const words = query.trim().toLocaleLowerCase()
  const find = (ids: number[]) =>
    ids
      .map((id) => state.users.find((u) => u.id === id))
      .filter(
        (u): u is User =>
          !!u && (!words || (u.displayName + '\n' + u.username).toLocaleLowerCase().includes(words)),
      )
  const unread = (id: number) => counts[state.dms.find((d) => d.userId === id)?.channelId ?? 0] || 0
  const friends = find(state.friends)
  const online = friends.filter((u) => u.online)
  const here = state.users.filter((u) => u.online && state.friends.includes(u.id)).length
  const requests = find(state.incoming)
  const sent = find(state.outgoing)
  // Old conversations with people who are not friends stay within reach.
  const others = find(
    state.dms.map((d) => d.userId).filter((id) => ![...state.friends, ...state.incoming].includes(id)),
  )
  // Whoever wrote comes first, online or not.
  const news = [...friends, ...others].filter((u) => unread(u.id)).sort((a, b) => unread(b.id) - unread(a.id))
  const read = (list: User[]) => list.filter((u) => !unread(u.id))
  const empty = !state.friends.length && !state.incoming.length && !state.outgoing.length && !state.dms.length

  function card(user: User) {
    const blocked = !!isBlocked(user.id)
    return (
      <article
        className="fr-card"
        key={user.id}
        data-current={current === user.id || undefined}
        data-cover={(user.online && !blocked && !unread(user.id)) || undefined}
      >
        <div className="fr-cover" data-art-paused="" aria-hidden>
          <ProfileBanner user={user} />
        </div>
        <button
          type="button"
          className={'person' + (blocked ? ' blocked' : '')}
          data-member-id={user.id}
          aria-current={current === user.id || undefined}
          onClick={() => onMessage(user.id)}
        >
          <span className="portrait">
            <Avatar user={user} size={42} speaking={isSpeaking(user)} />
            <i className={user.online ? 'online' : ''} />
          </span>
          <span className="details">
            <b>
              <DisplayName user={user} />
            </b>
            <small>
              {blocked ? (
                'Blocked'
              ) : hasActivity(user) ? (
                <Activity user={user} />
              ) : (
                user.status || (user.online ? 'Online' : 'Offline')
              )}
            </small>
          </span>
          {unread(user.id) > 0 && <span className="badge">{unread(user.id)}</span>}
        </button>
        {blocked ? (
          <Ban className="fr-blocked" aria-label="Blocked" />
        ) : (
          <button
            type="button"
            className="fr-round"
            title={'Call ' + user.displayName}
            aria-label={'Call ' + user.displayName}
            onClick={() => onCall(user.id)}
          >
            <Phone />
          </button>
        )}
      </article>
    )
  }
  const group = (title: string, users: User[]) =>
    users.length > 0 && (
      <section>
        <h3>
          {title} <span>{users.length}</span>
        </h3>
        <div className="fr-grid">{users.map(card)}</div>
      </section>
    )
  /* A request, received or sent: the person and the answer side by side. */
  const ask = (title: string, users: User[], received: boolean) =>
    users.length > 0 && (
      <section>
        <h3>
          {title} <span>{users.length}</span>
        </h3>
        <div className="fr-grid">
          {users.map((user) => (
            <article className="fr-card fr-ask" key={user.id} data-received={received || undefined}>
              <button
                type="button"
                className="person"
                data-member-id={user.id}
                aria-haspopup="dialog"
                onClick={() => onProfile(user.id)}
              >
                <span className="portrait">
                  <Avatar user={user} size={42} />
                </span>
                <span className="details">
                  <b>
                    <DisplayName user={user} />
                  </b>
                  <small>{received ? 'Wants to be friends' : 'Waiting for an answer'}</small>
                </span>
              </button>
              {received && (
                <button
                  type="button"
                  className="fr-round fr-yes"
                  title="Accept request"
                  aria-label={'Accept request from ' + user.displayName}
                  onClick={() => onAccept(user)}
                >
                  <Check />
                </button>
              )}
              <button
                type="button"
                className="fr-round"
                title={received ? 'Decline request' : 'Cancel request'}
                aria-label={(received ? 'Decline request from ' : 'Cancel request to ') + user.displayName}
                onClick={() => onRemove(user.id)}
              >
                <X />
              </button>
            </article>
          ))}
        </div>
      </section>
    )
  return (
    <section className="ld-pane fr-pane" aria-label="Friends">
      <div className="fr">
        <header>
          <div>
            <h2>Friends</h2>
            <p>{here ? here + ' online now' : 'Nobody is online now'}</p>
          </div>
          <label className="fr-search">
            <Search aria-hidden />
            <input
              type="search"
              placeholder="Find a person"
              aria-label="Find a person"
              value={query}
              onChange={(e) => search(e.currentTarget.value)}
            />
          </label>
          <button type="button" className="fr-add" title="Add a friend" onClick={onAdd}>
            <UserPlus />
            <span>Add a friend</span>
          </button>
        </header>
        <div className="fr-list">
          {ask('Requests', requests, true)}
          {group('New messages', news)}
          {group('Online', read(online))}
          {group('Offline', read(friends.filter((u) => !u.online)))}
          {group('Other conversations', read(others))}
          {ask('Sent', sent, false)}
          {(empty || (!!words && ![requests, friends, others, sent].some((list) => list.length))) && (
            <div className="fr-empty">
              <Users aria-hidden />
              <h3>{empty ? 'Find your friends' : 'Nobody found'}</h3>
              <p>{empty ? 'Add somebody by username. Then you can write and call.' : 'Try another name.'}</p>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
