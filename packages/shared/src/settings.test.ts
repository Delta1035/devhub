import { describe, expect, it } from 'vitest'
import { defaultSettings, settingsPatchSchema, settingsSchema, startBehaviorOf } from './settings'

describe('settingsSchema', () => {
  it('validates protected ports and preserves old settings', () => {
    const old = Object.fromEntries(
      Object.entries(defaultSettings).filter(([key]) => key !== 'protectedPorts')
    )
    expect(settingsSchema.parse(old).protectedPorts).toEqual([])
    expect(settingsPatchSchema.parse({ protectedPorts: [5432, 8080] }).protectedPorts).toEqual([
      5432, 8080
    ])
    for (const ports of [[0], [65536], [1.5], [8080, 8080]]) {
      expect(settingsPatchSchema.safeParse({ protectedPorts: ports }).success).toBe(false)
    }
    expect(settingsPatchSchema.parse({ stopGraceSeconds: 10 })).not.toHaveProperty('protectedPorts')
  })
  it('accepts the defaults', () => {
    expect(settingsSchema.parse(defaultSettings)).toEqual(defaultSettings)
  })

  it.each([
    [{ stopGraceSeconds: 0 }],
    [{ stopGraceSeconds: 61 }],
    [{ closeAction: 'minimize' }],
    [{ portConflictPolicy: 'kill' }],
    [{ defaultShell: 'tcsh' }]
  ])('rejects %o', (patch) => {
    expect(settingsSchema.safeParse({ ...defaultSettings, ...patch }).success).toBe(false)
  })
})

describe('settingsPatchSchema', () => {
  it('allows updating one editor path alone', () => {
    const idea = 'D:\\IDEA\\bin\\idea64.exe'
    expect(settingsPatchSchema.parse({ editorPaths: { idea } })).toEqual({ editorPaths: { idea } })
  })

  it('allows an empty patch', () => {
    expect(settingsPatchSchema.parse({})).toEqual({})
  })

  it('changes the conflict policy only when explicitly included', () => {
    expect(settingsPatchSchema.parse({ portConflictPolicy: 'terminate' })).toEqual({
      portConflictPolicy: 'terminate'
    })
    expect(settingsPatchSchema.parse({ closeAction: 'quit' })).toEqual({ closeAction: 'quit' })
  })
})

it('loads existing settings with conflict reporting as the default', () => {
  const { portConflictPolicy: _ignored, ...older } = defaultSettings
  void _ignored
  expect(settingsSchema.parse(older).portConflictPolicy).toBe('error')
})

describe('custom shells in settings', () => {
  it('loads settings files written before custom shells existed', () => {
    const { customShells: _ignored, ...older } = defaultSettings
    void _ignored
    expect(settingsSchema.parse(older).customShells).toEqual([])
  })

  it('does not add customShells to a patch that does not mention them', () => {
    expect(settingsPatchSchema.parse({ stopGraceSeconds: 3 })).toEqual({ stopGraceSeconds: 3 })
  })

  it('accepts a custom shell as the default shell, and rejects malformed ids', () => {
    expect(settingsPatchSchema.safeParse({ defaultShell: 'custom-wsl' }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ defaultShell: 'custom-../x' }).success).toBe(false)
  })
})

describe('start behaviour in settings', () => {
  it('loads settings files written before the start fields existed', () => {
    const { checkPortsOnStart: _a, duplicateRunPolicy: _b, ...older } = defaultSettings
    void _a
    void _b
    const loaded = settingsSchema.parse(older)
    expect(loaded.checkPortsOnStart).toBe(true)
    expect(loaded.duplicateRunPolicy).toBe('error')
  })

  it.each([
    { checkPortsOnStart: 'yes' },
    { duplicateRunPolicy: 'parallel' },
    { duplicateRunPolicy: 'replace' }
  ])('rejects %o', (patch) => {
    expect(settingsSchema.safeParse({ ...defaultSettings, ...patch }).success).toBe(false)
  })

  it('does not add the start fields to a patch that does not mention them', () => {
    expect(settingsPatchSchema.parse({ closeAction: 'quit' })).toEqual({ closeAction: 'quit' })
  })

  it('gives the core the behaviour the settings describe', () => {
    expect(startBehaviorOf(defaultSettings)).toEqual({ checkPorts: true, duplicate: 'error' })
    expect(
      startBehaviorOf({
        ...defaultSettings,
        checkPortsOnStart: false,
        duplicateRunPolicy: 'restart'
      })
    ).toEqual({ checkPorts: false, duplicate: 'restart' })
  })
})
