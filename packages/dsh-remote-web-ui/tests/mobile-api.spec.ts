/**
 * The /m data channel: every allowlisted unary method must answer with the
 * transport envelope the phone's callUnary requires
 * ({ type: 'server-response', rpcId, result }) — regressions here surface as
 * a dead "加载中…" mobile surface.
 */
import { createServer, request as httpRequest } from 'node:http'
import { describe, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { ApiProxy } from '@deepseek-ai/dsh-host-apiproxy'
import { makeMobileApiRoutes } from '../src/mobile-api.ts'
import { decryptText, encryptText, generateKey } from '../src/e2e.ts'

interface TestServer {
  port: number
  close: () => Promise<void>
}

const cookieName = 'dsh_pair'

/** A pairing service stub that recognizes every cookie value. */
const service = {
  config: { cookieName },
  hasDevice: () => true,
  keyForDevice: () => undefined,
} as never

/** The resolved mobile composer preference (tests flip it per case). */
const mobileEnterToSend = () => true

/** An ApiProxy stub answering each method with the internal response shape. */
const apiProxy = {
  workspace: {
    list: async () => ({ rpcId: 'r', result: { ok: true, value: { items: [] } } }),
  },
  sessions: {
    list: async () => ({ rpcId: 'r', result: { ok: true, value: { items: [] } } }),
    create: async () => ({ rpcId: 'r', result: { ok: true, value: { sessionId: 's-created' } } }),
    history: async () => ({ rpcId: 'r', result: { ok: true, value: { items: [] } } }),
    search: async () => ({ rpcId: 'r', result: { ok: true, value: { items: [] } } }),
    prompt: async () => ({ rpcId: 'r', result: { ok: true, value: { queued: true } } }),
    models: async () => ({ rpcId: 'r', result: { ok: true, value: { current: { provider: 'fx', model: 'fx-1' } } } }),
    selectModel: async () => ({ rpcId: 'r', result: { ok: true, value: { ok: true } } }),
    rename: async () => ({ rpcId: 'r', result: { ok: true, value: { ok: true } } }),
  },
  events: { mux: () => (async function* () {})() },
} as unknown as ApiProxy

async function serve(routes: WebRoute[]): Promise<TestServer> {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://x').pathname
    // Exact routes (the SSE events stream) win over the /m/api prefix, mirroring
    // the webserver's own match order.
    const route = routes.find(r => r.kind === 'exact' && r.path === pathname)
      ?? routes.find(r => r.kind === 'prefix' && pathname.startsWith(r.path))
    if (route === undefined) {
      response.writeHead(404)
      response.end()
      return
    }
    void route.handler(request, response)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as AddressInfo
  return {
    port: address.port,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error === undefined || error === null) resolve()
        else reject(error)
      })
    }),
  }
}

async function call(port: number, method: string): Promise<{ status: number; body: string }> {
  return await new Promise((resolve, reject) => {
    const body = JSON.stringify({ type: 'client-request', rpcId: 'probe-1', method, payload: {} })
    const req = httpRequest({
      host: '127.0.0.1', port, path: `/m/api/${method}`, method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `${cookieName}=device-1`, 'content-length': Buffer.byteLength(body) },
    }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk) => { chunks.push(chunk as Buffer) })
      response.on('end', () => {
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

/** One encrypted unary call (the phone's E2E path). */
async function callEncrypted(port: number, method: string, key: string): Promise<{ status: number; body: string }> {
  return await new Promise((resolve, reject) => {
    const body = encryptText(key, JSON.stringify({ type: 'client-request', rpcId: 'probe-1', method, payload: {} }))
    const req = httpRequest({
      host: '127.0.0.1', port, path: `/m/api/${method}`, method: 'POST',
      headers: { 'content-type': 'text/plain', cookie: `${cookieName}=device-1`, 'content-length': Buffer.byteLength(body) },
    }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk) => { chunks.push(chunk as Buffer) })
      response.on('end', () => {
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

/** Open the SSE stream and read it until the host closes it. */
async function readSse(port: number): Promise<string> {
  return await new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1', port, path: '/m/api/events.mux', method: 'GET',
      headers: { cookie: `${cookieName}=device-1` },
    }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk) => { chunks.push(chunk as Buffer) })
      response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      response.on('close', () => resolve(Buffer.concat(chunks).toString('utf8')))
    })
    req.on('error', reject)
    req.end()
  })
}

