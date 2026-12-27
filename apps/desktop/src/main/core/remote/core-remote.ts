import { networkInterfaces } from 'os'
import { join } from 'path'
import type { DevhubApi, DevhubEvents } from '@devhub/shared'
import { createJsonStore } from '../storage/json-store'
import { generateToken } from './auth'
import { listNetworkAddresses } from './network-addresses'
import { createRemoteConfigStore, emptyRemoteFile, remoteFileSchema } from './remote-config'
import { createRemoteHost } from './remote-host'

export function createCoreRemoteHost(
  dataDir: string,
  webRoot: string | undefined,
  appVersion: string,
  api: DevhubApi,
  events: DevhubEvents
): ReturnType<typeof createRemoteHost> {
  return createRemoteHost({
    api,
    subscribe: (listener) => events.subscribe(listener),
    addresses: () => listNetworkAddresses(networkInterfaces()),
    webRoot,
    appVersion,
    config: createRemoteConfigStore({
      store: createJsonStore({
        filePath: join(dataDir, 'remote.json'),
        schema: remoteFileSchema,
        fallback: emptyRemoteFile
      }),
      generateToken
    })
  })
}
