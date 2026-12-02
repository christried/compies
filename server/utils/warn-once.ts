/** A warning said once per server instance, as a missing variable is (decision 1 of 0.34: push is inert while its variables are missing): the first call logs it. */
export function warnOnce(message: string): () => void {
  let told = false
  return () => {
    if (told) return
    told = true
    console.warn(message)
  }
}
