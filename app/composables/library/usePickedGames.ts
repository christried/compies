/**
 * The ticked games of a pick over a list of game cards (#715, #1044): the Game share's picker and a Game share's page. `toggle` ticks or unticks one,
 * `pick` ticks more; each change is a new Set, so what reads it follows. Each card's tick is `PickButton`.
 */
export function usePickedGames() {
  const picked = ref<Set<string>>(new Set())

  function toggle(id: string) {
    const next = new Set(picked.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    picked.value = next
  }

  function pick(ids: string[]) {
    picked.value = new Set([...picked.value, ...ids])
  }

  return { picked, toggle, pick }
}
