// Lets a script run by plain Node import the app's own TypeScript, so it uses the app's rules and no copy of them. Import it first, then `await import()`
// the .ts file. Node strips the types of a .ts file itself (^24.15.0), but the app's files import their neighbours without an extension (`./record`),
// which native ESM does not resolve: this hook retries such a relative import with `.ts`.
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    }
    catch (error) {
      if (error?.code === 'ERR_MODULE_NOT_FOUND' && /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier)) return nextResolve(`${specifier}.ts`, context)
      throw error
    }
  },
})
