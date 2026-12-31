import type { ListeningPort, PortProcessSelection } from '@devhub/shared'

export interface SelectedPortProcess {
  selection: PortProcessSelection
  port: ListeningPort
  owner: ListeningPort['owners'][number]
}

export function resolvePortSelection(
  ports: ListeningPort[],
  selected: PortProcessSelection[]
): SelectedPortProcess[] {
  return selected.flatMap((selection) => {
    const port = ports.find((entry) => entry.snapshot === selection.snapshot)
    const owner = port?.owners.find((entry) => entry.pid === selection.pid && entry.canStop)
    return port && owner ? [{ selection, port, owner }] : []
  })
}

export function togglePortSelection(
  current: PortProcessSelection[],
  item: PortProcessSelection,
  checked: boolean
): PortProcessSelection[] {
  const rest = current.filter((entry) => entry.snapshot !== item.snapshot || entry.pid !== item.pid)
  return checked ? [...rest, item] : rest
}

export function filterListeningPorts(ports: ListeningPort[], query: string): ListeningPort[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return ports
  return ports.filter((port) =>
    [
      String(port.port),
      ...port.addresses,
      ...port.tasks.flatMap((task) => [task.projectName, task.scriptName]),
      ...port.owners.flatMap((owner) => [String(owner.pid), owner.name ?? '未知'])
    ].some((value) => value.toLocaleLowerCase().includes(needle))
  )
}
