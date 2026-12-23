import { promisify } from 'node:util'
import { scrypt } from 'node:crypto'
const hashPassword = promisify(scrypt)

export function administration({
  db,
  all,
  get,
  run,
  transaction,
  events,
  looks,
  fleet,
  diagnostics,
  entitlements,
  subscriptions,
  portal,
  traffic,
  id,
  text,
  random,
  requireValue: check,
  api,
  member,
  createServer,
  failures,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS suspended(userId INTEGER PRIMARY KEY REFERENCES users);
    CREATE TABLE IF NOT EXISTS admin_log(id INTEGER PRIMARY KEY, at INTEGER, actor INTEGER, operation TEXT, target TEXT);
    CREATE TABLE IF NOT EXISTS admin_sessions(hash TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE);
  `)
  const owner = () => get("SELECT userId FROM members WHERE role='owner' ORDER BY serverId LIMIT 1")?.userId
  function guard(session) {
    check(
      session.userId === owner() &&
        get(
          'SELECT 1 FROM admin_sessions a JOIN sessions s USING(hash) WHERE hash=? AND expires>?',
          session.hash,
          Date.now(),
        ),
      'Sign in with the current Lucid owner account.',
      403,
    )
  }
  function buildServerList(fleetReport = fleet.report()) {
    const list = []
    for (const c of fleetReport.cores || []) {
      list.push({
        kind: 'core',
        id: c.id,
        name: c.name || (c.id === 0 ? 'Core' : `Core #${c.id}`),
        host: c.host || '',
        region: c.region || '',
        online: !!c.online,
        primary: !!c.primary || c.id === 0,
      })
    }
    for (const n of fleetReport.nodes || []) {
      if (n.id === 0) continue
      list.push({
        kind: 'node',
        id: n.id,
        name: n.name || `Node #${n.id}`,
        host: n.host || '',
        region: n.region || '',
        online: !!n.online,
        primary: false,
      })
    }
    return list
  }
  function enrichTrafficUsers(rep) {
    if (!rep || !Array.isArray(rep.users)) return rep
    for (const u of rep.users) {
      const role = entitlements ? entitlements.userRole(u.userId) : null
      u.roleId = role?.id ?? 'user'
    }
    return rep
  }
  function dashboard() {
    const users = all(
      `SELECT u.id,username,displayName,status,joined,vip,expires AS passUntil,
      EXISTS(SELECT 1 FROM suspended WHERE userId=u.id) AS suspended,
      (SELECT count(*) FROM sessions WHERE userId=u.id AND expires>?) AS sessions
      FROM users u LEFT JOIN people p ON u.id=p.userId LEFT JOIN passes t ON u.id=t.userId AND expires>? ORDER BY u.id`,
      Date.now(),
      Date.now(),
    )
    const files = new Map(
      all(
        'SELECT userId,sum(size) bytes FROM large_files JOIN messages ON messageId=messages.id GROUP BY userId',
      ).map((r) => [r.userId, r.bytes]),
    )
    const overrides = entitlements ? entitlements.allUserOverrides() : new Map()
    const paid = subscriptions.byUser()
    for (const user of users) {
      const role = entitlements ? entitlements.userRole(user.id) : null
      Object.assign(user, events.presence(user.id), {
        bytes: files.get(user.id) ?? 0,
        roleId: role?.id ?? 'user',
        permanentRoleId: entitlements ? entitlements.permanentRoleId(user.id) : 'user',
        role: entitlements ? entitlements.roleBadge(role) : null,
        featureOverrides: overrides.get(user.id) ?? {},
        subscriptions: paid.get(user.id) ?? [],
      })
    }
    const servers = all(
      "SELECT id,name,invite,(SELECT userId FROM members WHERE serverId=s.id AND role='owner') AS owner FROM servers s ORDER BY id",
    )
    for (const s of servers) {
      s.members = all(
        'SELECT userId,role,(SELECT count(*) FROM boosts b WHERE b.userId=m.userId AND b.serverId=m.serverId) boosts FROM members m WHERE serverId=?',
        s.id,
      )
      s.channels = all('SELECT id,name,type FROM channels WHERE serverId=?', s.id)
      s.nodeId = fleet.route(s.id)
    }
    const fleetReport = fleet.report()
    let trafficSummary = null
    if (traffic) {
      const serverList = buildServerList(fleetReport)
      const todayRep = traffic.report({ range: 'today', servers: serverList })
      const allRep = traffic.report({ range: 'all', servers: serverList })
      trafficSummary = {
        today: todayRep.totals,
        lifetime: allRep.totals,
        generatedAt: allRep.generatedAt,
      }
    }
    return {
      users,
      owner: owner(),
      servers,
      nodes: fleetReport.nodes,
      cores: fleetReport.cores,
      updateOrigin: fleetReport.updateOrigin,
      trafficPriority: fleetReport.trafficPriority,
      trafficSummary,
      coreVersion: events.coreVersion?.() || '',
      coreHash: events.coreHash?.() || '',
      coreName: fleet.coreName(),
      coreSync: events.coreSync?.() ?? null,
      roles: entitlements ? entitlements.listRoles() : [],
      // Tells the panel that this core has subscriptions and activation codes.
      subscriptions: true,
      diagnostics: diagnostics ? diagnostics.list(40) : [],
      log: all('SELECT * FROM admin_log ORDER BY id DESC LIMIT 100'),
    }
  }
  function end(uid) {
    for (const { id: cid } of all(
      "SELECT id FROM channels WHERE type!='text' AND (a=? OR b=? OR serverId IN (SELECT serverId FROM members WHERE userId=?))",
      uid,
      uid,
      uid,
    )) {
      if (events.inRoom(uid, cid) || fleet.allowed(uid, cid, fleet.assigned(cid))) events.kick(uid, [cid])
    }
    for (const row of all('DELETE FROM sessions WHERE userId=? RETURNING hash', uid)) events.logout(row.hash)
  }
  async function admin(session, b) {
    guard(session)
    const op = b.op
    if (op === 'dashboard') return dashboard()
    if (op === 'probeCores') {
      await fleet.probeCores()
      return { cores: fleet.report().cores }
    }
    if (op === 'syncUpdatesNow') {
      const sync = await fleet.manage('syncUpdatesNow', b)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        'Sync updates',
      )
      return { sync: sync || events.coreSync?.() || null }
    }
    if (op === 'codesList') return { codes: subscriptions.listCodes() }
    if (op === 'diagnosticsList') return { reports: diagnostics ? diagnostics.list(b.limit) : [] }
    if (op === 'diagnosticsGet') {
      check(diagnostics, 'Diagnostics unavailable.', 501)
      return diagnostics.detail(b.reportId)
    }
    if (op === 'diagnosticsClear') {
      check(diagnostics, 'Diagnostics unavailable.', 501)
      diagnostics.clear()
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        'All diagnostic reports',
      )
      return {}
    }
    if (op === 'traffic') {
      check(traffic, 'Traffic accounting unavailable.', 501)
      const range = ['today', '7d', 'month', '30d', 'all'].includes(b.range) ? b.range : 'all'
      return enrichTrafficUsers(traffic.report({ range, servers: buildServerList() }))
    }
    if (op === 'trafficReset') {
      check(traffic, 'Traffic accounting unavailable.', 501)
      const kind = b.kind || 'all'
      check(kind === 'all' || kind === 'core' || kind === 'node', 'Invalid reset scope.')
      let targetId = null
      if (kind !== 'all') {
        check(b.id != null && b.id !== '', 'Invalid server ID.')
        targetId = Number(b.id)
        check(Number.isSafeInteger(targetId) && targetId >= 0, 'Invalid server ID.')
      }
      traffic.reset({ kind, id: targetId })
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        kind === 'all' ? 'All traffic' : `${kind}:${targetId}`,
      )
      const range = ['today', '7d', 'month', '30d', 'all'].includes(b.range) ? b.range : 'all'
      return enrichTrafficUsers(traffic.report({ range, servers: buildServerList() }))
    }
    if (op === 'portalGet') {
      check(portal, 'Portal unavailable.', 501)
      return portal.adminState()
    }
    if (op === 'portalLaunchSettings') {
      check(portal, 'Portal unavailable.', 501)
      const saved = portal.setLaunchSettings(b)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `${saved.mode} · ${saved.intervalMs}ms`,
      )
      return portal.adminState()
    }
    if (op === 'portalPhraseSave') {
      check(portal, 'Portal unavailable.', 501)
      const saved = portal.savePhrase(b)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `Phrase ${saved.id}`,
      )
      return portal.adminState()
    }
    if (op === 'portalPhraseDelete') {
      check(portal, 'Portal unavailable.', 501)
      portal.deletePhrase(b.id)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `Phrase ${b.id}`,
      )
      return portal.adminState()
    }
    if (op === 'portalPhraseReorder') {
      check(portal, 'Portal unavailable.', 501)
      portal.reorderPhrases(b.order)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `Phrases (${Array.isArray(b.order) ? b.order.length : 0})`,
      )
      return portal.adminState()
    }
    if (op === 'portalPhraseResetDefaults') {
      check(portal, 'Portal unavailable.', 501)
      portal.resetDefaultPhrases(b)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        b.replaceAll ? 'Reset all phrases' : 'Restore default phrases',
      )
      return portal.adminState()
    }
    if (op === 'portalItemSave') {
      check(portal, 'Portal unavailable.', 501)
      const saved = portal.saveItem(b)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `${saved.section}:${saved.id}`,
      )
      return portal.adminState()
    }
    if (op === 'portalItemDelete') {
      check(portal, 'Portal unavailable.', 501)
      portal.deleteItem(b.id)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `Item ${b.id}`,
      )
      return portal.adminState()
    }
    if (op === 'portalItemToggleNew') {
      check(portal, 'Portal unavailable.', 501)
      portal.toggleItemNew(b.id, b.isNew, b.newUntil)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `Item ${b.id} (${b.isNew ? 'NEW' : 'clear'})`,
      )
      return portal.adminState()
    }
    if (op === 'portalAssetUpload') {
      check(portal, 'Portal unavailable.', 501)
      const asset = portal.uploadAsset(b)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `Asset ${asset.id}`,
      )
      return asset
    }
    if (op === 'portalAssetDelete') {
      check(portal, 'Portal unavailable.', 501)
      portal.deleteAsset(b.id)
      run(
        'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
        Date.now(),
        session.userId,
        op,
        `Asset ${b.id}`,
      )
      return portal.adminState()
    }
    const sid = b.serverId,
      uid = b.userId
    const server =
      sid == null ? null : get("SELECT userId FROM members WHERE serverId=? AND role='owner'", id(sid))
    const user = uid == null ? null : get('SELECT username FROM users WHERE id=?', id(uid))
    if (sid != null) check(server, 'Community not found.')
    if (uid != null) check(user, 'Account not found.')
    let extraTarget = ''
    let result = {}
    if (
      [
        'nodeAdd',
        'nodeToggle',
        'nodeRemove',
        'nodeRename',
        'updates',
        'coreAdd',
        'coreRename',
        'coreUpdate',
        'coreToggle',
        'coreRemove',
        'setUpdateOrigin',
        'setServerMeta',
      ].includes(op)
    ) {
      fleet.manage(op, b)
      if (op === 'coreAdd' && b.host) extraTarget = 'Core ' + b.host
      else if (op === 'setUpdateOrigin') extraTarget = 'Origin ' + b.kind + ' ' + b.id
      else if (op === 'setServerMeta') extraTarget = 'Meta ' + b.kind + ' ' + b.id
    } else if (op === 'roleCreate') {
      const created = entitlements.createRole(b)
      extraTarget = 'Role ' + created.name
    } else if (op === 'roleUpdate') {
      const updated = entitlements.updateRole(b)
      extraTarget = 'Role ' + updated.name
    } else if (op === 'roleDelete') {
      const removed = entitlements.deleteRole(b)
      extraTarget = 'Role ' + removed
    } else if (op === 'roleRestoreDefaults') {
      entitlements.restoreDefaultRoles()
      extraTarget = 'Default roles'
    } else if (op === 'codesCreate') {
      const created = subscriptions.createCodes(b)
      result = { codes: created.codes }
      extraTarget = created.summary
    } else if (op === 'codeRevoke') {
      subscriptions.revokeCode(b)
      extraTarget = 'Code ' + b.codeId
    } else if (op === 'password' || op === 'create') {
      check(
        typeof b.password === 'string' && b.password.length >= 8 && b.password.length <= 256,
        'Use 8–256 password characters.',
      )
      const salt = random(16),
        hash = await hashPassword(b.password, salt, 64)
      guard(session)
      if (op === 'create') {
        check(server && member(server.userId, sid) === 'owner', 'Select an existing community.')
        const name = text(b.username, 32, 2)
        check(
          /^[A-Za-z0-9._-]+$/.test(name) && !get('SELECT 1 FROM users WHERE username=?', name),
          'Invalid or duplicate username.',
        )
        transaction(() => {
          const key = run(
            'INSERT INTO users(username,displayName,salt,hash) VALUES(?,?,?,?)',
            name,
            name,
            salt,
            hash,
          ).lastInsertRowid
          run('INSERT INTO people(userId,joined) VALUES(?,?)', key, Date.now())
          run("INSERT INTO members VALUES(?,?,'member')", sid, key)
        })
      } else {
        check(user && uid !== owner(), 'Change your own password in Lucid.')
        run('UPDATE users SET salt=?,hash=? WHERE id=?', salt, hash, uid)
        failures.delete(user.username.toLowerCase())
        end(uid)
      }
    } else if (op === 'community') {
      check(user && !get('SELECT 1 FROM suspended WHERE userId=?', uid), 'Choose an active owner.')
      transaction(() => createServer(uid, text(b.name)))
    } else if (op === 'invite') {
      check(server)
      run('UPDATE servers SET invite=? WHERE id=?', random(16), sid)
    } else if (
      [
        'role',
        'kick',
        'transfer',
        'editServer',
        'deleteServer',
        'createChannel',
        'deleteChannel',
        'editChannel',
      ].includes(op)
    ) {
      check(server)
      if (op === 'transfer')
        check(!get('SELECT 1 FROM suspended WHERE userId=?', id(uid)), 'Account is suspended.')
      if (op === 'editChannel' || op === 'deleteChannel')
        check(get('SELECT 1 FROM channels WHERE id=? AND serverId=?', id(b.channelId), sid))
      await api({ userId: server.userId }, op, b)
    } else {
      check(user, 'Choose an account.')
      switch (op) {
        case 'profile':
          looks.update(uid, { displayName: b.displayName, status: b.status }, true)
          break
        case 'clearProfile':
          if (sid) looks.update(uid, { scope: 'server', serverId: sid, reset: true }, true)
          else
            transaction(() => {
              run('DELETE FROM profiles WHERE userId=?', uid)
              run("UPDATE users SET displayName=username,status='' WHERE id=?", uid)
            })
          break
        case 'vip':
          looks.grant(owner(), b)
          break
        case 'userRole':
          extraTarget = 'Role ' + entitlements.assignRole(uid, b.roleId)
          looks.revokeStyle(uid)
          break
        case 'userFeatureOverride':
          entitlements.setUserOverrides(uid, b)
          extraTarget = b.feature ? 'Feature ' + b.feature : 'Feature overrides'
          looks.revokeStyle(uid)
          break
        case 'userFeatureReset':
          entitlements.resetUserOverrides(uid)
          extraTarget = 'Reset overrides'
          looks.revokeStyle(uid)
          break
        case 'subscriptionGrant':
          extraTarget = subscriptions.grant(uid, b)
          break
        case 'subscriptionEnd':
          extraTarget = subscriptions.end(uid, b)
          break
        case 'pass':
          check(
            uid !== owner() && !get('SELECT 1 FROM people WHERE userId=? AND vip=1', uid),
            'Already permanent VIP.',
          )
          if (b.revoke) run('DELETE FROM passes WHERE userId=?', uid)
          else run('INSERT OR REPLACE INTO passes VALUES(?,?,?)', owner(), uid, Date.now() + 14 * 86400000)
          break
        case 'boost':
          looks.boost(uid, b, true)
          break
        case 'addMember':
          check(server && !member(uid, sid), 'Already a member.')
          run("INSERT INTO members VALUES(?,?,'member')", sid, uid)
          break
        case 'unlock':
          failures.delete(user.username.toLowerCase())
          break
        case 'disconnect': {
          const cid = events.presence(uid).voice?.voiceId
          if (cid) events.kick(uid, [cid])
          break
        }
        case 'suspend':
          check(uid !== owner(), 'Cannot suspend the Lucid owner.')
          run('INSERT OR IGNORE INTO suspended VALUES(?)', uid)
          end(uid)
          break
        case 'resume':
          run('DELETE FROM suspended WHERE userId=?', uid)
          break
        case 'logout':
          end(uid)
          break
        default:
          check(false, 'Unknown operation.')
      }
    }
    const target = [
      uid && 'User ' + uid,
      sid && 'Community ' + sid,
      b.nodeId != null && 'Node ' + b.nodeId,
      b.coreId != null && 'Core ' + b.coreId,
      op === 'nodeAdd' && b.host,
      op === 'create' && b.username,
      extraTarget,
    ]
      .filter(Boolean)
      .join(' · ')
    run(
      'INSERT INTO admin_log(at,actor,operation,target) VALUES(?,?,?,?)',
      Date.now(),
      session.userId,
      op,
      target,
    )
    events.changed()
    events.accessChanged?.()
    return result
  }
  return { owner, admin }
}
