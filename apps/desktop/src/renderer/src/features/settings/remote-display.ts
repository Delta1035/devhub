export const loopback = '127.0.0.1'
export const everyInterface = '0.0.0.0'

/** The address a phone should use: the chosen one, or the best one when listening everywhere. */
export function displayHost(state: { host: string; addresses: { address: string }[] }): string {
  if (state.host !== everyInterface) return state.host
  return state.addresses[0]?.address ?? loopback
}
