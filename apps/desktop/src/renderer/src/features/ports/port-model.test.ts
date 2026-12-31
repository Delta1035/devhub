import { expect, it } from 'vitest'
import { filterListeningPorts, resolvePortSelection, togglePortSelection } from './port-model'

it('filters ports by number, address, PID or process name', () => {
  const rows = [
    {
      port: 8080,
      addresses: ['127.0.0.1'],
      owners: [{ pid: 42, name: 'Node', canStop: true }],
      tasks: [{ projectId: 'p', projectName: '项目 A', scriptId: 's', scriptName: '前端' }],
      managedRuns: [],
      snapshot: 'a'
    },
    {
      port: 3000,
      addresses: ['::1'],
      owners: [],
      tasks: [],
      managedRuns: [],
      snapshot: 'b'
    }
  ]
  expect(filterListeningPorts(rows, 'node')).toEqual([rows[0]])
  expect(filterListeningPorts(rows, '42')).toEqual([rows[0]])
  expect(filterListeningPorts(rows, '项目 A')).toEqual([rows[0]])
  expect(filterListeningPorts(rows, '前端')).toEqual([rows[0]])
  expect(filterListeningPorts(rows, '3000')).toEqual([rows[1]])
  expect(filterListeningPorts(rows, '::1')).toEqual([rows[1]])
  expect(filterListeningPorts(rows, 'missing')).toEqual([])
  expect(filterListeningPorts(rows, ' ')).toEqual(rows)
})

it('selects individual processes and drops unavailable or stale snapshots', () => {
  const ports = [
    {
      port: 8080,
      snapshot: 'current',
      addresses: ['127.0.0.1'],
      tasks: [],
      managedRuns: [],
      owners: [
        { pid: 42, name: 'node', canStop: true },
        { pid: 43, name: null, canStop: false }
      ]
    }
  ]
  const first = { snapshot: 'current', pid: 42 }
  const denied = { snapshot: 'current', pid: 43 }
  const stale = { snapshot: 'old', pid: 42 }
  expect(togglePortSelection([], first, true)).toEqual([first])
  expect(togglePortSelection([first], first, true)).toEqual([first])
  expect(togglePortSelection([first], first, false)).toEqual([])
  expect(resolvePortSelection(ports, [first, denied, stale]).map((item) => item.selection)).toEqual(
    [first]
  )
})
