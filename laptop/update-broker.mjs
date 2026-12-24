import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { BuildUpdateError, commitPattern } from './update-git.mjs'

const loopback = '127.0.0.1'

export async function startUpdateBroker({ git, runtime }) {
  const token = randomBytes(32).toString('hex')
  const expectedToken = Buffer.from(token)
  const state = {
    source: 'laptop',
    current: await git.head(),
    latest: null,
    phase: 'idle'
  }
  let checked = null
  let checking = false
  let closed = false

  function send(response, status = 200, message = state.message) {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    })
    response.end(JSON.stringify({ ...state, message }))
  }

  function fail(message) {
    state.phase = 'failed'
    state.message = message
  }

  async function update(candidate) {
    let failure = 'Could not verify the downloaded Build.'
    let originalStopped = false
    let advanced = false
    try {
      await git.fetchChecked(candidate)
      if (closed) {
        return
      }
      state.phase = 'restarting'
      failure = 'Orca did not shut down in time. The downloaded revision was not installed.'
      await runtime.stop()
      originalStopped = true
      if (closed) {
        return
      }
      failure = 'Git could not apply the Build. Check the terminal before starting Orca again.'
      await git.fastForward(candidate)
      advanced = true
      state.current = candidate.latest
      if (closed) {
        return
      }
      failure = 'The new Build could not start. Check the terminal and restart using Start.cmd.'
      await runtime.restart()
      state.phase = 'idle'
      delete state.message
    } catch (error) {
      fail(error instanceof BuildUpdateError ? error.message : failure)
      if (originalStopped && !advanced && !closed) {
        try {
          await git.assertCheckout(candidate.current)
          await runtime.restart()
        } catch {
          process.stderr.write(
            'Orca could not resume the previous Build. Check the checkout before restarting.\n'
          )
        }
      }
      if (originalStopped) {
        process.stderr.write(`${state.message}\n`)
      }
    } finally {
      checked = null
      if (state.phase === 'failed') {
        state.latest = null
      }
    }
  }

  const server = createServer(async (request, response) => {
    request.resume()
    const provided = Buffer.from(request.headers['x-orca-update-token'] ?? '')
    if (
      request.socket.remoteAddress !== loopback ||
      provided.length !== expectedToken.length ||
      !timingSafeEqual(provided, expectedToken)
    ) {
      response.writeHead(403).end()
      return
    }
    let url
    try {
      url = new URL(request.url ?? '/', `http://${loopback}`)
    } catch {
      response.writeHead(400).end()
      return
    }
    if (request.method !== 'POST' || !['/', '/orca-update'].includes(url.pathname)) {
      response.writeHead(404).end()
      return
    }
    const action = url.searchParams.get('action')
    if (action === 'status') {
      send(response)
      return
    }
    if (action !== 'check' && action !== 'apply') {
      send(response, 400, 'Unknown Build update action.')
      return
    }
    if (checking || state.phase === 'staging' || state.phase === 'restarting') {
      send(response)
      return
    }
    if (action === 'check') {
      checking = true
      checked = null
      state.latest = null
      try {
        checked = await git.check()
        state.current = checked.current
        state.latest = checked.latest
        state.phase = 'idle'
        delete state.message
      } catch (error) {
        fail(
          error instanceof BuildUpdateError
            ? error.message
            : 'Could not check Orca Company. Verify the Git checkout and try again.'
        )
      } finally {
        checking = false
      }
      send(response)
      return
    }
    const commit = url.searchParams.get('commit') ?? ''
    if (
      !checked ||
      !commitPattern.test(commit) ||
      commit !== checked.latest ||
      commit === checked.current
    ) {
      send(response, 409, 'Check for an update before installing it.')
      return
    }
    const candidate = checked
    state.phase = 'staging'
    delete state.message
    send(response)
    void update(candidate)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, loopback, () => {
      server.removeListener('error', reject)
      resolve()
    })
  })
  return {
    port: server.address().port,
    token,
    close() {
      closed = true
      server.close()
    }
  }
}
