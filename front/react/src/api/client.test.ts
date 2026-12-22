import { afterEach, describe, expect, test, vi } from 'vitest'

import { APIError, apiFetch } from './client'

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('preserves details from flat API error responses', async () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null),
      removeItem: vi.fn(),
    })
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 409,
      json: async () => ({
        code: 'ERR_SHADOWING_VERSION_STALE',
        message: 'shadowing version is stale',
        request_id: '',
        details: {
          current_shadowing_version: 2,
        },
      }),
    })))

    let caught: unknown
    try {
      await apiFetch('POST', '/api/shadowing', { shadowing_version: 1 })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(APIError)
    expect(caught).toMatchObject({
      code: 'ERR_SHADOWING_VERSION_STALE',
      status: 409,
      details: {
        current_shadowing_version: 2,
      },
    })
  })

  test('preserves a protected deep link when an expired session gets a 401', async () => {
    const location = { href: '', pathname: '/lesson/17/shadowing', search: '?speed=1', hash: '#part' }
    vi.stubGlobal('window', { location })
    vi.stubGlobal('localStorage', { getItem: () => 'expired', removeItem: vi.fn() })
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
    await expect(apiFetch('GET', '/api/v1/lessons/17')).rejects.toMatchObject({ status: 401 })
    expect(location.href).toBe('/login?returnTo=%2Flesson%2F17%2Fshadowing%3Fspeed%3D1%23part')
  })

  test.each([200, 401])('drops an old session response after an account switch (%s)', async (status) => {
    let token = 'previous'
    const removeItem = vi.fn()
    vi.stubGlobal('localStorage', { getItem: () => token, removeItem })
    vi.stubGlobal('fetch', async () => {
      token = 'current'
      return new Response('{"data":"previous"}', { status })
    })
    await expect(apiFetch('GET', '/api/v1/study?review=all')).rejects.toBeInstanceOf(APIError)
    expect(removeItem).not.toHaveBeenCalled()
  })

  test('does not redirect on login 401 so the login form can keep its email', async () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null),
      removeItem: vi.fn(),
    })
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({
        code: 'ERR_INVALID_CREDENTIALS',
        message: 'invalid email or password',
      }),
    })))

    const location = { href: 'http://localhost/login?email=learner@example.com' }
    vi.stubGlobal('window', { location })

    await expect(apiFetch('POST', '/api/v1/auth/login', {
      email: 'learner@example.com',
      password: 'wrong-password',
    })).rejects.toMatchObject({
      code: 'ERR_INVALID_CREDENTIALS',
      status: 401,
    })

    expect(location.href).toBe('http://localhost/login?email=learner@example.com')
  })
})
