/**
 * adrian-inject-context host plugin.
 *
 * Single Loader row (see ../cordis.patch.yml) mounting this module.
 *
 *  1. agent/pre-step waterfall — the dsh-agent-instructions pattern — splices
 *     this plugin's OWN independently-sourced user-role message
 *     ({ kind: 'plugin:adrian-inject-context:lessons' }) right AFTER
 *     the last GENUINE user message (a user-role row counts as the turn's
 *     message only when its source kind is 'user'; every other producer —
 *     the runtime-context snapshot, agent instructions, tool and model rows —
 *     declares its own kind and is skipped) of every NON-EMPTY entering
 *     batch, so the
 *     request order per turn is system prompt, the turn user message,
 *     adrian-inject-context:lessons, everything else. A batch with no
 *     user-role message receives the row at the batch boundary (index 0).
 *     Never injects into an empty batch: that is the agent loop's turn-close
 *     signal, and filling it would resurrect a finished turn.
 *  2. Store schema v2 at $DSH_HOME/adrian-inject-context.json:
 *     { version: 2, mode: 'simple' | 'advanced',
 *       simple: { lessons: [{id, text, enabled, everyTurn}] },
 *       advanced: { lessons: [{id, text, enabled, everyTurn}] } }
 *     everyTurn (v0.3.0, additive — no schema bump): entries missing the
 *     field default to true. enabled=true + everyTurn=true => injected at
 *     EVERY turn, right after the user message (legacy behavior);
 *     enabled=true + everyTurn=false
 *     => injected only at the START of a session (its first turn), never
 *     again. Prior once-injection is detected from the session's existing
 *     sourced-message surface (restart-safe) plus in-memory per-session
 *     tracking while the process lives.
 *     The ACTIVE mode's dataset exclusively feeds the "Remember:" block; the
 *     other dataset is inert. v1 files ({"lessons":[...]}) migrate on first
 *     read to v2 with mode 'simple' and the old list under simple.lessons;
 *     seeding still happens only when the file is missing. Fresh read on every
 *     step; empty/all-disabled active dataset injects nothing.
 *  3. NO systemPrompt.section() and NO systemPrompt.context(): the system
 *     prompt and the shared runtime-context snapshot stay completely
 *     untouched.
 *  4. Host routes /adrian-inject-context/data and /save for the Settings
 *     section, plus a /prompt debug probe proving the guarantees.
 *
 * Only ctx APIs and standard globals are used (no cordis/dsh-* runtime
 * imports), so this module shares the host process's live instances.
 */

export const name = 'adrian-inject-context'

const NS = 'adrian-inject-context'
const SOURCE_NAME = NS + ':lessons'
// DSH Session format v4 RETIRED the catch-all `{ kind: 'plugin', plugin }`
// source wrapper. Live admission now refuses that exact kind outright
// (dsh-session-format-v3-to-v4/lib/index.js:126), and the refusal is fatal:
// SessionFormatError aborts the whole turn with "format v4 message requires a
// producer-owned source kind". The sanctioned v4 identity for a third-party
// producer is the `plugin:<name>` kind that the shipped v3->v4 migration itself
// derives for exactly this case (producerKind fallback, same file :88). Using
// it keeps live rows and migrated historical rows on ONE identity, so the
// surface scan below recognises rows written by either.
const SOURCE_KIND = 'plugin:' + SOURCE_NAME
const HEADER = 'Remember:'
const DATA_ROUTE = '/' + NS + '/data'
const SAVE_ROUTE = '/' + NS + '/save'
const PROBE_ROUTE = '/' + NS + '/prompt'

// The store sits in the harness home (~/.dsh by default, $DSH_HOME when set),
// outside any session workspace, so a workspace-write default fence would deny
// it. This plugin writes exactly one resolved target (the store file) and
// stamps the per-call policy the fs seam reserves for trusted host-side
// callers — the same stamp the tool layer applies after an approved escalation.
const STORE_WRITE_POLICY = { mode: 'danger-full-access', workspaceRoot: '' }

