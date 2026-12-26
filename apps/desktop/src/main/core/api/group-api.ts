import type { DevhubApi, DevhubEvent } from '@devhub/shared'
import type { GroupRunner } from '../groups/group-runner'
import type { GroupService } from '../groups/group-service'

export function createGroupApi({
  groupService,
  groupRunner,
  emit
}: {
  groupService: GroupService
  groupRunner: GroupRunner
  emit: (event: DevhubEvent) => void
}): Pick<
  DevhubApi,
  | 'listGroups'
  | 'saveGroup'
  | 'setGroupPinned'
  | 'deleteGroup'
  | 'startGroup'
  | 'stopGroup'
  | 'listGroupStates'
> {
  return {
    listGroups: () => groupService.list(),
    saveGroup: async (input) => {
      const group = await groupService.save(input)
      emit({ type: 'groups-updated' })
      return group
    },
    setGroupPinned: async (groupId, pinned) => {
      const group = await groupService.setPinned(groupId, pinned)
      emit({ type: 'groups-updated' })
      return group
    },
    deleteGroup: async (groupId) => {
      await groupRunner.stop(groupId).catch(() => undefined)
      await groupService.remove(groupId)
      if (typeof groupId === 'string') await groupRunner.forget(groupId)
      emit({ type: 'groups-updated' })
    },
    startGroup: (groupId) => groupRunner.start(groupId),
    stopGroup: (groupId) => groupRunner.stop(groupId),
    listGroupStates: () => groupRunner.states()
  }
}
