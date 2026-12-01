import { defineEventHandler, getRouterParam } from 'h3'
import { isSignInProvider, type DisconnectedProviderAccount } from '../../../../shared/auth'
import { useDb } from '../../../utils/db'
import { apiNotFound } from '../../../utils/errors'
import { disconnectProvider } from '../../../utils/provider-disconnect'
import { requireUser } from '../../../utils/user'

// „Trennen“ on Profil (#1082, spec #1078 stories 11 to 17 and 19): the signed-in User disconnects one of their two services. An own route, not Better Auth's
// `/unlink-account`, which wants a session younger than a day and can remove both accounts of two requests at once (`disconnectProvider`).
export default defineEventHandler(async (event): Promise<DisconnectedProviderAccount> => {
  const { id } = await requireUser(event)
  const provider = getRouterParam(event, 'provider')
  if (!isSignInProvider(provider)) throw apiNotFound()
  return disconnectProvider(useDb(event), id, provider)
})