export function apply(ctx) {
  // Loader-loaded plugins must DECLARE every service they touch via inject —
  // the dynamic-mount façade hid this requirement. First-party form (dshmarket:
  // ctx.inject(['webServer', 'loader'], …)): the callback receives a fiber
  // context with those services declared, parked until they are available.
  // Audit of every ctx.<service> access in this file: ctx.fs (resolve/
  // readText/stat/writeText) and ctx.webServer (register/host/port) — both
  // declared here; ctx.get('dshHomePath') and ctx.get('systemPrompt') use the
  // declaration-free optional lookup; ctx.on and ctx.effect are lifecycle
  // verbs, not services.
  ctx.inject(['webServer', 'fs'], async (hostCtx) => {
  const ctx = hostCtx

  // The store lives in the harness home (~/.dsh by default, $DSH_HOME when
  // set) so it outlives any single profile boot. Resolved through the
  // dshHomePath value dsh-app-boot provides on the root context.
  const dshHomePath = ctx.get('dshHomePath')
  if (typeof dshHomePath !== 'function') {
    throw new Error(NS + ': the dshHomePath provided value is unavailable on this host context')
  }
  const storePath = dshHomePath('adrian-inject-context.json')

  function seedDocument() {
    return JSON.stringify({
      version: 2,
      mode: 'simple',
      simple: { lessons: [{ id: 1, text: 'Always confirm before deleting files.', enabled: true, everyTurn: true }] },
      advanced: { lessons: [] }
    }, null, 2) + '\n'
  }

  function emptyStore() {
    return { version: 2, mode: 'simple', simple: { lessons: [] }, advanced: { lessons: [] } }
  }

  // Coerce one dataset's raw list into canonical rows: text string, enabled
  // boolean, per-entry everyTurn boolean (v0.3.0, additive — missing field
  // defaults to true, i.e. the legacy every-turn behavior), unique numeric
  // ids WITHIN the dataset (existing unique ids are preserved; missing or
  // duplicated ones get fresh numbers above the max).
  function normalizeDataset(source) {
    const claimed = new Set()
    let max = 0
    const kept = []
    for (const row of source) {
      if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
      const hasId = typeof row.id === 'number' && Number.isFinite(row.id) && row.id >= 0 && !claimed.has(row.id)
      if (hasId) {
        claimed.add(row.id)
        if (row.id > max) max = row.id
      }
      kept.push({ hasId: hasId, id: hasId ? row.id : -1, text: typeof row.text === 'string' ? row.text : String(row.text === undefined ? '' : row.text), enabled: row.enabled === true, everyTurn: row.everyTurn !== false })
    }
    let next = max + 1
    for (const row of kept) {
      if (row.hasId) continue
      while (claimed.has(next)) next = next + 1
      claimed.add(next)
      row.id = next
    }
    return kept.map(function (row) { return { id: row.id, text: row.text, enabled: row.enabled, everyTurn: row.everyTurn } })
  }

  function datasetOf(value) {
    return value !== null && typeof value === 'object' && Array.isArray(value.lessons) ? value.lessons : null
  }

  // Coerce any parsed store into canonical v2. v1 ({"lessons":[...]}) becomes
  // { mode 'simple', simple: old list, advanced: [] } — never loses rows.
  function normalizeStore(parsed) {
    const store = emptyStore()
    if (parsed === null || typeof parsed !== 'object') return store
    if (parsed.version === 2) {
      store.mode = parsed.mode === 'advanced' ? 'advanced' : 'simple'
      const simple = datasetOf(parsed.simple)
      const advanced = datasetOf(parsed.advanced)
      store.simple.lessons = normalizeDataset(simple === null ? [] : simple)
      store.advanced.lessons = normalizeDataset(advanced === null ? [] : advanced)
      return store
    }
    if (Array.isArray(parsed.lessons)) {
      store.simple.lessons = normalizeDataset(parsed.lessons)
      return store
    }
    return store
  }

  function serializeStore(store) {
    return JSON.stringify(store, null, 2) + '\n'
  }

  // Always read fresh from disk: no watcher, no cache. A v1 file is migrated
  // (and the migration persisted immediately, so the upgrade survives even
  // without a later save). Any read or parse failure yields an empty store so
  // a missing or corrupt file contributes nothing instead of breaking a step.
  async function readStore() {
    try {
      const target = await ctx.fs.resolve(storePath)
      const raw = await ctx.fs.readText(target)
      const parsed = JSON.parse(raw)
      const store = normalizeStore(parsed)
      if (parsed === null || typeof parsed !== 'object' || parsed.version !== 2) {
        try {
          await ctx.fs.writeText(target, serializeStore(store), undefined, undefined, STORE_WRITE_POLICY)
          console.log(NS + ': migrated store to schema v2 at ' + storePath)
        } catch (error) {
          console.error(NS + ': store migration persist failed:', error instanceof Error ? error.message : String(error))
        }
      }
      return store
    } catch (error) {
      return emptyStore()
    }
  }

  function activeLessons(store) {
    const dataset = store.mode === 'advanced' ? store.advanced : store.simple
    return dataset !== null && typeof dataset === 'object' && Array.isArray(dataset.lessons) ? dataset.lessons : []
  }

  // Compose the Remember: block for one step of one session: every enabled
  // everyTurn entry, plus enabled once-entries not yet injected into THIS
  // session. Per-session state is created on FIRST SIGHT of the session and
  // seeded from its persisted surface (restart-safety: a session restored
  // after a restart already carries its once-entries); after that the living
  // set alone decides, so an entry unticked mid-session appears exactly once
  // more and is then suppressed for the rest of the session.
  // Returns { block, onceIds } — block '' means inject nothing; onceIds are
  // the once-entry ids the block carries, to be recorded after injection.
  function composeBlock(store, agent) {
    const session = agent.session
    const firstSight = onceInjectedBySession.get(session) === undefined
    const onceSet = onceSetFor(session)
    const surfaceTexts = scanSurface(agent).texts
    const lines = []
    const onceIds = []
    for (const entry of activeLessons(store)) {
      if (entry.enabled !== true) continue
      const text = typeof entry.text === 'string' ? entry.text : String(entry.text === undefined ? '' : entry.text)
      if (text.trim().length === 0) continue
      if (entry.everyTurn === false) {
        if (firstSight && surfaceHasEntry(surfaceTexts, text)) {
          onceSet.add(entry.id) // delivered in an earlier process; never again
          continue
        }
        if (onceSet.has(entry.id)) continue
        onceIds.push(entry.id)
      }
      lines.push('- ' + text)
    }
    if (lines.length === 0) return { block: '', onceIds: [] }
    return { block: HEADER + '\n' + lines.join('\n'), onceIds: onceIds }
  }

  function recordOnce(agent, onceIds) {
    if (onceIds.length === 0) return
    const onceSet = onceSetFor(agent.session)
    for (const id of onceIds) onceSet.add(id)
  }

  function readBody(req, limit) {
    return new Promise(function (resolve, reject) {
      const decoder = new TextDecoder()
      let body = ''
      let size = 0
      let done = false
      req.on('error', function (error) {
        if (done) return
        done = true
        reject(error)
      })
      req.on('data', function (chunk) {
        if (done) return
        size += chunk.length
        if (size > limit) {
          done = true
          reject(new Error('request body exceeds ' + limit + ' bytes'))
          req.destroy()
          return
        }
        body += decoder.decode(chunk, { stream: true })
      })
      req.on('end', function () {
        if (done) return
        done = true
        resolve(body + decoder.decode())
      })
    })
  }

  function sendJson(res, status, value) {
    const body = JSON.stringify(value)
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(body)
  }

  // -----------------------------------------------------------------------
  // Injection mechanism: the agent/pre-step waterfall — the same pattern
  // dsh-agent-instructions uses. NO systemPrompt.section() and NO
  // systemPrompt.context(): the system prompt and the shared runtime-context
  // snapshot stay completely untouched. After the default decision (which
  // appends the runtime-context snapshot message last) this listener SPLICES
  // this plugin's own independently-sourced user-role message right AFTER the
  // last genuine user-role message of the entering batch (plugin, tool, and
  // model rows carry the user role too and are skipped), so the appended surface
  // order behind the system prompt is [user message(s), adrian row, snapshot,
  // ...]. A batch with no user-role message receives the row at the batch
  // boundary (index 0). The message source is
  // { kind: 'plugin:adrian-inject-context:lessons' } — the v4 producer-owned
  // form of the retired { kind: 'plugin', plugin } wrapper. Fresh store
  // read on every step; empty/all-disabled active dataset => nothing injected.
  //
  // Emission rule — inject ONLY into a batch that is already non-empty: an
  // empty entering batch is the agent loop's turn-completion signal, and
  // filling it would resurrect a finished turn. Non-empty batches are the
  // legitimate entry points (turn boundaries with claimed user input, and
  // mid-turn steps where a snapshot or another listener already contributes).
  // Within those, a fresh row is emitted at every turn boundary and whenever
  // the block changed or no current row exists.
  // -----------------------------------------------------------------------

  function firstText(message) {
    if (message === null || typeof message !== 'object' || !Array.isArray(message.content)) return ''
    for (const block of message.content) {
      if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') return block.text
    }
    return ''
  }

  function describeSource(message) {
    const source = message === null || typeof message !== 'object' ? undefined : message.source
    if (source === null || typeof source !== 'object') return 'unknown'
    if (source.kind === 'plugin') return 'plugin:' + String(source.plugin)
    if (source.kind === 'tool') return 'tool-result'
    if (source.kind === 'model') return 'model'
    if (source.kind === 'user') return 'user'
    if (typeof source.kind === 'string') return String(source.kind)
    return 'unknown'
  }

  function isMine(message) {
    const source = message === null || typeof message !== 'object' ? undefined : message.source
    if (source === null || typeof source !== 'object') return false
    if (source.kind === SOURCE_KIND) return true
    // Rows persisted before the v4 migration rewrote them. The migration maps
    // `{ kind: 'plugin', plugin: SOURCE_NAME }` onto SOURCE_KIND, so this arm
    // only has to cover a session still holding pre-migration rows in memory.
    return source.kind === 'plugin' && source.plugin === SOURCE_NAME
  }

  // Newest adrian row currently on the agent's request surface (compaction may
  // have pruned older ones; the scan reflects exactly that). Every adrian row
  // text seen is returned too — that surface is the restart-safe record of
  // which once-entries this session already carries.
  function scanSurface(agent) {
    const session = agent.session
    const texts = []
    let found = undefined
    let count = 0
    for (const seq of session.surface.nodes) {
      const event = session.eventAt(seq)
      if (event === undefined || event.type !== 'user/message') continue
      const message = event.data
      if (!isMine(message)) continue
      count += 1
      const text = firstText(message)
      texts.push(text)
      found = { seq: seq, text: text }
    }
    return { found: found, count: count, texts: texts }
  }

  // A once-entry counts as already injected when its rendered bullet text
  // appears in ANY adrian row still on the surface (compaction-pruned rows no
  // longer count — the scan reflects exactly what the model can see). This is
  // derived purely from persisted history, so it survives process restarts.
  function surfaceHasEntry(surfaceTexts, entryText) {
    const bullet = '- ' + entryText
    for (const text of surfaceTexts) {
      if (text.indexOf(bullet) !== -1) return true
    }
    return false
  }

  // In-memory per-session tracking of once-entry ids already injected, so a
  // text match is not required within the living process. WeakMap keyed by
  // the session object — no leak, and entries vanish with the session.
  // SEEDED ONCE, on the first sight of a session in this process: at that
  // moment the set is empty, so every once-entry whose text is still on the
  // persisted surface is marked already-injected. That is what makes a
  // process restart NOT re-inject a once-entry a restored session already
  // carries (the surface is the durable record), while a live session — whose
  // set has been maintained since its first step — grants an entry unticked
  // mid-session exactly one further appearance before suppression.
  const onceInjectedBySession = new WeakMap()

  function onceSetFor(session) {
    let set = onceInjectedBySession.get(session)
    if (set === undefined) {
      set = new Set()
      onceInjectedBySession.set(session, set)
    }
    return set
  }
  let idCounter = 0
  function makeMessage(block) {
    idCounter += 1
    const id = NS + '-' + Date.now() + '-' + idCounter + '-' + Math.floor(Math.random() * 1e9).toString(36)
    return {
      id: id,
      role: 'user',
      content: [{ type: 'text', text: block }],
      source: { kind: SOURCE_KIND }
    }
  }

  // The turn's GENUINE user message is the only user-role row whose source kind
  // is 'user' (dsh-api-session-controller/lib/index.js:857). Every other
  // producer of a user-ROLE row — the runtime-context snapshot
  // ('runtime-context'), agent instructions, tool results, model rows, and this
  // plugin's own rows — declares its own kind. Testing for 'user' POSITIVELY,
  // instead of blocklisting the kinds that happen to exist today, is what keeps
  // the splice position correct when the harness adds a producer: an unknown
  // kind is skipped rather than mistaken for the user's message. Blocklisting
  // is exactly how v0.3.2 broke — it knew only 'plugin'/'tool'/'model', so the
  // runtime-context snapshot was counted as the user message and the row landed
  // after the snapshot instead of after the message it answers.
  function isGenuineUserMessage(message) {
    if (message === null || typeof message !== 'object') return false
    if (message.role !== 'user') return false
    const source = message.source
    return source !== null && typeof source === 'object' && source.kind === 'user'
  }

  // The row must sit right AFTER the turn's user message, never at the front of
  // the batch and never after a machine-authored row that merely carries the
  // user role. Return the index just past the LAST genuine user message. A
  // batch with no such message (a mid-turn step that carries only a snapshot)
  // gets index 0: the batch boundary, in front of the snapshot.
  function insertIndexAfterUser(messages) {
    let last = -1
    for (let i = 0; i < messages.length; i++) {
      if (isGenuineUserMessage(messages[i])) last = i
    }
    return last + 1
  }

  // Live agent of the last observed step; held only to read surface leaves for
  // the probe and never serialized.
  let lastAgent = undefined
  const records = []

  function pushRecord(payload, messages, injected, block, note) {
    const batch = []
    for (const message of messages) {
      const preview = firstText(message).replace(/\s+/g, ' ').slice(0, 70)
      batch.push({ role: message.role, source: describeSource(message), adrianRow: isMine(message), preview: preview })
    }
    records.push({
      turn: payload.turn,
      step: payload.step,
      turnBoundary: payload.messages.length > 0,
      injected: injected,
      contextText: block,
      note: note === undefined ? '' : note,
      batchOrder: batch
    })
    if (records.length > 6) records.splice(0, records.length - 6)
  }

  ctx.on('agent/pre-step', async function (payload, next) {
    const decision = await next()
    try {
      if (decision.kind !== 'enter') {
        pushRecord(payload, [], false, '', 'step rejected by a later listener')
        return decision
      }
      const agent = payload.agent
      lastAgent = agent
      const composed = composeBlock(await readStore(), agent)
      const block = composed.block
      const existing = scanSurface(agent)
      const turnBoundary = payload.messages.length > 0
      // Never inject into an empty batch: that is the loop's turn-close
      // signal, and filling it would resurrect a completed turn.
      const canEnter = decision.messages.length > 0
      let inject = false
      if (block !== '' && canEnter) {
        inject = turnBoundary || existing.found === undefined || existing.found.text !== block
      }
      if (!inject) {
        const note = block === '' ? 'nothing to inject this step (none enabled / once-entries already delivered)' : !canEnter ? 'empty entering batch (turn closing) — correctly not injected' : 'row already current'
        // A block identical to the current surface row means the once-entries
        // it carries are already visible to the model — record them so a
        // later text edit does not resurrect them mid-session.
        if (block !== '' && existing.found !== undefined && existing.found.text === block) {
          recordOnce(agent, composed.onceIds)
        }
        pushRecord(payload, decision.messages, false, block, note)
        return decision
      }
      recordOnce(agent, composed.onceIds)
      const row = makeMessage(block)
      const at = insertIndexAfterUser(decision.messages)
      const entered = decision.messages.slice()
      entered.splice(at, 0, row)
      pushRecord(payload, entered, true, block, turnBoundary ? 'spliced after the turn user message (batch index ' + at + ')' : 'block changed / row missing — spliced into a non-empty batch (batch index ' + at + ')')
      return { ...decision, messages: entered }
    } catch (error) {
      console.error(NS + ': pre-step injection failed for one step:', error instanceof Error ? error.message : String(error))
      return decision
    }
  })

  // Store bootstrap: create the file with the seeded entry only when it does
  // not exist yet (v1 files migrate on first read), then log the active mode.
  try {
    const target = await ctx.fs.resolve(storePath)
    const info = await ctx.fs.stat(target)
    if (info === undefined) {
      await ctx.fs.writeText(target, seedDocument(), { kind: 'createIfAbsent' }, undefined, STORE_WRITE_POLICY)
      console.log(NS + ': seeded store at ' + storePath)
    }
    const store = await readStore()
    console.log('[' + NS + '] active mode: ' + store.mode + ' (simple: ' + store.simple.lessons.length + ', advanced: ' + store.advanced.lessons.length + ' entries)')
  } catch (error) {
    console.error(NS + ': store bootstrap failed:', error instanceof Error ? error.message : String(error))
  }

  // Data routes for the Settings section. webServer.register only mutates the route tables and
  // returns a disposer, so each route is wrapped in ctx.effect to keep it
  // reversible when this plugin stops.
  ctx.effect(function () {
    return ctx.webServer.register({ kind: 'exact', path: DATA_ROUTE, handler: function (req, res) {
      readStore().then(function (store) {
        sendJson(res, 200, store)
      }, function (error) {
        sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      })
    } })
  }, NS + ': data route')

  // POST /save — accepts { mode?, simple?, advanced? }: any dataset supplied
  // as { lessons: [...] } replaces that dataset; a valid mode replaces the
  // mode; anything absent keeps its current value. Writes the whole v2 store
  // atomically (single write) and returns the canonical result.
  ctx.effect(function () {
    return ctx.webServer.register({ kind: 'exact', path: SAVE_ROUTE, handler: function (req, res) {
      Promise.resolve().then(function () { return readBody(req, 1024 * 1024) }).then(function (body) {
        let parsed
        try {
          parsed = body.trim().length === 0 ? {} : JSON.parse(body)
        } catch (error) {
          sendJson(res, 400, { error: 'request body is not valid JSON: ' + (error instanceof Error ? error.message : String(error)) })
          return null
        }
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          sendJson(res, 400, { error: 'request body must be a JSON object: { mode, simple, advanced }' })
          return null
        }
        return readStore().then(function (store) {
          if (parsed.mode === 'simple' || parsed.mode === 'advanced') store.mode = parsed.mode
          const simple = datasetOf(parsed.simple)
          const advanced = datasetOf(parsed.advanced)
          if (simple !== null) store.simple.lessons = normalizeDataset(simple)
          if (advanced !== null) store.advanced.lessons = normalizeDataset(advanced)
          return store
        })
      }).then(function (store) {
        if (store === null) return
        return ctx.fs.resolve(storePath).then(function (target) {
          return ctx.fs.writeText(target, serializeStore(store), undefined, undefined, STORE_WRITE_POLICY)
        }).then(function () {
          sendJson(res, 200, store)
        })
      }).catch(function (error) {
        sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      })
    } })
  }, NS + ': save route')

  // Debug probe: proves (a) the assembled system prompt contains no adrian
  // section and no injected-block text, (b) the shared runtime-context
  // snapshot contains no adrian contribution and no injected-block text, and
  // (c) the separate sourced message exists with the current block, plus the
  // numbered request-message order, the neighbor proof of the row position,
  // and the store's mode/counts.
  ctx.effect(function () {
    return ctx.webServer.register({ kind: 'exact', path: PROBE_ROUTE, handler: function (req, res) {
      const systemPrompt = ctx.get('systemPrompt')
      Promise.resolve().then(function () {
        return systemPrompt === undefined ? undefined : systemPrompt.assemble()
      }).then(function (assembly) {
        return readStore().then(function (store) {
          const active = activeLessons(store)
          let activeEnabled = 0
          let activeEveryTurn = 0
          let activeOnce = 0
          for (const entry of active) {
            if (entry.enabled !== true || entry.text.trim().length === 0) continue
            activeEnabled += 1
            if (entry.everyTurn === false) activeOnce += 1
            else activeEveryTurn += 1
          }
          const report = {
            plugin: NS,
            sourceName: SOURCE_NAME,
            sourceKind: SOURCE_KIND,
            header: HEADER,
            mechanism: 'agent/pre-step entering-batch splice AFTER the turn user message (dsh-agent-instructions pattern); no systemPrompt.section(), no systemPrompt.context(); never injected into an empty (turn-closing) batch; per-entry everyTurn — unticked entries inject only on a session\'s first turn and are then suppressed by in-memory per-session tracking plus persisted-surface detection',
            store: {
              schema: 2,
              mode: store.mode,
              simpleEntries: store.simple.lessons.length,
              advancedEntries: store.advanced.lessons.length,
              activeEntries: active.length,
              activeEnabled: activeEnabled,
              activeEveryTurn: activeEveryTurn,
              activeOnce: activeOnce
            }
          }
          if (assembly === undefined) {
            report.systemPrompt = { available: false }
          } else {
            const sectionNames = []
            let adrianSections = 0
            let blockTextInSections = 0
            for (const section of assembly.sections) {
              sectionNames.push(section.name)
              if (section.name.indexOf(NS) !== -1) adrianSections += 1
              if (section.text.indexOf(HEADER) !== -1) blockTextInSections += 1
            }
            const contextNames = []
            let adrianContexts = 0
            let blockTextInSnapshot = 0
            for (const entry of assembly.contexts) {
              contextNames.push(entry.name)
              if (entry.name.indexOf(NS) !== -1) adrianContexts += 1
              if (entry.text.indexOf(HEADER) !== -1) blockTextInSnapshot += 1
            }
            report.systemPrompt = {
              available: true,
              untouched: adrianSections === 0 && blockTextInSections === 0,
              adrianSectionCount: adrianSections,
              sectionNamesWithBlockText: blockTextInSections,
              sectionNames: sectionNames
            }
            report.runtimeContextSnapshot = {
              untouched: adrianContexts === 0 && blockTextInSnapshot === 0,
              adrianContextCount: adrianContexts,
              entriesWithBlockText: blockTextInSnapshot,
              contextNames: contextNames
            }
          }
          if (lastAgent === undefined) {
            report.sourcedMessage = { status: 'pending — no agent step has run since boot' }
          } else {
            const session = lastAgent.session
            const rows = []
            let myLastIndex = -1
            let myCount = 0
            for (const seq of session.surface.nodes) {
              const event = session.eventAt(seq)
              if (event === undefined) continue
              let message = undefined
              if (event.type === 'user/message') message = event.data
              else if (event.type === 'assistant/message' || event.type === 'tool/result') message = event.data.message
              if (message === undefined) continue
              const mine = isMine(message)
              if (mine) {
                myCount += 1
                myLastIndex = rows.length
              }
              rows.push({ role: message.role, source: describeSource(message), adrianRow: mine, preview: firstText(message).replace(/\s+/g, ' ').slice(0, 70) })
            }
            // Order proof: report the surface neighbors of the newest adrian
            // row as plain facts. The expected result is a user-role message
            // directly BEFORE the row (the turn user message) and the appended
            // snapshot or nothing directly AFTER it.
            let orderProof = 'no adrian row on the surface yet (rows are emitted at turn boundaries)'
            if (myCount > 0) {
              const before = myLastIndex > 0 ? rows[myLastIndex - 1] : null
              const after = myLastIndex + 1 < rows.length ? rows[myLastIndex + 1] : null
              orderProof = before === null
                ? 'the newest adrian row sits directly after the system prompt — its entering batch carried no user-role message, so the splice used the batch boundary'
                : 'message directly BEFORE the newest adrian row: role=' + before.role + ', source=' + before.source
              orderProof += after === null
                ? '. no message after the row yet'
                : '. message directly AFTER the row: role=' + after.role + ', source=' + after.source
            }
            const numbered = [{ n: 1, role: 'system', source: 'system-prompt', adrianRow: false, preview: '(request system prompt — assembled separately, provably without injected-block text)' }]
            for (let i = 0; i < rows.length; i++) numbered.push({ n: i + 2, role: rows[i].role, source: rows[i].source, adrianRow: rows[i].adrianRow, preview: rows[i].preview })
            let order
            if (numbered.length <= 18) {
              order = numbered
            } else {
              const head = numbered.slice(0, 3)
              const around = myLastIndex >= 0 ? numbered.slice(Math.max(3, myLastIndex - 1), Math.min(numbered.length, myLastIndex + 4)) : []
              const tail = numbered.slice(Math.max(3, numbered.length - 7))
              const shown = new Set()
              for (const row of head.concat(around).concat(tail)) shown.add(row.n)
              order = numbered.filter(function (row) { return shown.has(row.n) })
              order.push({ n: '...', omitted: numbered.length - order.length })
            }
            report.sourcedMessage = {
              status: myCount > 0 ? 'present' : 'pending — no row appended yet (rows are emitted at turn boundaries)',
              surfaceMessageCount: rows.length,
              adrianRowsOnSurface: myCount,
              lastAdrianRowRequestPosition: myLastIndex >= 0 ? myLastIndex + 2 : -1,
              positionNote: 'Position 1 is the system prompt. Each emitted row is spliced right AFTER the turn user message of that turn entering batch, so the request order for the turn is: system prompt, the turn user message, adrian-inject-context:lessons, then everything else. A batch with no user-role message receives the row at the batch boundary (directly after the system prompt). Rows from earlier turns remain earlier in history exactly like the built-in runtime-context snapshots.',
              orderProof: orderProof,
              requestMessageOrder: order,
              recentInjections: records
            }
          }
          sendJson(res, 200, report)
        })
      }).catch(function (error) {
        sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      })
    } })
  }, NS + ': prompt debug probe')

  console.log('[' + NS + '] store: ' + storePath)
  })
}