describe('mobile api envelope', () => {
  it('wraps every allowlisted unary method in the server-response envelope', async () => {
    const server = await serve(makeMobileApiRoutes({ service, apiProxy, mobileEnterToSend }))
    try {
      for (const method of [
        'workspace.list',
        'session.create',
        'session.list',
        'session.history',
        'session.search',
        'session.prompt',
        'session.models',
        'session.selectModel',
        'session.rename',
      ]) {
        const { status, body } = await call(server.port, method)
        expect(status).toBe(200)
        const envelope = JSON.parse(body) as { type?: string; rpcId?: string; result?: { ok?: boolean } }
        expect(envelope.type, method).toBe('server-response')
        expect(envelope.rpcId, method).toBe('probe-1')
        expect(envelope.result?.ok, method).toBe(true)
      }
    } finally {
      await server.close()
    }
  })

  it('answers mobile.preferences locally from the plugin config', async () => {
    let mobileEnterToSend = true
    const server = await serve(makeMobileApiRoutes({
      service,
      apiProxy,
      mobileEnterToSend: () => mobileEnterToSend,
    }))
    try {
      const first = await call(server.port, 'mobile.preferences')
      expect(first.status).toBe(200)
      expect(JSON.parse(first.body)).toEqual({
        type: 'server-response',
        rpcId: 'probe-1',
        result: { ok: true, value: { mobileEnterToSend: true } },
      })

      mobileEnterToSend = false
      const second = await call(server.port, 'mobile.preferences')
      expect(second.status).toBe(200)
      expect(JSON.parse(second.body)).toEqual({
        type: 'server-response',
        rpcId: 'probe-1',
        result: { ok: true, value: { mobileEnterToSend: false } },
      })
    } finally {
      await server.close()
    }
  })

  it('encrypts unary requests and responses when the device has an E2E key', async () => {
    const key = generateKey()
    const keyedService = {
      config: { cookieName },
      hasDevice: () => true,
      keyForDevice: () => key,
    } as never
    const server = await serve(makeMobileApiRoutes({ service: keyedService, apiProxy, mobileEnterToSend }))
    try {
      const { status, body } = await callEncrypted(server.port, 'session.list', key)
      expect(status).toBe(200)
      const envelope = JSON.parse(decryptText(key, body)) as { type?: string; rpcId?: string; result?: { ok?: boolean } }
      expect(envelope.type).toBe('server-response')
      expect(envelope.rpcId).toBe('probe-1')
      expect(envelope.result?.ok).toBe(true)
    } finally {
      await server.close()
    }
  })

  it('encrypts SSE frames when the device has an E2E key', async () => {
    const key = generateKey()
    const frame = { type: 'session/event', sessionId: 's-1', event: { seq: 1 } }
    const keyedService = {
      config: { cookieName },
      hasDevice: () => true,
      keyForDevice: () => key,
    } as never
    const sseApiProxy = {
      ...apiProxy,
      events: { mux: () => (async function* () { yield frame })() },
    } as unknown as ApiProxy
    const server = await serve(makeMobileApiRoutes({ service: keyedService, apiProxy: sseApiProxy, mobileEnterToSend }))
    try {
      const raw = await readSse(server.port)
      const line = raw.split('\n').find(l => l.startsWith('data: '))
      expect(line).toBeDefined()
      const payload = (line as string).slice('data: '.length)
      expect(JSON.parse(decryptText(key, payload))).toEqual(frame)
    } finally {
      await server.close()
    }
  })
})
