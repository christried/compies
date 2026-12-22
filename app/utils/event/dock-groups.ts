/** The Host's actions under their headings, in the order the headings first appear (#155): „Mehr“, the phone's sheet and the Veto bar's menu list them so. */
export function groupActions<Action extends { group: string }>(actions: readonly Action[]): { name: string, actions: Action[] }[] {
  const byName = new Map<string, Action[]>()
  for (const action of actions) byName.set(action.group, [...(byName.get(action.group) ?? []), action])
  return [...byName].map(([name, list]) => ({ name, actions: list }))
}
